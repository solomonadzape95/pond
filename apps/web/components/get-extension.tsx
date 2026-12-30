"use client";

import { useSyncExternalStore } from "react";
import {
  DEFAULT_DOWNLOAD,
  STORES,
  storeForBrowser,
  useExtensionInstalled,
  type StoreId,
} from "@/lib/client/extension";
import { AnimatedIcon } from "./animated-icon";

const readAgent = () => navigator.userAgent;
const noAgent = () => "";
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
  const installed = useExtensionInstalled();
  const agent = useSyncExternalStore(subscribeNever, readAgent, noAgent);
  const mine = agent ? storeForBrowser(agent) : null;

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
          </div>
        </details>
      ) : null}
    </>
  );
};
