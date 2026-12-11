import {
  accountDek,
  connectAccount,
  countLocalDrops,
  disconnectAccount,
  moveLocalDropsToAccount,
  unlockAccount,
} from "@/src/account";
import { captureActiveTab } from "@/src/capture";
import {
  isExtensionRequest,
  LAST_IMPORT_KEY,
  type ActionResult,
  type BridgeDrop,
  type ExtensionRequest,
  type ExtensionStatus,
  type XImportResponse,
} from "@/src/messages";
import { getSettings } from "@/src/settings";
import { ensureMigrated, resolveTarget } from "@/src/store";
import { syncExtension } from "@/src/sync";
import { importXBookmarks } from "@/src/x-bookmarks";

const IMPORT_RUNNING_KEY = "pinboard.importRunning";
let importing: Promise<XImportResponse> | null = null;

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
    let response: XImportResponse;
    try {
      const result = await importXBookmarks(tabId, limit);
      response = { ok: true, ...result, finishedAt: Date.now() };
    } catch (cause) {
      response = { ok: false, error: messageOf(cause, "Could not import bookmarks."), finishedAt: Date.now() };
    }
    await browser.storage.local.set({ [LAST_IMPORT_KEY]: response });
    await browser.storage.local.remove(IMPORT_RUNNING_KEY);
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
const bridgeDrops = async (): Promise<BridgeDrop[]> => {
  await ensureMigrated();
  const target = resolveTarget(await getSettings());
  if (target.kind !== "local") return [];
  return (await target.store.all())
    .filter((pin) => !pin.deleted)
    .map((pin) => ({
      id: pin.id,
      url: pin.url,
      title: pin.title,
      description: pin.description,
      image: pin.image,
      favicon: pin.favicon,
      note: pin.note,
      selection: pin.selection,
      tags: pin.tags,
      createdAt: pin.createdAt,
      updatedAt: pin.updatedAt,
    }));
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

const handle = async (request: ExtensionRequest): Promise<unknown> => {
  switch (request.type) {
    case "pinboard:capture":
      return captureActiveTab(request.note);
    case "pinboard:status":
      return readStatus();
    case "pinboard:connect":
      return action(async () => {
        const result = await connectAccount(request);
        if (!result.unlocked) {
          return `Connected, but the pond is still locked: ${result.unlockError ?? "unlock failed"}`;
        }
        syncQuietly();
      }, "Could not connect the extension.");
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
    case "pinboard:bridge-pull":
      return { drops: await bridgeDrops() };
    case "pinboard:sync":
      return action(async () => {
        const outcome = await syncExtension();
        if (outcome === "locked") return "The account pond is locked. Unlock it to sync.";
        if (outcome === "revoked") return "This extension's access was revoked. Connect it again.";
      }, "Sync failed.");
  }
};

export default defineBackground(() => {
  const createMenu = () => {
    void browser.contextMenus.removeAll().then(() => {
      browser.contextMenus.create({
        id: "pinboard-save",
        title: "Drop into the pond",
        contexts: ["page", "link"],
      });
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
  browser.runtime.onStartup.addListener(() => {
    // A worker restart mid-import leaves a stale running flag.
    void browser.storage.local.remove(IMPORT_RUNNING_KEY);
    startSyncLoop();
  });

  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === "pinboard-sync") syncQuietly();
  });

  browser.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes["pinboard.settings"]) syncQuietly();
  });

  browser.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId !== "pinboard-save" || !tab?.id) return;
    void captureActiveTab(undefined, tab.id);
  });

  browser.commands.onCommand.addListener((command) => {
    if (command === "save-page") void captureActiveTab();
  });

  browser.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
    if (!isExtensionRequest(message)) return false;
    handle(message)
      .then((result) => sendResponse(result))
      .catch((cause) => sendResponse({ ok: false, error: messageOf(cause, "Something went wrong.") }));
    return true;
  });
});
