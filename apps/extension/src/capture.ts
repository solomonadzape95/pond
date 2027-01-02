import {
  canonicalizeUrl,
  domainOf,
  embedPin,
  enrichPin,
  extractTags,
  isHttpUrl,
  makePin,
  matchAutoTagRules,
  suggestTagsFromPond,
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
  keywords: string[];
  headings: string;
  pageType: string;
};

type CapturePage = CapturedPage & {
  keywords?: string[];
  headings?: string;
  pageType?: string;
  bodyText?: string;
};

// Runs inside the page via browser.scripting.executeScript; it must be fully
// self-contained (no outer helper closures or constants).
const extractPage = (): ExtractedPage => {
  const READER_TEXT_LIMIT = 15_000;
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

  let readerText = "";
  try {
    const root =
      document.querySelector("article") ?? document.querySelector("main") ?? document.body;
    if (root) {
      const excluded = "nav, header, footer, aside, script, style, noscript, [aria-hidden=\"true\"]";
      const parts: string[] = [];
      for (const element of Array.from(
        root.querySelectorAll("h1, h2, h3, p, li, blockquote, pre"),
      )) {
        if (element.closest(excluded)) continue;
        const text = (element.textContent ?? "").replace(/\s+/g, " ").trim();
        if (text) parts.push(text);
      }
      readerText = parts
        .join("\n")
        .replace(/\n{3,}/g, "\n\n")
        .slice(0, READER_TEXT_LIMIT)
        .trim();
    }
  } catch {
    readerText = "";
  }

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
    readerText,
    keywords,
    headings,
    pageType: pageTypes.join(" ").slice(0, 160),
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
  capture: CapturePage,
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
  const domain = domainOf(capture.url);

  const autoTagsFor = async (base: {
    title: string;
    description: string;
    selection: string;
    note: string;
  }): Promise<string[]> => {
    let pondPins: LocalPin[] = [];
    try {
      pondPins = await store.all();
    } catch {
      pondPins = [];
    }
    if (existing) pondPins = pondPins.filter((pin) => pin.id !== existing.id);
    const extracted = extractTags(
      {
        title: base.title,
        description: base.description,
        selection: base.selection,
        note: base.note,
        url: capture.url,
        domain,
        keywords: capture.keywords ?? [],
        headings: capture.headings ?? "",
        pageType: capture.pageType ?? "",
        bodyText: capture.bodyText ?? capture.readerText ?? "",
      },
      6,
    );
    const pond = suggestTagsFromPond(
      {
        url: capture.url,
        domain,
        title: base.title,
        description: base.description,
        selection: base.selection,
      },
      pondPins,
      3,
    );
    return cleanTags([...ruleTags, ...extracted, ...pond]).slice(0, 6);
  };

  let pin: LocalPin;
  if (existing) {
    const hadTags = existing.tags.length > 0;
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
      userTags !== undefined
        ? userTags
        : hadTags
          ? cleanTags([...ruleTags, ...enriched.tags])
          : await autoTagsFor({
              title: enriched.title,
              description: enriched.description,
              selection: enriched.selection ?? "",
              note: enriched.note ?? "",
            });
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
    const nextTags =
      userTags !== undefined
        ? cleanTags([...ruleTags, ...userTags])
        : await autoTagsFor({
            title: seeded.title,
            description: seeded.description,
            selection: seeded.selection ?? "",
            note: seeded.note ?? "",
          });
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
    keywords: [],
    headings: "",
    pageType: "",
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
  const capture: CapturePage = {
    url: page.url || tab.url,
    title: page.title || tab.title || "",
    description: page.description,
    image: page.image,
    favicon: page.favicon,
    selection: override || page.selection,
    readerText: page.readerText || "",
    keywords: page.keywords ?? [],
    headings: page.headings ?? "",
    pageType: page.pageType ?? "",
    bodyText: page.readerText || "",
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
