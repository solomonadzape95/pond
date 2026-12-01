import { beforeEach, describe, expect, it } from "vitest";
import { clearRateLimit, rateLimit } from "./rate-limit";

describe("rateLimit", () => {
  beforeEach(() => {
    clearRateLimit("test");
  });

  it("allows requests up to the limit, then blocks with a retry delay", () => {
    const now = 1_000_000;

    expect(rateLimit("test", 2, 60_000, now)).toMatchObject({ ok: true });
    expect(rateLimit("test", 2, 60_000, now + 1)).toMatchObject({ ok: true });
    expect(rateLimit("test", 2, 60_000, now + 2)).toEqual({
      ok: false,
      retryAfter: 60,
    });
  });

  it("starts a fresh window after the reset time", () => {
    const now = 2_000_000;

    rateLimit("test", 1, 10_000, now);
    expect(rateLimit("test", 1, 10_000, now + 1)).toMatchObject({ ok: false });
    expect(rateLimit("test", 1, 10_000, now + 10_000)).toMatchObject({ ok: true });
  });

  it("keeps buckets independent", () => {
    const now = 3_000_000;

    rateLimit("a", 1, 60_000, now);
    expect(rateLimit("b", 1, 60_000, now)).toMatchObject({ ok: true });
    expect(rateLimit("a", 1, 60_000, now)).toMatchObject({ ok: false });
  });
});
