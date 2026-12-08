"use client";

import { useSyncExternalStore } from "react";

export type ThemeId = "midnight" | "light" | "ember" | "tide";
export type GridPreference = "on" | "off";

export type ThemeOption = {
  id: ThemeId;
  label: string;
  description: string;
};

export const DEFAULT_THEME: ThemeId = "midnight";
export const DEFAULT_GRID: GridPreference = "on";
export const THEME_STORAGE_KEY = "pinboard.theme";
export const GRID_STORAGE_KEY = "pinboard.grid";

export const THEMES: readonly ThemeOption[] = [
  { id: "midnight", label: "midnight", description: "ink black, signal blue" },
  { id: "light", label: "light", description: "warm paper, ink black" },
  { id: "ember", label: "ember", description: "warm amber, low lamp light" },
  { id: "tide", label: "tide", description: "cool blue, sea-glass green" },
];

const THEME_EVENT = "pinboard:theme";
const GRID_EVENT = "pinboard:grid";

let themeCache: ThemeId | null = null;
let gridCache: GridPreference | null = null;

const readStorage = (key: string): string | null => {
  if (typeof window === "undefined") return null;

  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};

export const sanitizeTheme = (value: string | null | undefined): ThemeId =>
  THEMES.some((theme) => theme.id === value) ? (value as ThemeId) : DEFAULT_THEME;

export const sanitizeGrid = (value: string | null | undefined): GridPreference =>
  value === "off" ? "off" : DEFAULT_GRID;

const readStoredTheme = (): ThemeId => {
  themeCache = sanitizeTheme(readStorage(THEME_STORAGE_KEY));
  return themeCache;
};

const readStoredGrid = (): GridPreference => {
  gridCache = sanitizeGrid(readStorage(GRID_STORAGE_KEY));
  return gridCache;
};

export const readTheme = (): ThemeId => {
  if (typeof window === "undefined") return DEFAULT_THEME;
  return themeCache ?? readStoredTheme();
};

export const readGrid = (): GridPreference => {
  if (typeof window === "undefined") return DEFAULT_GRID;
  return gridCache ?? readStoredGrid();
};

export const applyTheme = (theme: ThemeId): void => {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.theme = sanitizeTheme(theme);
};

export const applyGrid = (grid: GridPreference): void => {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.grid = sanitizeGrid(grid);
};

export const applyStoredPreferences = (): void => {
  applyTheme(readStoredTheme());
  applyGrid(readStoredGrid());
};

export const setTheme = (theme: ThemeId): void => {
  const next = sanitizeTheme(theme);
  applyTheme(next);

  if (typeof window === "undefined") return;

  themeCache = next;

  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, next);
  } catch {
    // A blocked storage write should not stop the theme from applying in this tab.
  }

  window.dispatchEvent(new Event(THEME_EVENT));
};

export const setGrid = (grid: GridPreference): void => {
  const next = sanitizeGrid(grid);
  applyGrid(next);

  if (typeof window === "undefined") return;

  gridCache = next;

  try {
    window.localStorage.setItem(GRID_STORAGE_KEY, next);
  } catch {
    // A blocked storage write should not stop the grid from applying in this tab.
  }

  window.dispatchEvent(new Event(GRID_EVENT));
};

const subscribeToKey =
  (key: string, eventName: string, invalidate: () => void) =>
  (callback: () => void): (() => void) => {
    if (typeof window === "undefined") return () => {};

    const onStorage = (event: StorageEvent) => {
      if (event.key !== key && event.key !== null) return;
      invalidate();
      callback();
    };

    window.addEventListener("storage", onStorage);
    window.addEventListener(eventName, callback);

    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(eventName, callback);
    };
  };

const subscribeTheme = subscribeToKey(THEME_STORAGE_KEY, THEME_EVENT, () => {
  themeCache = null;
});
const subscribeGrid = subscribeToKey(GRID_STORAGE_KEY, GRID_EVENT, () => {
  gridCache = null;
});

const getServerTheme = (): ThemeId => DEFAULT_THEME;
const getServerGrid = (): GridPreference => DEFAULT_GRID;

export const useTheme = (): ThemeId =>
  useSyncExternalStore(subscribeTheme, readTheme, getServerTheme);

export const useGridPreference = (): GridPreference =>
  useSyncExternalStore(subscribeGrid, readGrid, getServerGrid);
