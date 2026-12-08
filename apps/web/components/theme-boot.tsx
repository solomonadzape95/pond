"use client";

import { useEffect } from "react";
import {
  GRID_STORAGE_KEY,
  THEME_STORAGE_KEY,
  applyStoredPreferences,
} from "@/lib/client/theme";

/**
 * Applies the stored presentation preferences to <html> after mount. Kept in
 * the root layout so every route (including auth and admin) reads the same
 * data-theme / data-grid attributes.
 */
export const ThemeBoot = () => {
  useEffect(() => {
    applyStoredPreferences();

    const onStorage = (event: StorageEvent) => {
      if (
        event.key === null ||
        event.key === THEME_STORAGE_KEY ||
        event.key === GRID_STORAGE_KEY
      ) {
        applyStoredPreferences();
      }
    };

    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  return null;
};
