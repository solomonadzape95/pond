"use client";

import { useSyncExternalStore } from "react";
import { STORES, storeForBrowser, useExtensionInstalled, type StoreId } from "@/lib/client/extension";
import { AnimatedIcon } from "./animated-icon";

const readAgent = () => navigator.userAgent;
const noAgent = () => "";
const subscribeNever = () => () => {};

type Props = {
  /** `button`: one call to action for this browser. `list`: every store. */
  variant?: "button" | "list";
  className?: string;
};

/**
 * "Get the extension". Hidden once the extension is detected on this page.
 * Stores without a listing yet read "coming soon" instead of a dead link.
 */
export const GetExtension = ({ variant = "button", className }: Props) => {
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
    if (!store) return null;
    return store.url ? (
      <a
        className={`wall-button get-extension__button ${className ?? ""}`}
        href={store.url}
        target="_blank"
        rel="noreferrer"
      >
        <AnimatedIcon name="link" size={18} target="a" />
        add to {store.label.toLowerCase()}
      </a>
    ) : (
      <span className={`wall-button get-extension__button get-extension__button--soon ${className ?? ""}`}>
        extension coming soon
      </span>
    );
  }

  const order: StoreId[] = mine ? [mine, ...(["chrome", "firefox", "edge"] as StoreId[]).filter((id) => id !== mine)] : ["chrome", "firefox", "edge"];
  return (
    <ul className={className ? `get-extension__list ${className}` : "get-extension__list"}>
      {order.map((id) => {
        const store = STORES[id];
        return (
          <li key={id}>
            {store.url ? (
              <a className="get-extension__store" href={store.url} target="_blank" rel="noreferrer">
                <span>{store.label}</span>
                <span className="get-extension__meta">add →</span>
              </a>
            ) : (
              <span className="get-extension__store get-extension__store--soon">
                <span>{store.label}</span>
                <span className="get-extension__meta">soon</span>
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
};
