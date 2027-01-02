import {
  canonicalizeUrl,
  createSearchIndex,
  domainOf,
  enrichPin,
  extractTags,
  isHttpUrl,
  matchAutoTagRules,
  relatedPins,
  searchPins,
  suggestTagsFromPond,
  touch,
  type LocalPin,
  type Pin,
} from "@pinboard/core";
import { accountDek, countLocalDrops } from "./account";
import {
  AVAILABLE_UPDATE_KEY,
  BRIDGE_TICK_KEY,
  IMPORT_PROGRESS_KEY,
  IMPORT_RUNNING_KEY,
  LAST_IMPORT_KEY,
  type ExtensionStatus,
  type ImportProgress,
  type PinSummary,
  type PopupInitData,
  type UpdateNotice,
  type XImportResponse,
} from "./messages";
import { isNewerVersion } from "./popup-helpers";
import { getSettings } from "./settings";
import { db, ensureMigrated, resolveTarget, type CaptureTarget } from "./store";
import { readSyncState, setSyncCacheInvalidator, syncExtension } from "./sync";

/** Normalizes user-supplied tags: trimmed, lowercase, unique, bounded. */
export const cleanTags = (tags?: string[]): string[] => {
  if (!tags) return [];
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const raw of tags) {
    if (typeof raw !== "string") continue;
    const tag = raw.trim().toLowerCase().slice(0, 40);
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    cleaned.push(tag);
    if (cleaned.length >= 20) break;
  }
  return cleaned;
};

/** Best-effort current text selection from a tab; empty on protected pages. */
export const extractTabSelection = async (tabId: number): Promise<string> => {
  try {
    const results = await browser.scripting.executeScript({
      target: { tabId },
      func: () => window.getSelection()?.toString().trim().slice(0, 4000) ?? "",
    });
    const result = results[0]?.result;
    return typeof result === "string" ? result : "";
  } catch {
    return "";
  }
};

export type TabContext = {
  selection: string;
  description: string;
  keywords: string[];
  headings: string;
  pageType: string;
  bodyText: string;
  favicon: string;
};

const emptyTabContext = (): TabContext => ({
  selection: "",
  description: "",
  keywords: [],
  headings: "",
  pageType: "",
  bodyText: "",
  favicon: "",
});

const normalizeTabContext = (value: unknown): TabContext => {
  if (typeof value === "string") return { ...emptyTabContext(), selection: value };
  if (!value || typeof value !== "object") return emptyTabContext();
  const raw = value as Partial<Record<keyof TabContext, unknown>>;
  const text = (field: unknown): string => (typeof field === "string" ? field : "");
  const list = (field: unknown): string[] =>
    Array.isArray(field)
      ? field
          .filter((item): item is string => typeof item === "string")
          .map((item) => item.trim())
          .filter(Boolean)
          .slice(0, 25)
      : [];
  return {
    selection: text(raw.selection),
    description: text(raw.description),
    keywords: list(raw.keywords),
    headings: text(raw.headings),
    pageType: text(raw.pageType),
    bodyText: text(raw.bodyText),
    favicon: text(raw.favicon),
  };
};

