"use client";

import { useEffect, useSyncExternalStore } from "react";
import {
  APP_NAME_STORAGE_KEY,
  DEFAULT_APP_NAME,
  appNameTitle,
  resolveAppName,
} from "@/lib/app-name";

const CHANGE_EVENT = "pinboard:app-name";
let cached: string | null = null;

const read = (): string => {
  if (typeof window === "undefined") return DEFAULT_APP_NAME;
  try {
    return resolveAppName(window.localStorage.getItem(APP_NAME_STORAGE_KEY));
  } catch {
    return DEFAULT_APP_NAME;
  }
};

const getSnapshot = (): string => {
  if (cached === null) cached = read();
  return cached;
};

const getServerSnapshot = (): string => DEFAULT_APP_NAME;

const subscribe = (callback: () => void): (() => void) => {
  if (typeof window === "undefined") return () => {};

  const refresh = () => {
    cached = read();
    callback();
  };

  const onStorage = (event: StorageEvent) => {
    if (event.key === APP_NAME_STORAGE_KEY) refresh();
  };

  window.addEventListener("storage", onStorage);
  window.addEventListener(CHANGE_EVENT, refresh);

  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(CHANGE_EVENT, refresh);
  };
};

export const useAppName = (): string => useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

export const setAppName = (value: string): string => {
  const next = resolveAppName(value);
  cached = next;

  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(APP_NAME_STORAGE_KEY, next);
    } catch {
      // A blocked storage write should not stop the rename in this tab.
    }
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }

  return next;
};

export const useDocumentTitle = (suffix = "keep what matters"): void => {
  const name = useAppName();

  useEffect(() => {
    document.title = suffix === "keep what matters" ? appNameTitle(name) : `${name} — ${suffix}`;
  }, [name, suffix]);
};
