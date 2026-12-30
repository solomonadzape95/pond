import {
  canonicalizeUrl,
  embedPin,
  enrichPin,
  isHttpUrl,
  makePin,
  matchAutoTagRules,
  touch,
  type CapturedPage,
  type LocalPin,
} from "@pinboard/core";
import { accountDek } from "./account";
import { BRIDGE_TICK_KEY, type PinSummary } from "./messages";
import { cleanTags, extractTabSelection, getRelatedForPin, invalidateSearchCache } from "./pond-queries";

export { cleanTags, extractTabSelection };
import { getSettings, type ExtensionSettings } from "./settings";
import { db, ensureMigrated, resolveTarget, type CaptureTarget } from "./store";
import { syncExtension, type SyncOutcome } from "./sync";

/** Tells an open pond tab in this browser that local drops changed. */
const tickBridge = () => void browser.storage.local.set({ [BRIDGE_TICK_KEY]: Date.now() });

const messageOf = (cause: unknown, fallback: string): string =>
  cause instanceof Error && cause.message ? cause.message : fallback;

type ExtractedPage = {
  url: string;
  title: string;
  description: string;
  image: string;
  favicon: string;
  selection: string;
  readerText: string;
};

const READER_TEXT_LIMIT = 15_000;

const extractReaderText = (): string => {
  try {
    const root =
      document.querySelector("article") ?? document.querySelector("main") ?? document.body;
    if (!root) return "";
    const excluded = "nav, header, footer, aside, script, style, noscript, [aria-hidden=\"true\"]";
    const parts: string[] = [];
    for (const element of Array.from(
      root.querySelectorAll("h1, h2, h3, p, li, blockquote, pre"),
    )) {
      if (element.closest(excluded)) continue;
      const text = (element.textContent ?? "").replace(/\s+/g, " ").trim();
      if (text) parts.push(text);
    }
    return parts.join("\n").replace(/\n{3,}/g, "\n\n").slice(0, READER_TEXT_LIMIT).trim();
  } catch {
    return "";
  }
};

const extractPage = (): ExtractedPage => {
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
  const icon =
    document.querySelector('link[rel~="icon"]')?.getAttribute("href") ??
    document.querySelector('link[rel="shortcut icon"]')?.getAttribute("href") ??
    "";
  return {
    url: window.location.href,
    title: meta("og:title") || meta("twitter:title") || document.title,
    description:
      meta("og:description") || meta("description") || meta("twitter:description"),
    image: absolute(meta("og:image") || meta("twitter:image")),
    favicon: absolute(icon),
    selection: window.getSelection()?.toString().trim() ?? "",
    readerText: extractReaderText(),
  };
};

export type CaptureResult = {
  ok: boolean;
  pin?: LocalPin;
  target?: CaptureTarget["kind"];
  outcome?: SyncOutcome;
  error?: string;
  syncError?: string;
  syncing?: boolean;
  updated: boolean;
  relatedPins: PinSummary[];
};

const failure = (error: string): CaptureResult => ({
  ok: false,
  error,
  updated: false,
  relatedPins: [],
});

type CaptureOptions = {
  tags?: string[];
  unread?: boolean;
  waitForSync?: boolean;
};

const immediateOutcome = async (
  settings: ExtensionSettings,
  target: CaptureTarget,
): Promise<{ outcome?: SyncOutcome; syncing: boolean }> => {
  if (target.kind === "local") return { outcome: "local", syncing: false };
  if (target.kind === "account") {
    const connection = settings.account!;
    if (connection.status === "revoked") return { outcome: "revoked", syncing: false };
    const dek = await accountDek(connection);
    if (!dek) return { outcome: "locked", syncing: false };
  }
  return { syncing: true };
};

/** Local-first save shared by page and link captures. */
const saveCapture = async (
  capture: CapturedPage,
  options: CaptureOptions = {},
): Promise<CaptureResult> => {
  await ensureMigrated();
  const settings = await getSettings();
  const target = resolveTarget(settings);
  const { store } = target;

  const existing = await store.findByUrl(canonicalizeUrl(capture.url));
  const userTags = options.tags !== undefined ? cleanTags(options.tags) : undefined;
  const ruleTags = matchAutoTagRules(settings.autoTagRules, capture.url);
  const unread = options.unread ?? capture.unread;
  const sameTags = (a: string[], b: string[]) =>
    a.length === b.length && a.every((tag, index) => tag === b[index]);

  let pin: LocalPin;
  if (existing) {
    const enriched = enrichPin({
      ...existing,
      note: capture.note?.trim() || existing.note,
      selection: capture.selection?.trim() || existing.selection,
      ...(capture.readerText ? { readerText: capture.readerText } : {}),
      ...(unread !== undefined ? { unread } : {}),
      ...(userTags !== undefined ? { tags: userTags } : {}),
      updatedAt: touch(existing),
      dirty: 1,
    });
    const nextTags =
      userTags !== undefined ? userTags : cleanTags([...ruleTags, ...enriched.tags]);
    pin = sameTags(nextTags, enriched.tags)
      ? enriched
      : {
          ...enriched,
          tags: nextTags,
          embedding: embedPin({ ...enriched, tags: nextTags }),
        };
  } else {
    const created = await makePin(
      { ...capture, ...(unread !== undefined ? { unread } : {}) },
      target.idScope,
    );
    const seeded = enrichPin({
      ...created,
      ...(userTags !== undefined ? { tags: userTags } : {}),
    });
    const nextTags = cleanTags([...ruleTags, ...seeded.tags]);
    pin = sameTags(nextTags, seeded.tags)
      ? seeded
      : {
          ...seeded,
          tags: nextTags,
          embedding: embedPin({ ...seeded, tags: nextTags }),
        };
  }

  await store.put(pin);
  invalidateSearchCache();
  if (target.kind === "local") tickBridge();

  let outcome: SyncOutcome | undefined;
  let syncError: string | undefined;
  let syncing = false;
  if (options.waitForSync === true) {
    try {
      outcome = await syncExtension();
    } catch (cause) {
      syncError = messageOf(cause, "Sync failed.");
    }
  } else {
    const immediate = await immediateOutcome(settings, target);
    outcome = immediate.outcome;
    if (immediate.syncing) {
      syncing = true;
      void syncExtension().catch(() => undefined);
    }
  }

  let relatedPins: PinSummary[] = [];
  try {
    relatedPins = await getRelatedForPin(pin.id);
  } catch {
    // Related pins are a bonus; never fail the capture because of them.
  }

  return {
    ok: true,
    pin,
    target: target.kind,
    outcome,
    syncError,
    syncing,
    updated: Boolean(existing),
    relatedPins,
  };
};

