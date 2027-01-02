import { describe, expect, it } from "vitest";
import type { ExtensionStatus, SyncStateSnapshot } from "@/src/messages";
import {
  formatRelativeTime,
  hostOf,
  importSummary,
  isNewerVersion,
  mergeUniqueTags,
  parseTagInput,
  syncStatusText,
} from "@/src/popup-helpers";

const accountStatus = (overrides: Partial<ExtensionStatus> = {}): ExtensionStatus => ({
  target: "account",
  webUrl: "https://pond.test",
  localCount: 0,
  account: {
    label: "this browser",
    boardId: "board-123",
    status: "ok",
    locked: false,
  },
  ...overrides,
});

const idle = (overrides: Partial<SyncStateSnapshot> = {}): SyncStateSnapshot => ({
  state: "idle",
  ...overrides,
});

describe("isNewerVersion", () => {
  it("compares numeric parts instead of strings", () => {
    expect(isNewerVersion("0.2.0", "0.1.0")).toBe(true);
    expect(isNewerVersion("0.10.0", "0.9.0")).toBe(true);
    expect(isNewerVersion("1.0.0", "0.99.99")).toBe(true);
    expect(isNewerVersion("0.1.0", "0.1.0")).toBe(false);
    expect(isNewerVersion("0.1.0", "0.2.0")).toBe(false);
    expect(isNewerVersion("0.9.0", "0.10.0")).toBe(false);
  });

  it("accepts a leading v and build metadata", () => {
    expect(isNewerVersion("v0.2.0", "0.1.9")).toBe(true);
    expect(isNewerVersion("0.2.0+build.5", "0.2.0")).toBe(false);
  });

  it("orders prereleases below the release and compares identifiers", () => {
    expect(isNewerVersion("1.0.0", "1.0.0-beta.1")).toBe(true);
    expect(isNewerVersion("1.0.0-beta.2", "1.0.0-beta.1")).toBe(true);
    expect(isNewerVersion("1.0.0-beta.10", "1.0.0-beta.2")).toBe(true);
    expect(isNewerVersion("1.0.0-beta.1", "1.0.0-beta")).toBe(true);
    expect(isNewerVersion("1.0.0-alpha", "1.0.0-beta")).toBe(false);
    expect(isNewerVersion("1.0.0-1", "1.0.0-alpha")).toBe(false);
    expect(isNewerVersion("1.0.0-alpha", "1.0.0-1")).toBe(true);
  });

  it("handles short versions and rejects malformed input", () => {
    expect(isNewerVersion("0.2", "0.1.9")).toBe(true);
    expect(isNewerVersion("1", "0.9.9")).toBe(true);
    expect(isNewerVersion("", "1.0.0")).toBe(false);
    expect(isNewerVersion("latest", "1.0.0")).toBe(false);
    expect(isNewerVersion("1.0.0", "not-a-version")).toBe(false);
    expect(isNewerVersion("1.2.3.4", "1.2.3")).toBe(false);
  });
});

describe("hostOf", () => {
  it("returns the hostname without a leading www.", () => {
    expect(hostOf("https://www.example.com/path?q=1")).toBe("example.com");
    expect(hostOf("https://sub.example.com/article")).toBe("sub.example.com");
    expect(hostOf("http://localhost:3000/board")).toBe("localhost");
  });

  it("returns the raw input for malformed or relative urls", () => {
    expect(hostOf("")).toBe("");
    expect(hostOf("not a url")).toBe("not a url");
    expect(hostOf("/relative/path")).toBe("/relative/path");
  });
});

describe("formatRelativeTime", () => {
  const now = 1_700_000_000_000;

  it("describes recent timestamps in compact units", () => {
    expect(formatRelativeTime(now, now)).toBe("just now");
    expect(formatRelativeTime(now - 59_999, now)).toBe("just now");
    expect(formatRelativeTime(now - 60_000, now)).toBe("1m ago");
    expect(formatRelativeTime(now - 3 * 60_000, now)).toBe("3m ago");
    expect(formatRelativeTime(now - 59 * 60_000, now)).toBe("59m ago");
    expect(formatRelativeTime(now - 60 * 60_000, now)).toBe("1h ago");
    expect(formatRelativeTime(now - 2 * 3_600_000, now)).toBe("2h ago");
    expect(formatRelativeTime(now - 23 * 3_600_000, now)).toBe("23h ago");
    expect(formatRelativeTime(now - 24 * 3_600_000, now)).toBe("1d ago");
    expect(formatRelativeTime(now - 4 * 86_400_000, now)).toBe("4d ago");
    expect(formatRelativeTime(now - 6 * 86_400_000, now)).toBe("6d ago");
    expect(formatRelativeTime(now - 7 * 86_400_000, now)).toBe("1w ago");
    expect(formatRelativeTime(now - 21 * 86_400_000, now)).toBe("3w ago");
  });

  it("clamps future or malformed timestamps to just now", () => {
    expect(formatRelativeTime(now + 10_000, now)).toBe("just now");
    expect(formatRelativeTime(Number.NaN, now)).toBe("just now");
  });
});

