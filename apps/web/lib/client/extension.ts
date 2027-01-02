import { useEffect, useRef, useState } from "react";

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

type ExtensionVersionParts = [number, number, number];

const parseExtensionVersion = (
  raw: string | null | undefined,
): ExtensionVersionParts | null => {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().replace(/^v/i, "");
  if (!trimmed) return null;
  const core = trimmed.split("+")[0]?.split("-")[0] ?? "";
  if (!core) return null;
  const parts = core.split(".");
  if (parts.length === 0 || parts.length > 3) return null;
  const numbers: number[] = [];
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    const value = Number(part);
    if (!Number.isSafeInteger(value)) return null;
    numbers.push(value);
  }
  return [numbers[0] ?? 0, numbers[1] ?? 0, numbers[2] ?? 0];
};

/**
 * True when `candidate` is a strictly newer semver core than `current`.
 * An unparseable or missing `current` (for example the v0.1.0 bridge that
 * replies "ready" without a version) counts as older.
 */
export const isNewerExtensionVersion = (
  candidate: string,
  current: string | null | undefined,
): boolean => {
  const next = parseExtensionVersion(candidate);
  if (!next) return false;
  const prev = parseExtensionVersion(current);
  if (!prev) return true;
  for (let index = 0; index < 3; index += 1) {
    if (next[index] !== prev[index]) return (next[index] ?? 0) > (prev[index] ?? 0);
  }
  return false;
};

export type ExtensionBridgeState = {
  installed: boolean | null;
  installedVersion: string | null;
  latestVersion: string | null;
  updateAvailable: boolean;
};

/**
 * Tracks the extension's bridge presence, installed version, and whether the
 * deployed version is newer. The bridge replies "ready" to a "hello"; a short
 * wait without an answer means it is not installed (or not enabled for this
 * site). When the deployed version is known, a second hello tells the
 * extension to check for an update.
 */
export const useExtensionBridge = (
  latestVersionOverride?: string | null,
): ExtensionBridgeState => {
  const [installed, setInstalled] = useState<boolean | null>(null);
  const [installedVersion, setInstalledVersion] = useState<string | null>(null);
  const [fetchedLatest, setFetchedLatest] = useState<string | null>(null);
  const helloRef = useRef<((version?: string | null) => void) | null>(null);

  useEffect(() => {
    if (latestVersionOverride !== undefined) return;
    let cancelled = false;
    void fetchExtensionVersion().then((info) => {
      if (!cancelled) setFetchedLatest(info?.version ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, [latestVersionOverride]);

  const latestVersion =
    latestVersionOverride !== undefined ? latestVersionOverride : fetchedLatest;

  useEffect(() => {
    let answered = false;
    let cancelled = false;
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const data = event.data as
        | { source?: string; type?: string; version?: unknown }
        | null;
      if (data?.source !== "pond-extension") return;
      answered = true;
      setInstalled(true);
      if (typeof data.version === "string" && data.version.trim()) {
        setInstalledVersion(data.version.trim());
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
    helloRef.current = hello;
    window.addEventListener("message", onMessage);
    hello();
    const timer = window.setTimeout(() => {
      if (!answered) setInstalled(false);
    }, 1200);
    return () => {
      cancelled = true;
      helloRef.current = null;
      window.removeEventListener("message", onMessage);
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (!latestVersion) return;
    helloRef.current?.(latestVersion);
  }, [latestVersion]);

  const updateAvailable =
    installed === true &&
    latestVersion !== null &&
    isNewerExtensionVersion(latestVersion, installedVersion);

  return { installed, installedVersion, latestVersion, updateAvailable };
};

/** Thin presence-only wrapper; see `useExtensionBridge` for version state. */
export const useExtensionInstalled = (latestVersion?: string | null): boolean | null =>
  useExtensionBridge(latestVersion).installed;
