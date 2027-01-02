"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import {
  DEFAULT_DOWNLOAD,
  fetchExtensionVersion,
  STORES,
  storeForBrowser,
  UPDATE_HINT,
  useExtensionInstalled,
  type StoreId,
} from "@/lib/client/extension";
import { AnimatedIcon } from "./animated-icon";

const readAgent = () => navigator.userAgent;
const noAgent = () => "";
const readOrigin = () => window.location.origin;
const noOrigin = () => "";
const subscribeNever = () => () => {};

type Props = {
  /** `button`: one call to action for this browser. `list`: every store. */
  variant?: "button" | "list";
  className?: string;
  /** Open the install steps right away instead of collapsing them. */
  helpDefaultOpen?: boolean;
};

/**
 * "Get the extension". Hidden once the extension is detected on this page.
 * Stores without a listing download the bundled zip directly.
 */
export const GetExtension = ({
  variant = "button",
  className,
  helpDefaultOpen = false,
}: Props) => {
  const [latestVersion, setLatestVersion] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void fetchExtensionVersion().then((info) => {
      if (!cancelled) setLatestVersion(info?.version ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  const installed = useExtensionInstalled(latestVersion);
  const agent = useSyncExternalStore(subscribeNever, readAgent, noAgent);
  const origin = useSyncExternalStore(subscribeNever, readOrigin, noOrigin);
  const mine = agent ? storeForBrowser(agent) : null;
  const updaterCommand = `curl -fsSL ${origin}/api/extension/update.sh | sh`;
  const copyUpdaterCommand = async () => {
    try {
      await navigator.clipboard.writeText(updaterCommand);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard access may be unavailable in insecure contexts.
    }
  };

  if (installed) {
    return variant === "list" ? (
      <p className={className ? `get-extension__done ${className}` : "get-extension__done"}>
        The extension is installed in this browser.
      </p>
    ) : null;
  }

  if (variant === "button") {
    const store = mine ? STORES[mine] : null;
    const download = store ?? DEFAULT_DOWNLOAD;
    if (store?.url) {
      return (
        <a
          className={`wall-button get-extension__button ${className ?? ""}`}
          href={store.url}
          target="_blank"
          rel="noreferrer"
        >
          <AnimatedIcon name="link" size={18} target="a" />
          add to {store.label.toLowerCase()}
        </a>
      );
    }
    return (
      <a
        className={`wall-button get-extension__button ${className ?? ""}`}
        href={download.downloadUrl}
        download={download.filename}
      >
        <AnimatedIcon name="link" size={18} target="a" />
        {store ? `download for ${store.label.toLowerCase()}` : "download extension"}
      </a>
    );
  }

  const order: StoreId[] = mine
    ? [mine, ...(["chrome", "firefox", "edge"] as StoreId[]).filter((id) => id !== mine)]
    : ["chrome", "firefox", "edge"];
  const needsUnpackedHelp = order.some((id) => !STORES[id].url);
  const needsChromiumHelp = !STORES.chrome.url || !STORES.edge.url;
  const needsFirefoxHelp = !STORES.firefox.url;

  return (
    <>
      <ul className={className ? `get-extension__list ${className}` : "get-extension__list"}>
        {order.map((id) => {
          const store = STORES[id];
          return (
            <li key={id}>
              {store.url ? (
                <a
                  className="get-extension__store"
                  href={store.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  <span>{store.label}</span>
                  <span className="get-extension__meta">add →</span>
                </a>
              ) : (
                <a
                  className="get-extension__store"
                  href={store.downloadUrl}
                  download={store.filename}
                >
                  <span>{store.label}</span>
                  <span className="get-extension__meta">download ↓</span>
                </a>
              )}
            </li>
          );
        })}
      </ul>
      {needsUnpackedHelp ? (
        <details className="get-extension__help" open={helpDefaultOpen || undefined}>
          <summary>how to install</summary>
          <div className="get-extension__help-body">
            {needsChromiumHelp ? (
              <p>
                <span className="get-extension__help-label">chrome / edge</span>
                unzip → chrome://extensions or edge://extensions → turn on developer mode → load
                unpacked
              </p>
            ) : null}
            {needsFirefoxHelp ? (
              <p>
                <span className="get-extension__help-label">firefox</span>
                open about:debugging#/runtime/this-firefox → load temporary add-on → choose the
                zip
              </p>
            ) : null}
            {needsChromiumHelp ? (
              <div className="get-extension__updater">
                <div className="get-extension__updater-head">
                  <span className="get-extension__updater-label">
                    1-command install / update
                  </span>
                  <button
                    type="button"
                    className={`get-extension__copy${copied ? " get-extension__copy--done" : ""}`}
                    onClick={() => void copyUpdaterCommand()}
                  >
                    {copied ? "copied" : "copy"}
                  </button>
                </div>
                <code className="get-extension__updater-code">{updaterCommand}</code>
                <p className="get-extension__updater-note">
                  works across Chrome, Ardia, Brave, Arc, and Edge (auto-reloads Ardia).
                </p>
              </div>
            ) : null}
            <p>{UPDATE_HINT}</p>
          </div>
        </details>
      ) : null}
    </>
  );
};