describe("parseTagInput", () => {
  it("splits, trims, lowercases, strips hashes, and drops empties", () => {
    expect(parseTagInput("  #Design , RESEARCH , ##Foo ,, # ")).toEqual([
      "design",
      "research",
      "foo",
    ]);
  });

  it("caps each tag at 40 characters and handles blank input", () => {
    const long = `#${"A".repeat(60)}`;
    const parsed = parseTagInput(long);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toBe("a".repeat(40));
    expect(parseTagInput("")).toEqual([]);
    expect(parseTagInput(" , , ")).toEqual([]);
  });
});

describe("mergeUniqueTags", () => {
  it("preserves order, normalizes, and removes duplicates", () => {
    expect(mergeUniqueTags(["Design", " #design "], ["research", "#DESIGN", "notes"])).toEqual([
      "design",
      "research",
      "notes",
    ]);
  });

  it("caps the merged list at max and supports max 0", () => {
    expect(mergeUniqueTags(["a", "b"], ["b", "c", "d"], 3)).toEqual(["a", "b", "c"]);
    expect(mergeUniqueTags(["a", "b"], ["c"], 0)).toEqual([]);
    expect(mergeUniqueTags([], ["x", "x", " y "])).toEqual(["x", "y"]);
  });

  it("caps the default list at 20 tags", () => {
    const many = Array.from({ length: 25 }, (_, index) => `tag-${index}`);
    expect(mergeUniqueTags(many, ["one-more"])).toHaveLength(20);
  });

  it("handles long and empty values", () => {
    const long = "x".repeat(60);
    expect(mergeUniqueTags([], ["", "  ", `#${long}`])).toEqual(["x".repeat(40)]);
  });
});

describe("importSummary", () => {
  it("surfaces errors with a fallback", () => {
    expect(importSummary({ ok: false, finishedAt: 1 })).toBe("Could not import bookmarks.");
    expect(importSummary({ ok: false, error: "  Could not scroll  ", finishedAt: 1 })).toBe(
      "Could not scroll",
    );
  });

  it("describes local, legacy, and account imports with skipped and sync errors", () => {
    expect(
      importSummary({ ok: true, added: 1, skipped: 0, target: "local", finishedAt: 1 }),
    ).toBe("added 1 bookmark to this device");
    expect(
      importSummary({ ok: true, added: 3, skipped: 2, target: "legacy", finishedAt: 1 }),
    ).toBe("added 3 bookmarks to the sync-code pond · 2 already there");
    expect(
      importSummary({
        ok: true,
        added: 4,
        skipped: 1,
        target: "account",
        syncError: "offline",
        finishedAt: 1,
      }),
    ).toBe("added 4 bookmarks to the account pond · 1 already there · sync failed: offline");
    expect(importSummary({ ok: true, finishedAt: 1 })).toBe(
      "added 0 bookmarks to the account pond",
    );
  });
});

describe("syncStatusText", () => {
  const now = 1_700_000_000_000;

  it("prioritizes live syncing and error states", () => {
    expect(syncStatusText(accountStatus(), { state: "syncing" }, 0, now)).toBe("syncing…");
    expect(
      syncStatusText(accountStatus(), { state: "error", error: "Your pond is full." }, 0, now),
    ).toBe("Your pond is full.");
    expect(syncStatusText(accountStatus(), { state: "error" }, 0, now)).toBe("sync failed");
  });

  it("handles loading and device-only ponds", () => {
    expect(syncStatusText(null, idle(), 0, now)).toBe("checking sync…");
    expect(
      syncStatusText(accountStatus({ target: "local", account: null }), idle(), 0, now),
    ).toBe("saved on this device");
  });

  it("reports revoked and locked states from status or sync outcome", () => {
    const revokedStatus = accountStatus({
      account: { label: "browser", boardId: "b", status: "revoked", locked: false },
    });
    const lockedStatus = accountStatus({
      account: { label: "browser", boardId: "b", status: "ok", locked: true },
    });
    expect(syncStatusText(revokedStatus, idle(), 0, now)).toBe(
      "revoked — reconnect in settings",
    );
    expect(syncStatusText(accountStatus(), idle({ outcome: "revoked" }), 0, now)).toBe(
      "revoked — reconnect in settings",
    );
    expect(syncStatusText(lockedStatus, idle(), 0, now)).toBe("locked — unlock in settings");
    expect(syncStatusText(accountStatus(), idle({ outcome: "locked" }), 0, now)).toBe(
      "locked — unlock in settings",
    );
  });

  it("shows pending counts, relative last sync, and synced fallback", () => {
    expect(syncStatusText(accountStatus(), idle(), 1, now)).toBe("1 drop waiting to sync");
    expect(syncStatusText(accountStatus(), idle(), 3, now)).toBe("3 drops waiting to sync");
    expect(
      syncStatusText(accountStatus(), idle({ outcome: "synced", lastSyncedAt: now - 180_000 }), 0, now),
    ).toBe("synced 3m ago");
    expect(syncStatusText(accountStatus(), idle({ outcome: "synced" }), 0, now)).toBe("synced");
    expect(
      syncStatusText(accountStatus({ target: "legacy", account: null }), idle(), 0, now),
    ).toBe("synced");
  });
});
