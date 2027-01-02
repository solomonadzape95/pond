import { useEffect, useState } from "react";

/**
 * Store listings, set at build time once each store approves the extension:
 * NEXT_PUBLIC_CHROME_STORE_URL, NEXT_PUBLIC_FIREFOX_STORE_URL,
 * NEXT_PUBLIC_EDGE_STORE_URL. Unset stores fall back to the bundled zip.
 */
export type StoreId = "chrome" | "firefox" | "edge";

export const UPDATE_HINT =
  "to update without losing local data: unzip into the same folder and click reload — don't remove the extension.";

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
    installHint: `Unzip → open chrome://extensions → turn on Developer mode → Load unpacked. ${UPDATE_HINT}`,
  },
  edge: {
    label: "Edge",
    url: process.env.NEXT_PUBLIC_EDGE_STORE_URL ?? "",
    downloadUrl: "/downloads/pond-chrome.zip",
    filename: "pond-chrome.zip",
    installHint: `Unzip → open edge://extensions → turn on Developer mode → Load unpacked. ${UPDATE_HINT}`,
  },
  firefox: {
    label: "Firefox",
    url: process.env.NEXT_PUBLIC_FIREFOX_STORE_URL ?? "",
    downloadUrl: "/downloads/pond-firefox.zip",
    filename: "pond-firefox.zip",
    installHint: `Open about:debugging#/runtime/this-firefox → Load Temporary Add-on → choose the zip. ${UPDATE_HINT}`,
  },
};

/** Fallback for browsers without a matching store (Safari, mobile, etc.). */
export const DEFAULT_DOWNLOAD = STORES.chrome;

export const EXTENSION_ID = "ebhabidddfginapikhckdocmpgldjaog";

export type ExtensionVersionInfo = {
  version: string;
  extensionId?: string;
  chromeUrl?: string;
  firefoxUrl?: string;
  updaterSh?: string;
  updaterPs1?: string;
};

let versionRequest: Promise<ExtensionVersionInfo | null> | null = null;

/** Reads the deployed extension version once per page load (best-effort). */
export const fetchExtensionVersion = (): Promise<ExtensionVersionInfo | null> => {
  if (!versionRequest) {
    versionRequest = (async () => {
      try {
        const response = await fetch("/api/extension/version", { cache: "no-store" });
        if (!response.ok) return null;
        const data = (await response.json()) as Partial<ExtensionVersionInfo> | null;
        if (!data || typeof data.version !== "string" || !data.version.trim()) return null;
        return { ...data, version: data.version.trim() };
      } catch {
        return null;
      }
    })();
  }
  return versionRequest;
};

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
 * not installed (or not enabled for this site). When the deployed version is
 * known, a second hello tells the extension to check for an update.
 */
export const useExtensionInstalled = (latestVersion?: string | null): boolean | null => {
  const [installed, setInstalled] = useState<boolean | null>(null);

  useEffect(() => {
    let answered = false;
    let cancelled = false;
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const data = event.data as { source?: string; type?: string } | null;
      if (data?.source === "pond-extension") {
        answered = true;
        setInstalled(true);
      }
    };
    const hello = (version?: string | null) => {
      if (cancelled) return;
      window.postMessage(
        {
          source: "pond-web",
          type: "hello",
          ...(typeof version === "string" && version ? { latestExtensionVersion: version } : {}),
        },
        window.location.origin,
      );
    };
    window.addEventListener("message", onMessage);
    hello(latestVersion);
    if (latestVersion === undefined) {
      void fetchExtensionVersion().then((info) => {
        if (!cancelled && info?.version) hello(info.version);
      });
    }
    const timer = window.setTimeout(() => {
      if (!answered) setInstalled(false);
    }, 1200);
    return () => {
      cancelled = true;
      window.removeEventListener("message", onMessage);
      window.clearTimeout(timer);
    };
  }, [latestVersion]);

  return installed;
};
