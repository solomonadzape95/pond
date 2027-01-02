import { canonicalizeUrl, enrichPin, isHttpUrl, makePin, type LocalPin } from "@pinboard/core";
import {
  accountDek,
  connectAccount,
  connectWithPairCode,
  countLocalDrops,
  disconnectAccount,
  moveLocalDropsToAccount,
  pairDirect,
  unlockAccount,
} from "@/src/account";
import { captureActiveTab, captureLink, type CaptureResult } from "@/src/capture";
import {
  AVAILABLE_UPDATE_KEY,
  IMPORT_PROGRESS_KEY,
  IMPORT_RUNNING_KEY,
  isExtensionRequest,
  LAST_IMPORT_KEY,
  LAST_UPDATE_CHECK_KEY,
  type ActionResult,
  type BridgeDrop,
  type ExtensionRequest,
  type ExtensionStatus,
  type ImportProgress,
  type UpdateNotice,
  type XImportResponse,
} from "@/src/messages";
import { forgetPondTab, openOrFocusPondTab, rememberPondTab } from "@/src/open-pond";
import { isNewerVersion } from "@/src/popup-helpers";
import {
  cleanTags,
  deletePinById,
  getPopupInit,
  getRelatedForPin,
  invalidateSearchCache,
  restorePinById,
  searchTargetPond,
  updatePinDetails,
} from "@/src/pond-queries";
import { adoptLocalWebUrl, getSettings, type ExtensionSettings } from "@/src/settings";
import { ensureMigrated, resolveTarget } from "@/src/store";
import { syncExtension } from "@/src/sync";
import { importXBookmarks } from "@/src/x-bookmarks";

let importing: Promise<XImportResponse> | null = null;
let suppressStorageSync = false;

/**
 * Runs one X import at a time. The popup may close mid-scroll, so the result
 * is stored for the next popup open. A cheap API call every 20s keeps the
 * MV3 service worker alive while the page is being scrolled.
 */
const runXImport = (tabId: number, limit: number): Promise<XImportResponse> => {
  if (importing) return importing;
  const keepAlive = setInterval(() => void browser.runtime.getPlatformInfo(), 20_000);
  importing = (async (): Promise<XImportResponse> => {
    await browser.storage.local.set({ [IMPORT_RUNNING_KEY]: Date.now() });
    await browser.storage.local.remove(IMPORT_PROGRESS_KEY);
    let response: XImportResponse;
    try {
      const result = await importXBookmarks(tabId, limit);
      response = { ok: true, ...result, finishedAt: Date.now() };
    } catch (cause) {
      response = { ok: false, error: messageOf(cause, "Could not import bookmarks."), finishedAt: Date.now() };
    }
    await browser.storage.local.set({ [LAST_IMPORT_KEY]: response });
    await browser.storage.local.remove([IMPORT_RUNNING_KEY, IMPORT_PROGRESS_KEY]);
    return response;
  })().finally(() => {
    clearInterval(keepAlive);
    importing = null;
  });
  return importing;
};

/**
 * Device-only drops for the pond web app in this browser. With an account or
 * sync code connected, drops travel through the server instead.
 */
const bridgeDrops = async (since?: number): Promise<BridgeDrop[]> => {
  await ensureMigrated();
  const target = resolveTarget(await getSettings());
  if (target.kind !== "local") return [];
  const sinceAt =
    typeof since === "number" && Number.isFinite(since) && since > 0 ? since : undefined;
  return (await target.store.all())
    .filter((pin) => !pin.deleted && (sinceAt === undefined || pin.updatedAt > sinceAt))
    .map((pin) => ({
      id: pin.id,
      url: pin.url,
      title: pin.title,
      description: pin.description,
      image: pin.image,
      favicon: pin.favicon,
      note: pin.note,
      selection: pin.selection,
      ...(pin.unread ? { unread: true } : {}),
      tags: pin.tags,
      createdAt: pin.createdAt,
      updatedAt: pin.updatedAt,
    }));
};

const MAX_BRIDGE_DROPS = 5000;

const bridgeText = (value: unknown, max: number): string =>
  typeof value === "string" ? value.trim().slice(0, max) : "";

const bridgeHttpUrl = (value: unknown, max = 2000): string => {
  const text = bridgeText(value, max);
  return text && isHttpUrl(text) ? text : "";
};

