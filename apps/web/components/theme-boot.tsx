"use client";

import { useEffect } from "react";
import {
  FONT_STORAGE_KEY,
  applyFont,
  getFont,
  sanitizeFont,
} from "@/lib/client/font";
import {
  GRID_STORAGE_KEY,
  THEME_STORAGE_KEY,
  applyStoredPreferences,
} from "@/lib/client/theme";

/**
 * Applies the stored presentation preferences to <html> after mount. Kept in
 * the root layout so every route (including auth and admin) reads the same
 * data-theme / data-font / data-grid attributes.
 */
export const ThemeBoot = () => {
  useEffect(() => {
    applyStoredPreferences();
    applyFont(getFont());

    const onStorage = (event: StorageEvent) => {
      const all = event.key === null;
      if (
        !all &&
        event.key !== THEME_STORAGE_KEY &&
        event.key !== GRID_STORAGE_KEY &&
        event.key !== FONT_STORAGE_KEY
      ) {
        return;
      }

      applyStoredPreferences();
      if (all || event.key === FONT_STORAGE_KEY) {
        applyFont(sanitizeFont(all ? null : event.newValue));
      }
    };

    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  return null;
};
