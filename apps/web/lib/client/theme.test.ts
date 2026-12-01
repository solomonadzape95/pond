import { describe, expect, it } from "vitest";
import {
  DEFAULT_GRID,
  DEFAULT_THEME,
  THEMES,
  sanitizeGrid,
  sanitizeTheme,
} from "./theme";

describe("sanitizeTheme", () => {
  it("accepts every advertised theme", () => {
    for (const theme of THEMES) {
      expect(sanitizeTheme(theme.id)).toBe(theme.id);
    }
  });

  it("falls back to the default for unknown or missing values", () => {
    expect(sanitizeTheme(null)).toBe(DEFAULT_THEME);
    expect(sanitizeTheme(undefined)).toBe(DEFAULT_THEME);
    expect(sanitizeTheme("")).toBe(DEFAULT_THEME);
    expect(sanitizeTheme("sepia")).toBe(DEFAULT_THEME);
  });

  it("includes a light option", () => {
    expect(THEMES.some((theme) => theme.id === "light")).toBe(true);
  });
});

describe("sanitizeGrid", () => {
  it("only turns the grid off explicitly", () => {
    expect(sanitizeGrid("off")).toBe("off");
    expect(sanitizeGrid("on")).toBe("on");
    expect(sanitizeGrid(null)).toBe(DEFAULT_GRID);
  });
});