const bridgeFavicon = (value: unknown): string => {
  const text = bridgeText(value, 2000);
  if (!text) return "";
  if (/^data:image\//i.test(text)) return text;
  return isHttpUrl(text) ? text : "";
};

const bridgeTime = (value: unknown, fallback: number, now: number): number =>
  typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.min(Math.floor(value), now)
    : fallback;

/**
 * Web -> extension recovery. Only applies to the device-only pond; a connected
 * account/legacy sync pond treats the server as the source of truth. Existing
 * canonical URLs (including tombstones) are skipped, and no bridge tick is sent
 * back so the two sides cannot ping-pong.
 */
const importBridgeDrops = async (
  raw: unknown,
): Promise<{ ok: boolean; added: number; skipped: number }> => {
  await ensureMigrated();
  const target = resolveTarget(await getSettings());
  if (target.kind !== "local") return { ok: true, added: 0, skipped: 0 };
  if (!Array.isArray(raw)) return { ok: true, added: 0, skipped: 0 };

  const now = Date.now();
  const existing = await target.store.all();
  const known = new Set(existing.map((pin) => pin.urlCanonical));
  const queued = new Set<string>();
  const fresh: LocalPin[] = [];
  let skipped = 0;

  for (const item of raw.slice(0, MAX_BRIDGE_DROPS)) {
    if (!item || typeof item !== "object") {
      skipped += 1;
      continue;
    }
    const drop = item as Record<string, unknown>;
    const url = bridgeText(drop.url, 2000);
    if (!url || !isHttpUrl(url)) {
      skipped += 1;
      continue;
    }
    const urlCanonical = canonicalizeUrl(url);
    if (known.has(urlCanonical) || queued.has(urlCanonical)) {
      skipped += 1;
      continue;
    }
    queued.add(urlCanonical);

    const createdAt = bridgeTime(drop.createdAt, now, now);
    const updatedAt = Math.max(createdAt, bridgeTime(drop.updatedAt, createdAt, now));
    const tags = cleanTags(
      Array.isArray(drop.tags)
        ? drop.tags.filter((tag): tag is string => typeof tag === "string")
        : [],
    );
    const favicon = bridgeFavicon(drop.favicon);
    const unread = drop.unread === true;
    const pin = await makePin(
      {
        url,
        title: bridgeText(drop.title, 300),
        description: bridgeText(drop.description, 2000),
        image: bridgeHttpUrl(drop.image, 2000),
        favicon,
        note: bridgeText(drop.note, 1000),
        selection: bridgeText(drop.selection, 4000),
        ...(unread ? { unread: true } : {}),
        createdAt,
      },
      target.idScope,
    );
    const enriched = enrichPin({
      ...pin,
      tags,
      ...(favicon ? { favicon } : {}),
      ...(unread ? { unread: true } : {}),
      createdAt,
      updatedAt,
    });
    fresh.push({ ...enriched, createdAt, updatedAt });
  }

  if (fresh.length) {
    await target.store.bulkPut(fresh);
    invalidateSearchCache();
  }
  return { ok: true, added: fresh.length, skipped };
};

const readStatus = async (): Promise<ExtensionStatus> => {
  await ensureMigrated();
  const settings = await getSettings();
  const connection = settings.account;
  return {
    target: resolveTarget(settings).kind,
    webUrl: settings.webUrl,
    localCount: await countLocalDrops(),
    account: connection
      ? {
          label: connection.label,
          boardId: connection.boardId,
          status: connection.status,
          locked: !(await accountDek(connection)),
        }
      : null,
  };
};

const messageOf = (cause: unknown, fallback: string): string =>
  cause instanceof Error && cause.message ? cause.message : fallback;

/** Runs an action, then returns fresh status so the popup can re-render. */
const action = async (
  run: () => Promise<string | void>,
  fallback: string,
): Promise<ActionResult> => {
  try {
    const notice = await run();
    return { ok: true, notice: notice || undefined, status: await readStatus() };
  } catch (cause) {
    return { ok: false, error: messageOf(cause, fallback), status: await readStatus() };
  }
};

const syncQuietly = () => void syncExtension().catch(() => undefined);

const UPDATE_CHECK_INTERVAL = 6 * 60 * 60 * 1000;

const installedExtensionVersion = (): string => {
  try {
    const version = browser.runtime.getManifest().version;
    return typeof version === "string" && version ? version : "0.0.0";
  } catch {
    return "0.0.0";
  }
};

const normalizeHttpOrigin = (raw: unknown): string | null => {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.origin;
  } catch {
    return null;
  }
};