export const captureActiveTab = async (
  note?: string,
  tabId?: number,
  options?: {
    tags?: string[];
    selectionOverride?: string;
    unread?: boolean;
    waitForSync?: boolean;
  },
): Promise<CaptureResult> => {
  let tab: { id?: number; url?: string; title?: string; favIconUrl?: string } | undefined;
  try {
    tab = tabId
      ? await browser.tabs.get(tabId)
      : (await browser.tabs.query({ active: true, currentWindow: true }))[0];
  } catch {
    return failure("Could not read the active tab.");
  }
  if (!tab?.id || !tab.url || !isHttpUrl(tab.url)) {
    return failure("This page cannot be dropped.");
  }

  let page: ExtractedPage = {
    url: tab.url,
    title: tab.title ?? "",
    description: "",
    image: "",
    favicon: tab.favIconUrl ?? "",
    selection: "",
    readerText: "",
  };

  try {
    const results = await browser.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractPage,
    });
    if (results[0]?.result) page = results[0].result as ExtractedPage;
  } catch {
    // Some pages block injection; the tab URL/title are still useful.
  }

  const override = options?.selectionOverride?.trim();
  const capture: CapturedPage = {
    url: page.url || tab.url,
    title: page.title || tab.title || "",
    description: page.description,
    image: page.image,
    favicon: page.favicon,
    selection: override || page.selection,
    readerText: page.readerText || "",
    note,
    ...(options?.unread !== undefined ? { unread: options.unread } : {}),
  };
  return saveCapture(capture, {
    tags: options?.tags,
    unread: options?.unread,
    waitForSync: options?.waitForSync,
  });
};

export const captureLink = async (input: {
  url: string;
  title?: string;
  note?: string;
  tags?: string[];
  selection?: string;
  unread?: boolean;
  tabId?: number;
}): Promise<CaptureResult> => {
  if (!isHttpUrl(input.url)) return failure("This link cannot be dropped.");
  return saveCapture(
    {
      url: input.url,
      title: input.title?.trim() ?? "",
      description: "",
      selection: input.selection,
      note: input.note,
      ...(input.unread !== undefined ? { unread: input.unread } : {}),
    },
    { tags: input.tags, unread: input.unread },
  );
};

export type ImportResult = {
  added: number;
  skipped: number;
  target: CaptureTarget["kind"];
  outcome?: SyncOutcome;
  syncError?: string;
};

/**
 * Saves many pages at once into the current target pond. URLs already in the
 * pond are skipped rather than overwritten, and sync runs once at the end.
 */
export const importCaptures = async (captures: CapturedPage[]): Promise<ImportResult> => {
  await ensureMigrated();
  const target = resolveTarget(await getSettings());
  const { store } = target;

  const existing = await db.pins
    .where("pondId")
    .equals(store.pondId)
    .filter((pin) => !pin.deleted)
    .toArray();
  const existingUrls = new Set(existing.map((pin) => pin.urlCanonical));

  const queued = new Set<string>();
  const candidates: CapturedPage[] = [];
  let skipped = 0;
  for (const capture of captures) {
    if (!isHttpUrl(capture.url)) {
      skipped += 1;
      continue;
    }
    const url = canonicalizeUrl(capture.url);
    if (queued.has(url) || existingUrls.has(url)) {
      skipped += 1;
      continue;
    }
    queued.add(url);
    candidates.push(capture);
  }

  const fresh = (await Promise.all(candidates.map((capture) => makePin(capture, target.idScope)))).map(
    enrichPin,
  );
  if (fresh.length) {
    await store.bulkPut(fresh);
    invalidateSearchCache();
    if (target.kind === "local") tickBridge();
  }

  let syncError: string | undefined;
  let outcome: SyncOutcome | undefined;
  if (fresh.length) {
    try {
      outcome = await syncExtension();
    } catch (cause) {
      syncError = cause instanceof Error ? cause.message : "Sync failed.";
    }
  }
  return { added: fresh.length, skipped, target: target.kind, outcome, syncError };
};
