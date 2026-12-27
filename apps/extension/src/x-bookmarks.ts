import type { CapturedPage } from "@pinboard/core";
import { importCaptures, type ImportResult } from "./capture";
import { X_IMPORT_DEFAULT, X_IMPORT_MAX, isXBookmarksUrl } from "./x-bookmarks-url";

export { X_IMPORT_DEFAULT, X_IMPORT_MAX, isXBookmarksUrl } from "./x-bookmarks-url";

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
export const scrapeBookmarks = async (limit: number): Promise<ScrapedPost[]> => {
  const seen = new Map<string, ScrapedPost>();
  const startY = window.scrollY;

  const reportProgress = () => {
    const ext = (
      globalThis as {
        browser?: { runtime?: { sendMessage?: (message: unknown) => unknown } };
        chrome?: { runtime?: { sendMessage?: (message: unknown) => unknown } };
      }
    );
    const send = ext.browser?.runtime?.sendMessage ?? ext.chrome?.runtime?.sendMessage;
    if (!send) return;
    try {
      void Promise.resolve(
        send({ type: "pinboard:import-progress", found: seen.size, limit }),
      ).catch(() => undefined);
    } catch {
      // Progress reporting is best-effort.
    }
  };

  const readText = (element: Element | null | undefined): string => {
    if (!element) return "";
    const html = element as HTMLElement;
    return (html.innerText ?? element.textContent ?? "").trim();
  };

  const collect = (): boolean => {
    const before = seen.size;
    for (const article of document.querySelectorAll('article[data-testid="tweet"]')) {
      // The post's own permalink wraps its timestamp; quoted posts come later
      // in DOM order, so the first match is the bookmarked post.
      const link = article.querySelector("time")?.closest('a[href*="/status/"]');
      const match = link
        ?.getAttribute("href")
        ?.match(/^(?:https:\/\/(?:(?:www|mobile)\.)?(?:x|twitter)\.com)?\/([A-Za-z0-9_]{1,15})\/status\/(\d{1,25})/);
      if (!match) continue;
      const [, handle, id] = match;
      if (!handle || !id || seen.has(id)) continue;

      const nameRoot = article.querySelector('[data-testid="User-Name"]');
      const name = readText(nameRoot?.querySelector("span"));
      const text =
        readText(article.querySelector('[data-testid="tweetText"]')) ||
        readText(article.querySelector('[data-testid="twitterArticleTitle"]'));
      const image =
        article.querySelector('[data-testid="tweetPhoto"] img')?.getAttribute("src") ??
        article.querySelector('[data-testid="card.layoutLarge.media"] img')?.getAttribute("src") ??
        article.querySelector('[data-testid="card.layoutSmall.media"] img')?.getAttribute("src") ??
        article.querySelector("video")?.getAttribute("poster") ??
        "";

      seen.set(id, { handle, id, name, text, image });
      if (seen.size >= limit) {
        reportProgress();
        return true;
      }
    }
    if (seen.size > before) reportProgress();
    return false;
  };

  /**
   * Resolves when newly rendered tweets have settled (short settle window),
   * with a hard cap so an exhausted timeline still reaches the idle limit.
   */
  const waitForNewTweets = (timeoutMs = 1200, settleMs = 180): Promise<void> =>
    new Promise((resolve) => {
      let done = false;
      let settleTimer: ReturnType<typeof setTimeout> | undefined;
      const observer = new MutationObserver((mutations) => {
        if (settleTimer) return;
        const added = mutations.some((mutation) =>
          [...mutation.addedNodes].some((node) => {
            if (node.nodeType !== 1) return false;
            const element = node as Element;
            return (
              element.matches('article[data-testid="tweet"]') ||
              element.querySelector('article[data-testid="tweet"]') !== null
            );
          }),
        );
        if (!added) return;
        settleTimer = setTimeout(finish, settleMs);
      });
      let maxTimer: ReturnType<typeof setTimeout> | undefined;
      function finish() {
        if (done) return;
        done = true;
        observer.disconnect();
        if (settleTimer) clearTimeout(settleTimer);
        if (maxTimer) clearTimeout(maxTimer);
        resolve();
      }
      observer.observe(document.body ?? document.documentElement, {
        childList: true,
        subtree: true,
      });
      maxTimer = setTimeout(finish, timeoutMs);
    });

  const deadline = Date.now() + 5 * 60 * 1000;
  let idleRounds = 0;

  if (!collect()) {
    while (idleRounds < 6 && Date.now() < deadline) {
      const before = seen.size;
      window.scrollBy(0, Math.max(400, window.innerHeight * 0.85));
      await waitForNewTweets();
      if (collect()) break;
      idleRounds = seen.size === before ? idleRounds + 1 : 0;
    }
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
    throw new Error("Open your X bookmarks page (x.com/i/bookmarks) in this tab first.");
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