const fetchLatestExtensionVersion = async (origin: string): Promise<string | null> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(`${origin}/api/extension/version`, {
      headers: { accept: "application/json" },
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { version?: unknown };
    return typeof data.version === "string" && data.version.trim()
      ? data.version.trim()
      : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

const checkForExtensionUpdate = async (hint?: {
  latestVersion?: string;
  origin?: string;
}): Promise<void> => {
  try {
    const current = installedExtensionVersion();
    const settings = await getSettings();
    const origin =
      normalizeHttpOrigin(hint?.origin) ?? normalizeHttpOrigin(settings.webUrl);
    if (!origin) return;

    const stored = (await browser.storage.local.get([
      AVAILABLE_UPDATE_KEY,
      LAST_UPDATE_CHECK_KEY,
    ])) as Record<string, unknown>;
    const existing = stored[AVAILABLE_UPDATE_KEY] as Partial<UpdateNotice> | undefined;
    if (
      existing &&
      typeof existing.version === "string" &&
      !isNewerVersion(existing.version, current)
    ) {
      await browser.storage.local.remove(AVAILABLE_UPDATE_KEY);
    }

    const hintVersion =
      typeof hint?.latestVersion === "string" && hint.latestVersion.trim()
        ? hint.latestVersion.trim()
        : null;
    let latest = hintVersion;
    if (!latest) {
      const lastCheckRaw = stored[LAST_UPDATE_CHECK_KEY];
      const lastCheck =
        typeof lastCheckRaw === "number" && Number.isFinite(lastCheckRaw)
          ? lastCheckRaw
          : 0;
      const now = Date.now();
      if (now - lastCheck < UPDATE_CHECK_INTERVAL) return;
      latest = await fetchLatestExtensionVersion(origin);
      await browser.storage.local.set({ [LAST_UPDATE_CHECK_KEY]: now });
      if (!latest) return;
    }

    if (isNewerVersion(latest, current)) {
      const notice: UpdateNotice = {
        version: latest,
        downloadUrl: `${origin}/downloads/pond-chrome.zip`,
        updaterCommand: `curl -fsSL ${origin}/api/extension/update.sh | sh`,
        checkedAt: Date.now(),
      };
      await browser.storage.local.set({ [AVAILABLE_UPDATE_KEY]: notice });
    } else {
      await browser.storage.local.remove(AVAILABLE_UPDATE_KEY);
    }
  } catch {
    // Update checks are best-effort and must never disturb normal sync.
  }
};

type BridgeSender = {
  tab?: { id?: number; url?: string };
  url?: string;
  origin?: string;
};

const originOf = (raw: string | undefined): string | undefined => {
  if (!raw) return undefined;
  try {
    return new URL(raw).origin;
  } catch {
    return undefined;
  }
};

const trackBridgeTab = (request: ExtensionRequest, sender: BridgeSender | undefined) => {
  if (
    sender?.tab?.id === undefined ||
    (request.type !== "pinboard:bridge-seen" &&
      request.type !== "pinboard:bridge-pull" &&
      request.type !== "pinboard:bridge-push")
  ) {
    return;
  }
  const rawOrigin =
    request.type === "pinboard:bridge-seen"
      ? request.origin
      : (sender.origin ?? sender.url ?? sender.tab.url);
  void rememberPondTab(sender.tab.id, originOf(rawOrigin));
};

const handle = async (
  request: ExtensionRequest,
  sender?: BridgeSender,
): Promise<unknown> => {
  trackBridgeTab(request, sender);
  switch (request.type) {
    case "pinboard:capture":
      return captureActiveTab(request.note, request.tabId, {
        tags: request.tags,
        unread: request.unread,
      });
    case "pinboard:status":
      return readStatus();
    case "pinboard:init":
      void checkForExtensionUpdate();
      return getPopupInit({ tabId: request.tabId, url: request.url, title: request.title });
    case "pinboard:search":
      return searchTargetPond(request.query, request.limit);
    case "pinboard:related":
      return getRelatedForPin(request.pinId, request.limit);
    case "pinboard:update-pin":
      return updatePinDetails({
        id: request.id,
        title: request.title,
        note: request.note,
        tags: request.tags,
        unread: request.unread,
      });
    case "pinboard:delete-pin":
      return deletePinById(request.id);
    case "pinboard:restore-pin":
      return restorePinById(request.id);
    case "pinboard:connect":
      return action(async () => {
        suppressStorageSync = true;
        try {
          const result = await connectAccount(request);
          if (!result.unlocked) {
            return `Connected, but the pond is still locked: ${result.unlockError ?? "unlock failed"}`;
          }
          syncQuietly();
        } finally {
          suppressStorageSync = false;
        }
      }, "Could not connect the extension.");
    case "pinboard:pair-direct": {
      suppressStorageSync = true;
      try {
        const { label } = await pairDirect({
          code: request.code,
          dek: request.dek,
          webUrl: request.webUrl,
        });
        syncQuietly();
        return { ok: true, label, status: await readStatus() };
      } catch (cause) {
        return {
          ok: false,
          error: messageOf(cause, "Could not pair this browser."),
          status: await readStatus(),
        };
      } finally {
        suppressStorageSync = false;
      }
    }
    case "pinboard:pair-code":
      return action(async () => {
        suppressStorageSync = true;
        try {
          const { label } = await connectWithPairCode(request.pairCode);
          syncQuietly();
          return `Connected ${label}.`;
        } finally {
          suppressStorageSync = false;
        }
      }, "Could not pair this browser.");
    case "pinboard:unlock":
      return action(async () => {
        await unlockAccount(request.recoveryCode);
        syncQuietly();
      }, "Could not unlock the pond.");
    case "pinboard:disconnect":
      return action(() => disconnectAccount(), "Could not disconnect.");
    case "pinboard:move-local":
      return action(async () => {
        const result = await moveLocalDropsToAccount();
        syncQuietly();
        return result.merged
          ? `Moved ${result.merged} ${result.merged === 1 ? "drop" : "drops"} into the account pond.`
          : "Those drops were already in the account pond.";
      }, "Could not move the local drops.");
    case "pinboard:import-x":
      return runXImport(request.tabId, request.limit);
    case "pinboard:import-progress": {
      const progress: ImportProgress = {
        found: request.found,
        limit: request.limit,
        updatedAt: Date.now(),
      };
      await browser.storage.local.set({ [IMPORT_PROGRESS_KEY]: progress });
      return { ok: true };
    }
    case "pinboard:bridge-pull":
      return { drops: await bridgeDrops(request.since) };
    case "pinboard:bridge-push":
      return importBridgeDrops(request.drops);
    case "pinboard:bridge-seen":
      try {
        await adoptLocalWebUrl(request.origin);
      } catch {
        // Best-effort: adoption must never break the bridge handshake.
      }
      return { ok: true };
    case "pinboard:open-pond": {
      const settings = await getSettings();
      return openOrFocusPondTab(settings.webUrl, request.hash);
    }
    case "pinboard:check-update":
      await checkForExtensionUpdate({
        latestVersion: request.latestVersion,
        origin: request.origin,
      });
      return { ok: true };
    case "pinboard:sync":
      return action(async () => {
        const outcome = await syncExtension();
        if (outcome === "locked") return "The account pond is locked. Unlock it to sync.";
        if (outcome === "revoked") return "This extension's access was revoked. Connect it again.";
      }, "Sync failed.");
  }
};

type BadgeAction = {
  setBadgeText: (details: { text: string; tabId?: number }) => Promise<void> | void;
  setBadgeBackgroundColor: (details: { color: string; tabId?: number }) => Promise<void> | void;
};

const badgeApi = (): BadgeAction | undefined => {
  const api = browser as unknown as { action?: BadgeAction; browserAction?: BadgeAction };
  return api.action ?? api.browserAction;
};

const flashBadge = async (ok: boolean, tabId?: number): Promise<void> => {
  const api = badgeApi();
  if (!api) return;
  const scope = tabId !== undefined ? { tabId } : {};
  try {
    await Promise.resolve(
      api.setBadgeText({ text: ok ? "✓" : "!", ...scope }),
    );
    await Promise.resolve(
      api.setBadgeBackgroundColor({ color: ok ? "#6f8cff" : "#c04a45", ...scope }),
    );
  } catch {
    return;
  }
  setTimeout(() => {
    try {
      void Promise.resolve(api.setBadgeText({ text: "", ...scope })).catch(() => undefined);
    } catch {
      // The tab or worker may be gone; clearing the badge is best-effort.
    }
  }, 2200);
};

const runWithBadge = async (
  task: () => Promise<CaptureResult>,
  tabId?: number,
): Promise<void> => {
  try {
    const result = await task();
    await flashBadge(result.ok, tabId);
  } catch {
    await flashBadge(false, tabId);
  }
};

export default defineBackground(() => {
  const createMenu = () => {
    void browser.contextMenus.removeAll().then(() => {
      browser.contextMenus.create({
        id: "pinboard-save-page",
        title: "Drop page into the pond",
        contexts: ["page"],
      });
      browser.contextMenus.create({
        id: "pinboard-save-link",
        title: "Drop link into the pond",
        contexts: ["link"],
      });
      browser.contextMenus.create({
        id: "pinboard-save-selection",
        title: "Drop highlight into the pond",
        contexts: ["selection"],
      });
      browser.contextMenus.create({
        id: "pinboard-save-unread",
        title: "Drop as unread (read later)",
        contexts: ["page", "link"],
      });
    });
  };

  const setupOmnibox = () => {
    if (!browser.omnibox) return;
    const escapeXml = (value: string): string =>
      value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&apos;");
    browser.omnibox.setDefaultSuggestion({
      description: "Search your pond — try #tag, site:domain, or meaning",
    });
    browser.omnibox.onInputChanged.addListener((text, suggest) => {
      void searchTargetPond(text, 6)
        .then(({ pins }) => {
          suggest(
            pins.map((pin) => {
              const tags = pin.tags.length
                ? ` · ${pin.tags
                    .slice(0, 3)
                    .map((tag) => `#${tag}`)
                    .join(" ")}`
                : "";
              return {
                content: pin.url,
                description: `<match>${escapeXml(pin.title || pin.domain || pin.url)}</match> <dim>— ${escapeXml(pin.domain)}${escapeXml(tags)}</dim>`,
              };
            }),
          );
        })
        .catch(() => suggest([]));
    });
    browser.omnibox.onInputEntered.addListener((text, disposition) => {
      void (async () => {
        const trimmed = text.trim();
        const settings = await getSettings();
        const base = settings.webUrl.replace(/\/+$/, "");
        const url = isHttpUrl(trimmed)
          ? trimmed
          : trimmed
            ? `${base}/?q=${encodeURIComponent(trimmed)}`
            : base;
        if (disposition === "newForegroundTab") {
          await browser.tabs.create({ url, active: true });
        } else if (disposition === "newBackgroundTab") {
          await browser.tabs.create({ url, active: false });
        } else {
          const [active] = await browser.tabs.query({
            active: true,
            currentWindow: true,
          });
          if (active?.id !== undefined) {
            await browser.tabs.update(active.id, { url });
          } else {
            await browser.tabs.create({ url, active: true });
          }
        }
      })().catch(() => undefined);
    });
  };

  const startSyncLoop = () => {
    void browser.alarms.create("pinboard-sync", { periodInMinutes: 5 });
    syncQuietly();
  };

  browser.runtime.onInstalled.addListener(() => {
    createMenu();
    startSyncLoop();
  });

  setupOmnibox();
  browser.runtime.onStartup.addListener(() => {
    // A worker restart mid-import leaves a stale running flag/progress.
    void browser.storage.local.remove([IMPORT_RUNNING_KEY, IMPORT_PROGRESS_KEY]);
    startSyncLoop();
  });

  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === "pinboard-sync") {
      syncQuietly();
      void checkForExtensionUpdate();
    }
  });

  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes["pinboard.settings"] || suppressStorageSync) return;
    const next = changes["pinboard.settings"].newValue as ExtensionSettings | undefined;
    const account = next?.account;
    if (account) {
      // A locked account has no local key yet; connect/unlock trigger sync
      // explicitly once the key is actually available.
      void accountDek(account)
        .then((dek) => {
          if (dek) syncQuietly();
        })
        .catch(() => undefined);
      return;
    }
    syncQuietly();
  });

  browser.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId === "pinboard-save-page") {
      void runWithBadge(() => captureActiveTab(undefined, tab?.id), tab?.id);
    } else if (info.menuItemId === "pinboard-save-link") {
      if (!info.linkUrl) return;
      void runWithBadge(
        () => captureLink({ url: info.linkUrl!, title: info.selectionText, tabId: tab?.id }),
        tab?.id,
      );
    } else if (info.menuItemId === "pinboard-save-selection") {
      if (tab?.id === undefined) return;
      void runWithBadge(
        () =>
          captureActiveTab(undefined, tab.id, {
            selectionOverride: info.selectionText,
          }),
        tab.id,
      );
    } else if (info.menuItemId === "pinboard-save-unread") {
      if (info.linkUrl) {
        void runWithBadge(
          () =>
            captureLink({
              url: info.linkUrl!,
              title: info.selectionText,
              unread: true,
              tabId: tab?.id,
            }),
          tab?.id,
        );
      } else {
        void runWithBadge(
          () => captureActiveTab(undefined, tab?.id, { unread: true }),
          tab?.id,
        );
      }
    }
  });

  browser.commands.onCommand.addListener((command) => {
    if (command !== "save-page") return;
    void runWithBadge(() => captureActiveTab());
  });

  browser.tabs.onRemoved.addListener((tabId) => {
    void forgetPondTab(tabId);
  });

  browser.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
    if (!isExtensionRequest(message)) return false;
    handle(message, sender)
      .then((result) => sendResponse(result))
      .catch((cause) => sendResponse({ ok: false, error: messageOf(cause, "Something went wrong.") }));
    return true;
  });
});
