/**
 * Pure helpers for recognizing the X bookmarks timeline. Kept free of Dexie
 * and app imports so it can load in any context (and in unit tests).
 */
export const X_IMPORT_MAX = 1000;
export const X_IMPORT_DEFAULT = 100;

export const IMPORT_RUNNING_KEY = "pinboard.importRunning";
export const IMPORT_PROGRESS_KEY = "pinboard.importProgress";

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
