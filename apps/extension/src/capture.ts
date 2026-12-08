import {
  canonicalizeUrl,
  ensureBoard,
  enrichPin,
  isHttpUrl,
  makePin,
  restoreBoardIdentity,
  touch,
  type CapturedPage,
  type LocalPin,
} from "@pinboard/core";
import { getSettings } from "./settings";
import { syncExtension } from "./sync";
import { store } from "./store";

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
  const settings = await getSettings();
  let boardId: string | undefined;
  if (settings.syncCode) {
    try {
      boardId = (await restoreBoardIdentity(settings.syncCode)).boardId;
    } catch {
      boardId = undefined;
    }
  }
  if (boardId) await ensureBoard(store, boardId);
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
      : await makePin(capture, boardId),
  );
  await store.put(pin);

  let syncError: string | undefined;
  try {
    await syncExtension();
  } catch (cause) {
    syncError = cause instanceof Error ? cause.message : "Sync failed.";
  }

  return { ok: true, pin, syncError };
};