/** One script injection for the page signals used by auto-tagging. */
export const extractTabContext = async (tabId: number): Promise<TabContext> => {
  try {
    const results = await browser.scripting.executeScript({
      target: { tabId },
      func: () => {
        const meta = (name: string): string => {
          const element =
            document.querySelector(`meta[property="${name}"]`) ??
            document.querySelector(`meta[name="${name}"]`);
          return element?.getAttribute("content")?.trim() ?? "";
        };
        const absolute = (value: string): string => {
          if (!value) return "";
          try {
            return new URL(value, window.location.href).toString();
          } catch {
            return "";
          }
        };
        const keywords: string[] = [];
        const seenKeywords = new Set<string>();
        const addKeyword = (value: string): void => {
          if (keywords.length >= 25) return;
          const cleaned = value.replace(/\s+/g, " ").trim().slice(0, 60);
          if (!cleaned) return;
          const key = cleaned.toLowerCase();
          if (seenKeywords.has(key)) return;
          seenKeywords.add(key);
          keywords.push(cleaned);
        };
        const keywordMeta = meta("keywords");
        if (keywordMeta) {
          for (const part of keywordMeta.split(",")) addKeyword(part);
        }
        for (const property of ["article:tag", "article:section"]) {
          for (const element of Array.from(
            document.querySelectorAll(`meta[property="${property}"]`),
          )) {
            addKeyword(element.getAttribute("content") ?? "");
          }
        }
        const pageTypes: string[] = [];
        const addPageType = (value: string): void => {
          const cleaned = value.replace(/\s+/g, " ").trim().slice(0, 80);
          if (!cleaned) return;
          if (!pageTypes.some((existing) => existing.toLowerCase() === cleaned.toLowerCase())) {
            pageTypes.push(cleaned);
          }
        };
        const ogType = meta("og:type");
        if (ogType) addPageType(ogType);
        const collectJsonLd = (value: unknown, depth: number): void => {
          if (depth > 5 || value === null || value === undefined) return;
          if (Array.isArray(value)) {
            for (const item of value) collectJsonLd(item, depth + 1);
            return;
          }
          if (typeof value !== "object") return;
          const record = value as Record<string, unknown>;
          const type = record["@type"];
          if (typeof type === "string") addPageType(type);
          else if (Array.isArray(type)) {
            for (const item of type) if (typeof item === "string") addPageType(item);
          }
          const addValue = (item: unknown): void => {
            if (typeof item === "string") {
              for (const part of item.split(/[,;|]/)) addKeyword(part);
            }
          };
          for (const field of ["keywords", "applicationCategory", "genre"]) {
            const fieldValue = record[field];
            if (Array.isArray(fieldValue)) {
              for (const item of fieldValue) addValue(item);
            } else {
              addValue(fieldValue);
            }
          }
          const addAbout = (item: unknown): void => {
            if (typeof item === "string") addKeyword(item);
            else if (Array.isArray(item)) {
              for (const part of item) addAbout(part);
            } else if (item && typeof item === "object") {
              const name = (item as Record<string, unknown>).name;
              if (typeof name === "string") addKeyword(name);
            }
          };
          addAbout(record["about"]);
          if (Array.isArray(record["@graph"])) collectJsonLd(record["@graph"], depth + 1);
        };
        for (const script of Array.from(
          document.querySelectorAll('script[type="application/ld+json"]'),
        )) {
          try {
            collectJsonLd(JSON.parse(script.textContent ?? ""), 0);
          } catch {
            // Malformed JSON-LD is ignored.
          }
        }
        const headings = Array.from(document.querySelectorAll("h1, h2"))
          .filter((element) => {
            if (!(element instanceof HTMLElement)) return true;
            const style = window.getComputedStyle(element);
            return style.display !== "none" && style.visibility !== "hidden";
          })
          .map((element) => (element.textContent ?? "").replace(/\s+/g, " ").trim())
          .filter(Boolean)
          .join(" · ")
          .slice(0, 600);
        const root =
          document.querySelector("article") ?? document.querySelector("main") ?? document.body;
        const excluded = "nav, header, footer, aside, script, style, noscript";
        const bodyParts: string[] = [];
        let bodyLength = 0;
        if (root) {
          for (const element of Array.from(root.querySelectorAll("p, li"))) {
            if (element.closest(excluded)) continue;
            const text = (element.textContent ?? "").replace(/\s+/g, " ").trim();
            if (!text) continue;
            bodyParts.push(text);
            bodyLength += text.length + 1;
            if (bodyLength >= 2000) break;
          }
        }
        const bodyText = bodyParts.join(" ").slice(0, 2000).trim();
        const icon =
          document.querySelector('link[rel~="icon"]')?.getAttribute("href") ??
          document.querySelector('link[rel="shortcut icon"]')?.getAttribute("href") ??
          "";
        return {
          selection: window.getSelection()?.toString().trim().slice(0, 4000) ?? "",
          description:
            meta("og:description") || meta("description") || meta("twitter:description"),
          keywords,
          headings,
          pageType: pageTypes.join(" ").slice(0, 160),
          bodyText,
          favicon: absolute(icon),
        };
      },
    });
    return normalizeTabContext(results[0]?.result);
  } catch {
    return emptyTabContext();
  }
};

