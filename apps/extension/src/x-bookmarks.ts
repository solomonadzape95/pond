import type { CapturedPage } from "@pinboard/core";
import { importCaptures, type ImportResult } from "./capture";

export const X_IMPORT_MAX = 1000;
export const X_IMPORT_DEFAULT = 100;

/**
 * True for the signed-in X bookmarks timeline (x.com or twitter.com). X now
 * serves bookmarks at /i/history; /i/bookmarks is kept for older layouts.
 */
export const isXBookmarksUrl = (raw: string | undefined): boolean => {
  if (!raw) return false;
  try {
    const url = new URL(raw);
    const host = url.hostname.replace(/^(www|mobile)\./, "");
    return (
      url.protocol === "https:" &&
      (host === "x.com" || host === "twitter.com") &&
      /^\/i\/(bookmarks|history)(\/[A-Za-z0-9_-]+)?\/?$/.test(url.pathname)
    );
  } catch {
    return false;
  }
};

type ScrapedPost = {
  handle: string;
  id: string;
  name: string;
  text: string;
  image: string;
};

/**
 * Runs inside the X tab, only after the user clicks import. It scrolls the
 * bookmarks timeline (X renders it lazily and recycles rows), collects posts
 * as they appear, and restores the scroll position. It must stay
 * self-contained: `executeScript` serializes only this function.
 */
const scrapeBookmarks = async (limit: number): Promise<ScrapedPost[]> => {
  const seen = new Map<string, ScrapedPost>();
  const startY = window.scrollY;

  const collect = (): boolean => {
    for (const article of document.querySelectorAll('article[data-testid="tweet"]')) {
      // The post's own permalink wraps its timestamp; quoted posts come later
      // in DOM order, so the first match is the bookmarked post.
      const link = article.querySelector("time")?.closest('a[href*="/status/"]');
      const match = link?.getAttribute("href")?.match(/^\/([A-Za-z0-9_]{1,15})\/status\/(\d{1,25})/);
      if (!match) continue;
      const [, handle, id] = match;
      if (!handle || !id || seen.has(id)) continue;

      const nameRoot = article.querySelector('[data-testid="User-Name"]');
      const name = (nameRoot?.querySelector("span") as HTMLElement | null)?.innerText?.trim() ?? "";
      const text =
        (article.querySelector('[data-testid="tweetText"]') as HTMLElement | null)?.innerText?.trim() ?? "";
      const image =
        article.querySelector('[data-testid="tweetPhoto"] img')?.getAttribute("src") ?? "";

      seen.set(id, { handle, id, name, text, image });
      if (seen.size >= limit) return true;
    }
    return false;
  };

  const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const deadline = Date.now() + 5 * 60 * 1000;
  let idleRounds = 0;

  while (!collect() && idleRounds < 6 && Date.now() < deadline) {
    const before = seen.size;
    window.scrollBy(0, Math.max(400, window.innerHeight * 0.85));
    await pause(900);
    idleRounds = seen.size === before ? idleRounds + 1 : 0;
  }

  window.scrollTo(0, startY);
  return [...seen.values()].slice(0, limit);
};

const clip = (value: unknown, max: number): string =>
  typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";

/**
 * Page content is attacker-controlled. Rebuild each URL from validated parts
 * instead of trusting anything the page returned.
 */
export const toCapture = (raw: unknown): CapturedPage | null => {
  if (typeof raw !== "object" || raw === null) return null;
  const post = raw as Record<string, unknown>;
  const handle = typeof post.handle === "string" ? post.handle : "";
  const id = typeof post.id === "string" ? post.id : "";
  if (!/^[A-Za-z0-9_]{1,15}$/.test(handle) || !/^\d{1,25}$/.test(id)) return null;

  const name = clip(post.name, 80) || `@${handle}`;
  const text = clip(post.text, 2000);
  const image = clip(post.image, 2000);
  const safeImage = /^https:\/\/pbs\.twimg\.com\//.test(image) ? image : "";
  const lead = text ? `: ${text.length > 120 ? `${text.slice(0, 117)}…` : text}` : "";

  return {
    url: `https://x.com/${handle}/status/${id}`,
    title: `${name} (@${handle})${lead}`,
    description: text,
    image: safeImage,
  };
};

export type XImportResult = ImportResult & { found: number };

/** Reads up to `limit` bookmarks from the open X tab and saves them as drops. */
export const importXBookmarks = async (tabId: number, limit: number): Promise<XImportResult> => {
  const tab = await browser.tabs.get(tabId);
  if (!isXBookmarksUrl(tab.url)) {
    throw new Error("Open your X bookmarks page (x.com/i/history) in this tab first.");
  }
  const capped = Math.min(Math.max(Math.floor(limit) || X_IMPORT_DEFAULT, 1), X_IMPORT_MAX);

  const [result] = await browser.scripting.executeScript({
    target: { tabId },
    func: scrapeBookmarks,
    args: [capped],
  });
  const scraped = Array.isArray(result?.result) ? (result.result as unknown[]) : [];
  const captures = scraped
    .slice(0, capped)
    .map(toCapture)
    .filter((capture): capture is CapturedPage => capture !== null);

  if (!captures.length) {
    throw new Error("No bookmarks were found on this page. Scroll the list once and try again.");
  }
  return { ...(await importCaptures(captures)), found: captures.length };
};
