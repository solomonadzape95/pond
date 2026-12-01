import { describe, expect, it } from "vitest";
import { encodeSyncCode, parseSyncCode } from "./sync-code";

describe("sync codes", () => {
  it("round-trips and trims whitespace", () => {
    const code = encodeSyncCode({ boardId: "board_12345678", syncSecret: "a".repeat(43) });
    expect(parseSyncCode(`  ${code}  `)).toEqual({ boardId: "board_12345678", syncSecret: "a".repeat(43) });
  });

  it("rejects malformed codes", () => {
    expect(() => parseSyncCode("pinboard://short.abc")).toThrow();
    expect(() => parseSyncCode("pinboard://board_12345678.a.b")).toThrow();
    expect(() => parseSyncCode("https://example.com")).toThrow();
    expect(() => parseSyncCode("pinboard://bad board." + "a".repeat(43))).toThrow();
  });
});
