import { useEffect, useState } from "react";

/**
 * Store listings, set at build time once each store approves the extension:
 * NEXT_PUBLIC_CHROME_STORE_URL, NEXT_PUBLIC_FIREFOX_STORE_URL,
 * NEXT_PUBLIC_EDGE_STORE_URL. Unset stores fall back to the bundled zip.
 */
export type StoreId = "chrome" | "firefox" | "edge";

export type Store = {
  label: string;
  url: string;
  downloadUrl: string;
  filename: string;
  installHint: string;
};

export const STORES: Record<StoreId, Store> = {
  chrome: {
    label: "Chrome",
    url: process.env.NEXT_PUBLIC_CHROME_STORE_URL ?? "",
    downloadUrl: "/downloads/pond-chrome.zip",
    filename: "pond-chrome.zip",
    installHint: "Unzip → open chrome://extensions → turn on Developer mode → Load unpacked.",
  },
  edge: {
    label: "Edge",
    url: process.env.NEXT_PUBLIC_EDGE_STORE_URL ?? "",
    downloadUrl: "/downloads/pond-chrome.zip",
    filename: "pond-chrome.zip",
    installHint: "Unzip → open edge://extensions → turn on Developer mode → Load unpacked.",
  },
  firefox: {
    label: "Firefox",
    url: process.env.NEXT_PUBLIC_FIREFOX_STORE_URL ?? "",
    downloadUrl: "/downloads/pond-firefox.zip",
    filename: "pond-firefox.zip",
    installHint:
      "Open about:debugging#/runtime/this-firefox → Load Temporary Add-on → choose the zip.",
  },
};

/** Fallback for browsers without a matching store (Safari, mobile, etc.). */
export const DEFAULT_DOWNLOAD = STORES.chrome;

/** The store for this browser; Chromium browsers other than Edge use Chrome's. */
export const storeForBrowser = (userAgent: string): StoreId | null => {
  if (/Edg\//.test(userAgent)) return "edge";
  if (/Firefox\//.test(userAgent)) return "firefox";
  if (/Chrome\//.test(userAgent) && !/Mobile/.test(userAgent)) return "chrome";
  return null;
};

/**
 * True once the extension's bridge script on this page answers. The bridge
 * replies "ready" to a "hello"; a short wait without an answer means it is
 * not installed (or not enabled for this site).
 */
export const useExtensionInstalled = (): boolean | null => {
  const [installed, setInstalled] = useState<boolean | null>(null);

  useEffect(() => {
    let answered = false;
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const data = event.data as { source?: string; type?: string } | null;
      if (data?.source === "pond-extension") {
        answered = true;
        setInstalled(true);
      }
    };
    window.addEventListener("message", onMessage);
    window.postMessage({ source: "pond-web", type: "hello" }, window.location.origin);
    const timer = window.setTimeout(() => {
      if (!answered) setInstalled(false);
    }, 1200);
    return () => {
      window.removeEventListener("message", onMessage);
      window.clearTimeout(timer);
    };
  }, []);

  return installed;
};
