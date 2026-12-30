"use client";

import { useSyncExternalStore } from "react";

export type FontId = "menlo" | "maple" | "sans";

export type FontOption = {
  id: FontId;
  label: string;
  description: string;
};

export const DEFAULT_FONT: FontId = "menlo";
export const FONT_STORAGE_KEY = "pinboard.font";

export const FONTS = [
  { id: "menlo", label: "menlo", description: "crisp system monospace" },
  { id: "maple", label: "maple mono", description: "rounded monospace, soft ink" },
  { id: "sans", label: "instrument sans", description: "clean geometric sans" },
] as const;

const FONT_EVENT = "pinboard:font";

let fontCache: FontId | null = null;

const readStorage = (key: string): string | null => {
  if (typeof window === "undefined") return null;

  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};

export const sanitizeFont = (value: string | null | undefined): FontId =>
  FONTS.some((font) => font.id === value) ? (value as FontId) : DEFAULT_FONT;

const readStoredFont = (): FontId => {
  fontCache = sanitizeFont(readStorage(FONT_STORAGE_KEY));
  return fontCache;
};

export const getFont = (): FontId => {
  if (typeof window === "undefined") return DEFAULT_FONT;
  return fontCache ?? readStoredFont();
};

export const applyFont = (font: FontId): void => {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.font = sanitizeFont(font);
};

export const setFont = (font: FontId): void => {
  const next = sanitizeFont(font);
  applyFont(next);

  if (typeof window === "undefined") return;

  fontCache = next;

  try {
    window.localStorage.setItem(FONT_STORAGE_KEY, next);
  } catch {
    // A blocked storage write should not stop the font from applying in this tab.
  }

  window.dispatchEvent(new Event(FONT_EVENT));
};

const subscribeFont = (callback: () => void): (() => void) => {
  if (typeof window === "undefined") return () => {};

  const onStorage = (event: StorageEvent) => {
    if (event.key !== FONT_STORAGE_KEY && event.key !== null) return;
    fontCache = null;
    callback();
  };

  window.addEventListener("storage", onStorage);
  window.addEventListener(FONT_EVENT, callback);

  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(FONT_EVENT, callback);
  };
};

export const useFont = (): FontId =>
  useSyncExternalStore(subscribeFont, getFont, () => DEFAULT_FONT);