/** Drops the embedding vector before a pin crosses extension IPC. */
export const toPinSummary = (pin: LocalPin): PinSummary => ({
  id: pin.id,
  url: pin.url,
  urlCanonical: pin.urlCanonical,
  domain: pin.domain,
  title: pin.title,
  description: pin.description,
  ...(pin.image !== undefined ? { image: pin.image } : {}),
  ...(pin.favicon !== undefined ? { favicon: pin.favicon } : {}),
  ...(pin.note !== undefined ? { note: pin.note } : {}),
  ...(pin.selection !== undefined ? { selection: pin.selection } : {}),
  ...(pin.unread !== undefined ? { unread: pin.unread } : {}),
  tags: [...pin.tags],
  createdAt: pin.createdAt,
  updatedAt: pin.updatedAt,
});

type SearchCache = {
  pondId: string;
  pins: LocalPin[];
  index: ReturnType<typeof createSearchIndex>;
};

let searchCache: SearchCache | null = null;

export const invalidateSearchCache = (): void => {
  searchCache = null;
};

setSyncCacheInvalidator(invalidateSearchCache);

const loadTarget = async (): Promise<{
  settings: Awaited<ReturnType<typeof getSettings>>;
  target: CaptureTarget;
}> => {
  await ensureMigrated();
  const settings = await getSettings();
  return { settings, target: resolveTarget(settings) };
};

const getCache = async (target: CaptureTarget): Promise<SearchCache> => {
  if (searchCache && searchCache.pondId === target.store.pondId) return searchCache;
  const pins = await target.store.all();
  searchCache = {
    pondId: target.store.pondId,
    pins,
    index: createSearchIndex(pins),
  };
  return searchCache;
};

const tickBridge = () => void browser.storage.local.set({ [BRIDGE_TICK_KEY]: Date.now() });

const afterLocalMutation = (target: CaptureTarget): void => {
  if (target.kind === "local") tickBridge();
  else void syncExtension().catch(() => undefined);
};

export const searchTargetPond = async (
  query: string,
  limit = 30,
): Promise<{ pins: PinSummary[]; total: number }> => {
  const { target } = await loadTarget();
  const cache = await getCache(target);
  const visible = cache.pins.filter((pin) => !pin.deleted);
  const capped = Math.max(0, Math.floor(limit));
  const trimmed = query.trim();

  if (!trimmed) {
    const sorted = [...visible].sort((a, b) => b.createdAt - a.createdAt);
    return {
      pins: sorted.slice(0, capped).map(toPinSummary),
      total: sorted.length,
    };
  }

  const all = searchPins(cache.pins, trimmed, cache.index, Math.max(visible.length, capped));
  return {
    pins: all.slice(0, capped).map(toPinSummary),
    total: all.length,
  };
};

const relatedFor = (
  pins: LocalPin[],
  pinId: string,
  limit: number,
): PinSummary[] => {
  const capped = Math.max(0, Math.floor(limit));
  if (capped === 0) return [];
  const source = pins.find((pin) => pin.id === pinId && !pin.deleted);
  if (!source) return [];

  const result: Pin[] = [...relatedPins(pins, pinId, capped)];
  const seen = new Set(result.map((pin) => pin.id));
  seen.add(source.id);

  if (result.length < capped && source.tags.length) {
    const tags = new Set(source.tags);
    const matches = pins
      .filter((pin) => !pin.deleted && !seen.has(pin.id))
      .map((pin) => ({
        pin,
        shared: [...new Set(pin.tags)].filter((tag) => tags.has(tag)).length,
      }))
      .filter((match) => match.shared > 0)
      .sort((a, b) => b.shared - a.shared || b.pin.updatedAt - a.pin.updatedAt);
    for (const match of matches) {
      if (result.length >= capped) break;
      result.push(match.pin);
    }
  }

  return result.slice(0, capped).map(toPinSummary);
};

export const getRelatedForPin = async (
  pinId: string,
  limit = 3,
): Promise<PinSummary[]> => {
  const { target } = await loadTarget();
  const cache = await getCache(target);
  return relatedFor(cache.pins, pinId, limit);
};

