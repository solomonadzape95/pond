import { describe, expect, it } from "vitest";
import { DEFAULT_FONT, FONTS, applyFont, getFont, sanitizeFont } from "./font";

describe("sanitizeFont", () => {
  it("accepts every advertised font", () => {
    for (const font of FONTS) {
      expect(sanitizeFont(font.id)).toBe(font.id);
    }
  });

  it("falls back to the default for unknown or missing values", () => {
    expect(sanitizeFont(null)).toBe(DEFAULT_FONT);
    expect(sanitizeFont(undefined)).toBe(DEFAULT_FONT);
    expect(sanitizeFont("")).toBe(DEFAULT_FONT);
    expect(sanitizeFont("comic sans")).toBe(DEFAULT_FONT);
  });
});

describe("font preferences", () => {
  it("defaults to menlo with sans available", () => {
    expect(DEFAULT_FONT).toBe("menlo");
    expect(FONTS.map((font) => font.id)).toEqual(["menlo", "sans"]);
  });

  it("returns the default outside the browser", () => {
    expect(typeof window).toBe("undefined");
    expect(getFont()).toBe(DEFAULT_FONT);
  });

  it("skips DOM application outside the browser", () => {
    expect(() => applyFont("sans")).not.toThrow();
  });
});
