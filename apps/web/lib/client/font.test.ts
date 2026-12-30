import { describe, expect, it } from "vitest";
import { DEFAULT_FONT, FONTS, applyFont, getFont, sanitizeFont } from "./font";

describe("sanitizeFont", () => {
  it("accepts every advertised font", () => {
    for (const font of FONTS) {
      expect(sanitizeFont(font.id)).toBe(font.id);
    }
  });

  it("accepts maple mono", () => {
    expect(sanitizeFont("maple")).toBe("maple");
  });

  it("falls back to menlo for unknown or missing values", () => {
    expect(sanitizeFont(null)).toBe("menlo");
    expect(sanitizeFont(undefined)).toBe("menlo");
    expect(sanitizeFont("")).toBe("menlo");
    expect(sanitizeFont("comic sans")).toBe("menlo");
  });
});

describe("font preferences", () => {
  it("defaults to menlo with all three options available", () => {
    expect(DEFAULT_FONT).toBe("menlo");
    expect(FONTS).toHaveLength(3);
    expect(FONTS.map((font) => font.id)).toEqual(["menlo", "maple", "sans"]);
  });

  it("exposes labels and descriptions for every option", () => {
    expect(FONTS).toEqual([
      { id: "menlo", label: "menlo", description: "crisp system monospace" },
      { id: "maple", label: "maple mono", description: "rounded monospace, soft ink" },
      { id: "sans", label: "instrument sans", description: "clean geometric sans" },
    ]);
  });

  it("returns the default outside the browser", () => {
    expect(typeof window).toBe("undefined");
    expect(getFont()).toBe(DEFAULT_FONT);
  });

  it("skips DOM application outside the browser", () => {
    expect(() => applyFont("sans")).not.toThrow();
    expect(() => applyFont("maple")).not.toThrow();
  });
});