const messageOf = (cause: unknown, fallback: string): string =>
  cause instanceof Error && cause.message ? cause.message : fallback;

export const updatePinDetails = async (input: {
  id: string;
  title?: string;
  note?: string;
  tags?: string[];
  unread?: boolean;
}): Promise<{ ok: boolean; pin?: PinSummary; error?: string }> => {
  try {
    const { target } = await loadTarget();
    const existing = await target.store.get(input.id);
    if (!existing || existing.deleted) {
      return { ok: false, error: "That drop is no longer here." };
    }
    const next: LocalPin = {
      ...existing,
      ...(input.title !== undefined ? { title: input.title.trim() || existing.title } : {}),
      ...(input.note !== undefined ? { note: input.note.trim() || undefined } : {}),
      ...(input.tags !== undefined ? { tags: cleanTags(input.tags) } : {}),
      ...(input.unread !== undefined ? { unread: input.unread } : {}),
      updatedAt: touch(existing),
      dirty: 1,
    };
    const pin = enrichPin(next);
    await target.store.put(pin);
    invalidateSearchCache();
    afterLocalMutation(target);
    return { ok: true, pin: toPinSummary(pin) };
  } catch (cause) {
    return { ok: false, error: messageOf(cause, "Could not update this drop.") };
  }
};

export const deletePinById = async (
  id: string,
): Promise<{ ok: boolean; error?: string }> => {
  try {
    const { target } = await loadTarget();
    const existing = await target.store.get(id);
    if (!existing) return { ok: false, error: "That drop is no longer here." };
    await target.store.remove(id);
    invalidateSearchCache();
    afterLocalMutation(target);
    return { ok: true };
  } catch (cause) {
    return { ok: false, error: messageOf(cause, "Could not delete this drop.") };
  }
};

export const restorePinById = async (
  id: string,
): Promise<{ ok: boolean; pin?: PinSummary; error?: string }> => {
  try {
    const { target } = await loadTarget();
    const existing = await target.store.get(id);
    if (!existing) return { ok: false, error: "That drop is no longer here." };
    const restored: LocalPin = {
      ...existing,
      deleted: false,
      dirty: 1,
      updatedAt: touch(existing),
    };
    await target.store.put(restored);
    invalidateSearchCache();
    afterLocalMutation(target);
    return { ok: true, pin: toPinSummary(restored) };
  } catch (cause) {
    return { ok: false, error: messageOf(cause, "Could not restore this drop.") };
  }
};

const installedExtensionVersion = (): string => {
  try {
    const version = browser.runtime?.getManifest?.().version;
    return typeof version === "string" && version ? version : "0.0.0";
  } catch {
    return "0.0.0";
  }
};

const updateNoticeFrom = (value: unknown): UpdateNotice | null => {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Partial<UpdateNotice>;
  if (
    typeof candidate.version !== "string" ||
    typeof candidate.downloadUrl !== "string" ||
    typeof candidate.updaterCommand !== "string"
  ) {
    return null;
  }
  return {
    version: candidate.version,
    downloadUrl: candidate.downloadUrl,
    updaterCommand: candidate.updaterCommand,
    checkedAt: typeof candidate.checkedAt === "number" ? candidate.checkedAt : 0,
  };
};

