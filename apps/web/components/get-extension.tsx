"use client";

import { useState, useSyncExternalStore } from "react";
import {
  DEFAULT_DOWNLOAD,
  STORES,
  storeForBrowser,
  UPDATE_HINT,
  useExtensionBridge,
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
 * "Get the extension". The button variant hides once the extension is current;
 * the list variant always keeps downloads and the updater within reach.
 * Stores without a listing download the bundled zip directly.
 */
export const GetExtension = ({
  variant = "button",
  className,
  helpDefaultOpen = false,
}: Props) => {
  const { installed, installedVersion, latestVersion, updateAvailable } = useExtensionBridge();
  const [copied, setCopied] = useState(false);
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

  if (variant === "button") {
    if (installed && !updateAvailable) return null;

    const store = mine ? STORES[mine] : null;
    const download = store ?? DEFAULT_DOWNLOAD;

    if (installed && updateAvailable) {
      const label = `update extension${latestVersion ? ` · v${latestVersion}` : ""}`;
      if (store?.url) {
        return (
          <a
            className={`wall-button get-extension__button ${className ?? ""}`}
            href={store.url}
            target="_blank"
            rel="noreferrer"
          >
            <AnimatedIcon name="link" size={18} target="a" />
            {label}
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
          {label}
        </a>
      );
    }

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
  const needsChromiumHelp = !STORES.chrome.url || !STORES.edge.url;
  const needsFirefoxHelp = !STORES.firefox.url;
  const helpSummary = updateAvailable
    ? "how to update"
    : installed
      ? "reinstall or install on another browser"
      : "how to install";

  return (
    <>
      {installed && updateAvailable ? (
        <div className="get-extension__notice get-extension__notice--update" role="status">
          <p className="get-extension__notice-copy">
            {installedVersion
              ? `Extension v${installedVersion} installed — v${latestVersion} is available.`
              : `An older extension version is installed — v${latestVersion} is available.`}
          </p>
          <p className="get-extension__notice-hint">
            Upgrading from v0.1.0 only needs removing the old unpacked copy once after running
            the updater or downloading the zip; later updates auto-reload in place.
          </p>
        </div>
      ) : null}
      {installed && !updateAvailable ? (
        <p className={className ? `get-extension__done ${className}` : "get-extension__done"}>
          {`Extension${installedVersion ? ` v${installedVersion}` : ""} is installed in this browser.`}
        </p>
      ) : null}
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
      <details
        className="get-extension__help"
        open={helpDefaultOpen || updateAvailable || undefined}
      >
        <summary>{helpSummary}</summary>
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
          <div className="get-extension__updater">
            <div className="get-extension__updater-head">
              <span className="get-extension__updater-label">1-command install / update</span>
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
          <p>{UPDATE_HINT}</p>
        </div>
      </details>
    </>
  );
};
