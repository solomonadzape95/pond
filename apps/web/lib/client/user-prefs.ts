import { useSyncExternalStore } from "react";
import type { SavedBundle } from "@pinboard/core";

/**
 * Device preferences for the pond: auto-tag rules and saved bundles. Stored in
 * localStorage and shared across tabs through a custom event + `storage`.
 */
const AUTO_TAG_KEY = "pinboard.autoTagRules";
const AUTO_TAG_EVENT = "pinboard:auto-tag-rules";
const BUNDLES_KEY = "pinboard.bundles";
const BUNDLES_EVENT = "pinboard:bundles";

const EMPTY_BUNDLES: SavedBundle[] = [];

const readAutoTagRules = (): string => {
  try {
    return window.localStorage.getItem(AUTO_TAG_KEY) ?? "";
  } catch {
    return "";
  }
};

const subscribeAutoTagRules = (onChange: () => void) => {
  const onStorage = (event: StorageEvent) => {
    if (event.key === AUTO_TAG_KEY) onChange();
  };
  window.addEventListener(AUTO_TAG_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(AUTO_TAG_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
};

export const getAutoTagRules = (): string =>
  typeof window === "undefined" ? "" : readAutoTagRules();

export const setAutoTagRules = (rules: string): void => {
  const value = typeof rules === "string" ? rules : "";
  try {
    window.localStorage.setItem(AUTO_TAG_KEY, value);
  } catch {
    // A blocked write only affects this tab.
  }
  window.dispatchEvent(new Event(AUTO_TAG_EVENT));
};

export const useAutoTagRules = (): string =>
  useSyncExternalStore(subscribeAutoTagRules, readAutoTagRules, () => "");

const parseBundles = (raw: string | null): SavedBundle[] => {
  if (!raw) return EMPTY_BUNDLES;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return EMPTY_BUNDLES;
    const bundles = parsed.filter(
      (item): item is SavedBundle =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as { id?: unknown }).id === "string" &&
        typeof (item as { name?: unknown }).name === "string",
    );
    return bundles;
  } catch {
    return EMPTY_BUNDLES;
  }
};

// `useSyncExternalStore` needs a stable snapshot for an unchanged raw value,
// otherwise React sees a new array on every render.
let cachedRaw: string | null | undefined = undefined;
let cachedBundles: SavedBundle[] = EMPTY_BUNDLES;

const readBundles = (): SavedBundle[] => {
  try {
    const raw = window.localStorage.getItem(BUNDLES_KEY);
    if (cachedRaw === raw) return cachedBundles;
    const parsed = parseBundles(raw);
    cachedRaw = raw;
    cachedBundles = parsed.length ? parsed : EMPTY_BUNDLES;
    return cachedBundles;
  } catch {
    return EMPTY_BUNDLES;
  }
};

const subscribeBundles = (onChange: () => void) => {
  const onStorage = (event: StorageEvent) => {
    if (event.key === BUNDLES_KEY) onChange();
  };
  window.addEventListener(BUNDLES_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(BUNDLES_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
};

export const getBundles = (): SavedBundle[] =>
  typeof window === "undefined" ? EMPTY_BUNDLES : readBundles();

export const setBundles = (bundles: SavedBundle[]): void => {
  const next = Array.isArray(bundles) ? bundles : [];
  try {
    window.localStorage.setItem(BUNDLES_KEY, JSON.stringify(next));
  } catch {
    // A blocked write only affects this tab.
  }
  window.dispatchEvent(new Event(BUNDLES_EVENT));
};

export const useBundles = (): SavedBundle[] =>
  useSyncExternalStore(subscribeBundles, readBundles, () => EMPTY_BUNDLES);

/** Adds a bundle, or replaces the existing bundle with the same id. */
export const saveBundle = (bundle: SavedBundle): SavedBundle[] => {
  const current = getBundles();
  const index = current.findIndex((item) => item.id === bundle.id);
  const next =
    index >= 0
      ? current.map((item, position) => (position === index ? bundle : item))
      : [...current, bundle];
  setBundles(next);
  return next;
};

export const removeBundle = (id: string): SavedBundle[] => {
  const current = getBundles();
  const next = current.filter((bundle) => bundle.id !== id);
  if (next.length !== current.length) setBundles(next);
  return next;
};