export const getPopupInit = async (input: {
  tabId?: number;
  url?: string;
  title?: string;
}): Promise<PopupInitData> => {
  await ensureMigrated();
  const settings = await getSettings();
  const target = resolveTarget(settings);
  const connection = settings.account;

  let tabId = input.tabId;
  let url = input.url ?? "";
  let title = input.title ?? "";
  if (tabId === undefined || !url) {
    try {
      const tab = tabId !== undefined
        ? await browser.tabs.get(tabId)
        : (await browser.tabs.query({ active: true, currentWindow: true }))[0];
      if (tab) {
        tabId = tab.id ?? tabId;
        if (!url) url = tab.url ?? "";
        if (!title) title = tab.title ?? "";
      }
    } catch {
      // Tab lookup is best-effort; the popup can still render pond state.
    }
  }

  const isHttp = Boolean(url) && isHttpUrl(url);
  const existingPromise = isHttp
    ? target.store.findByUrl(canonicalizeUrl(url))
    : Promise.resolve(undefined);

  const storedPromise = browser.storage.local.get([
    LAST_IMPORT_KEY,
    IMPORT_RUNNING_KEY,
    IMPORT_PROGRESS_KEY,
    AVAILABLE_UPDATE_KEY,
  ]);
  const localCountPromise = countLocalDrops();
  const lockedPromise = connection
    ? accountDek(connection).then((dek) => !dek)
    : Promise.resolve(false);
  const totalPromise = db.pins
    .where("pondId")
    .equals(target.store.pondId)
    .filter((pin) => !pin.deleted)
    .count();
  const pendingPromise = db.pins
    .where("pondId")
    .equals(target.store.pondId)
    .filter((pin) => pin.dirty === 1)
    .count();
  const syncStatePromise = readSyncState();
  const contextPromise: Promise<TabContext> =
    tabId !== undefined && isHttp ? extractTabContext(tabId) : Promise.resolve(emptyTabContext());
  const cachedPinsPromise: Promise<LocalPin[]> = isHttp
    ? getCache(target)
        .then((cache) => cache.pins)
        .catch(() => [])
    : Promise.resolve([]);
  const relatedPromise = existingPromise.then(async (existing) => {
    if (!existing) return [];
    try {
      const cache = await getCache(target);
      return relatedFor(cache.pins, existing.id, 3);
    } catch {
      return [];
    }
  });

  const [
    existing,
    stored,
    localCount,
    locked,
    totalDrops,
    pendingSyncCount,
    syncState,
    context,
    cachedPins,
    relatedPins,
  ] = await Promise.all([
    existingPromise,
    storedPromise,
    localCountPromise,
    lockedPromise,
    totalPromise,
    pendingPromise,
    syncStatePromise,
    contextPromise,
    cachedPinsPromise,
    relatedPromise,
  ]);

  const existingPin = existing && !existing.deleted ? toPinSummary(existing) : null;
  const selection = context.selection;
  const suggestedTags =
    !existingPin && isHttp
      ? cleanTags([
          ...matchAutoTagRules(settings.autoTagRules, url),
          ...extractTags(
            {
              title,
              description: context.description,
              selection: context.selection,
              note: "",
              url,
              domain: domainOf(url),
              keywords: context.keywords,
              headings: context.headings,
              pageType: context.pageType,
              bodyText: context.bodyText,
            },
            6,
          ),
          ...suggestTagsFromPond(
            {
              url,
              domain: domainOf(url),
              title,
              description: context.description,
              selection: context.selection,
            },
            cachedPins,
            3,
          ),
        ]).slice(0, 6)
      : [];

  const status: ExtensionStatus = {
    target: target.kind,
    webUrl: settings.webUrl,
    localCount,
    account: connection
      ? {
          label: connection.label,
          boardId: connection.boardId,
          status: connection.status,
          locked,
        }
      : null,
  };

  const values = stored as Record<string, unknown>;
  const runningSince = values[IMPORT_RUNNING_KEY];
  const importRunning =
    typeof runningSince === "number" &&
    Number.isFinite(runningSince) &&
    Date.now() - runningSince < 6 * 60 * 1000;
  const extensionVersion = installedExtensionVersion();
  const storedUpdate = updateNoticeFrom(values[AVAILABLE_UPDATE_KEY]);
  const updateAvailable =
    storedUpdate && isNewerVersion(storedUpdate.version, extensionVersion)
      ? storedUpdate
      : null;
  return {
    status,
    existingPin,
    relatedPins,
    suggestedTags,
    selection,
    totalDrops,
    pendingSyncCount,
    syncState,
    lastImport: (values[LAST_IMPORT_KEY] as XImportResponse | undefined) ?? null,
    importRunning,
    importProgress: importRunning
      ? ((values[IMPORT_PROGRESS_KEY] as ImportProgress | undefined) ?? null)
      : null,
    extensionVersion,
    updateAvailable,
  };
};
