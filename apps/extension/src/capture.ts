import {
  canonicalizeUrl,
  enrichPin,
  isHttpUrl,
  makePin,
  touch,
  type CapturedPage,
  type LocalPin,
} from "@pinboard/core";
import { getSettings } from "./settings";
import { ensureMigrated, resolveTarget, type CaptureTarget } from "./store";
import { BRIDGE_TICK_KEY } from "./messages";
import { syncExtension, type SyncOutcome } from "./sync";

/** Tells an open pond tab in this browser that local drops changed. */
const tickBridge = () => void browser.storage.local.set({ [BRIDGE_TICK_KEY]: Date.now() });

type ExtractedPage = {
  url: string;
  title: string;
  description: string;
  image: string;
  favicon: string;
  selection: string;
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
    title: meta("og:title") || document.title,
    description: meta("og:description") || meta("description"),
    image: absolute(meta("og:image")),
    favicon: absolute(icon),
    selection: window.getSelection()?.toString().trim() ?? "",
  };
};

export type CaptureResult = {
  ok: boolean;
  pin?: LocalPin;
  target?: CaptureTarget["kind"];
  outcome?: SyncOutcome;
  error?: string;
  syncError?: string;
};

export const captureActiveTab = async (note?: string, tabId?: number): Promise<CaptureResult> => {
  let tab: { id?: number; url?: string; title?: string; favIconUrl?: string } | undefined;
  try {
    tab = tabId ? await browser.tabs.get(tabId) : (await browser.tabs.query({ active: true, currentWindow: true }))[0];
  } catch {
    return { ok: false, error: "Could not read the active tab." };
  }
  if (!tab?.id || !tab.url || !isHttpUrl(tab.url)) {
    return { ok: false, error: "This page cannot be dropped." };
  }

  let page: ExtractedPage = {
    url: tab.url,
    title: tab.title ?? "",
    description: "",
    image: "",
    favicon: tab.favIconUrl ?? "",
    selection: "",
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

  const capture: CapturedPage = {
    url: page.url || tab.url,
    title: page.title || tab.title || "",
    description: page.description,
    image: page.image,
    favicon: page.favicon,
    selection: page.selection,
    note,
  };
  await ensureMigrated();
  const target = resolveTarget(await getSettings());
  const { store } = target;
  const existing = await store.findByUrl(canonicalizeUrl(capture.url));
  const pin = enrichPin(
    existing
      ? {
          ...existing,
          note: note?.trim() || existing.note,
          selection: capture.selection?.trim() || existing.selection,
          updatedAt: touch(existing),
          dirty: 1,
        }
      : await makePin(capture, target.idScope),
  );
  await store.put(pin);
  if (target.kind === "local") tickBridge();

  let syncError: string | undefined;
  let outcome: SyncOutcome | undefined;
  try {
    outcome = await syncExtension();
  } catch (cause) {
    syncError = cause instanceof Error ? cause.message : "Sync failed.";
  }

  return { ok: true, pin, target: target.kind, outcome, syncError };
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

  const fresh: LocalPin[] = [];
  const queued = new Set<string>();
  let skipped = 0;
  for (const capture of captures) {
    if (!isHttpUrl(capture.url)) {
      skipped += 1;
      continue;
    }
    const url = canonicalizeUrl(capture.url);
    if (queued.has(url) || (await store.findByUrl(url))) {
      skipped += 1;
      continue;
    }
    queued.add(url);
    fresh.push(enrichPin(await makePin(capture, target.idScope)));
  }
  if (fresh.length) await store.bulkPut(fresh);
  if (fresh.length && target.kind === "local") tickBridge();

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
