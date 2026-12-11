import { useSyncExternalStore } from "react";

/**
 * "Sync automatically" device preference. On by default: once signed in, the
 * pond links to the account and syncs in the background. Off: nothing reaches
 * the server until the user presses sync.
 */
const KEY = "pinboard.autoSync";
const EVENT = "pinboard:auto-sync";

const read = (): boolean => {
  try {
    return window.localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
};

const subscribe = (onChange: () => void) => {
  const onStorage = (event: StorageEvent) => {
    if (event.key === KEY) onChange();
  };
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
};

export const getAutoSync = (): boolean => (typeof window === "undefined" ? true : read());

export const setAutoSync = (on: boolean): void => {
  try {
    window.localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    // A blocked write only affects this tab.
  }
  window.dispatchEvent(new Event(EVENT));
};

export const useAutoSync = (): boolean => useSyncExternalStore(subscribe, read, () => true);
