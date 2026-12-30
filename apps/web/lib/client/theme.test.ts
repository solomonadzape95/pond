import { describe, expect, it } from "vitest";
import {
  DEFAULT_GRID,
  DEFAULT_THEME,
  THEMES,
  sanitizeGrid,
  sanitizeTheme,
} from "./theme";

describe("themes", () => {
  it("offers only dark and light", () => {
    expect(THEMES.map((theme) => theme.id)).toEqual(["dark", "light"]);
  });

  it("defaults to dark", () => {
    expect(DEFAULT_THEME).toBe("dark");
  });
});

describe("sanitizeTheme", () => {
  it("accepts dark and light", () => {
    expect(sanitizeTheme("dark")).toBe("dark");
    expect(sanitizeTheme("light")).toBe("light");
  });

  it("migrates legacy and unknown values to dark", () => {
    expect(sanitizeTheme("midnight")).toBe("dark");
    expect(sanitizeTheme("ember")).toBe("dark");
    expect(sanitizeTheme("tide")).toBe("dark");
    expect(sanitizeTheme("sepia")).toBe("dark");
    expect(sanitizeTheme(null)).toBe("dark");
    expect(sanitizeTheme(undefined)).toBe("dark");
    expect(sanitizeTheme("")).toBe("dark");
  });
});

describe("sanitizeGrid", () => {
  it("only turns the grid off explicitly", () => {
    expect(sanitizeGrid("off")).toBe("off");
    expect(sanitizeGrid("on")).toBe("on");
    expect(sanitizeGrid(null)).toBe(DEFAULT_GRID);
  });
});
