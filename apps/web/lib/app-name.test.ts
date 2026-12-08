import { describe, expect, it } from "vitest";
import {
  APP_NAME_MAX_LENGTH,
  DEFAULT_APP_NAME,
  appNameTitle,
  resolveAppName,
  sanitizeAppName,
} from "./app-name";

describe("sanitizeAppName", () => {
  it("lowercases and keeps only the OpenCode alphabet", () => {
    expect(sanitizeAppName("ENCODED")).toBe("encoded");
    expect(sanitizeAppName("penned")).toBe("penned");
    expect(sanitizeAppName("wq1")).toBe("");
    expect(sanitizeAppName("p3n-c0d3")).toBe("pncd");
  });

  it("caps the name at the display limit", () => {
    expect(sanitizeAppName("encodededededed")).toHaveLength(APP_NAME_MAX_LENGTH);
  });

  it("accepts the known names cut from the six glyphs", () => {
    for (const name of ["encoded", "encode", "penned", "opened", "pond", "pend", "node", "code"]) {
      expect(sanitizeAppName(name)).toBe(name);
    }
  });
});

describe("resolveAppName", () => {
  it("falls back when a stored value is empty or invalid", () => {
    expect(resolveAppName(null)).toBe(DEFAULT_APP_NAME);
    expect(resolveAppName("")).toBe(DEFAULT_APP_NAME);
    expect(resolveAppName("wall")).toBe(DEFAULT_APP_NAME);
  });

  it("keeps a valid stored name", () => {
    expect(resolveAppName("POND")).toBe("pond");
  });
});

describe("appNameTitle", () => {
  it("uses a resolved name in the document title", () => {
    expect(appNameTitle("penned")).toBe("penned — keep what matters");
    expect(appNameTitle("xyz")).toBe(`${DEFAULT_APP_NAME} — keep what matters`);
  });
});
