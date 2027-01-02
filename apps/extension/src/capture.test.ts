import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canonicalizeUrl } from "@pinboard/core";
import { captureActiveTab, captureLink, cleanTags, importCaptures } from "@/src/capture";
import { BRIDGE_TICK_KEY, SYNC_STATE_KEY } from "@/src/messages";
import { invalidateSearchCache } from "@/src/pond-queries";
import { getSettings, updateSettings } from "@/src/settings";
import { db, resolveTarget } from "@/src/store";

type Tab = { id: number; url: string; title?: string; favIconUrl?: string };

let kv: Map<string, unknown>;
let tabs: Map<number, Tab>;
let nextPage: Record<string, unknown> | null;
let executeScript: ReturnType<typeof vi.fn>;

const createStorage = () => {
  const clone = <T>(value: T): T => (value === undefined ? value : structuredClone(value));
  return {
    get: async (keys?: string | string[] | Record<string, unknown> | null) => {
      const out: Record<string, unknown> = {};
      if (keys === undefined || keys === null) {
        for (const [key, value] of kv) out[key] = clone(value);
        return out;
      }
      if (typeof keys === "string") {
        if (kv.has(keys)) out[keys] = clone(kv.get(keys));
        return out;
      }
      if (Array.isArray(keys)) {
        for (const key of keys) if (kv.has(key)) out[key] = clone(kv.get(key));
        return out;
      }
      for (const [key, fallback] of Object.entries(keys)) {
        out[key] = kv.has(key) ? clone(kv.get(key)) : fallback;
      }
      return out;
    },
    set: async (values: Record<string, unknown>) => {
      for (const [key, value] of Object.entries(values)) kv.set(key, clone(value));
    },
    remove: async (keys: string | string[]) => {
      for (const key of Array.isArray(keys) ? keys : [keys]) kv.delete(key);
    },
  };
};

const page = (url: string, overrides: Record<string, unknown> = {}) => ({
  url,
  title: "Page title",
  description: "A page about dark mode and typography",
  image: "https://example.com/image.png",
  favicon: "https://example.com/favicon.ico",
  selection: "a highlight",
  ...overrides,
});

const addTab = (id: number, url: string, title = "Tab title") => {
  tabs.set(id, { id, url, title, favIconUrl: "https://example.com/favicon.ico" });
};

beforeEach(async () => {
  kv = new Map();
  tabs = new Map();
  nextPage = null;
  executeScript = vi.fn(async (details: { func?: (...args: unknown[]) => unknown; args?: unknown[] }) => {
    if (nextPage) return [{ result: nextPage }];
    return [{ result: details.func?.(...(details.args ?? [])) }];
  });
  vi.stubGlobal("browser", {
    storage: {
      local: createStorage(),
      onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
    },
    tabs: {
      get: vi.fn(async (id: number) => {
        const tab = tabs.get(id);
        if (!tab) throw new Error("no such tab");
        return tab;
      }),
      query: vi.fn(async () => [...tabs.values()]),
    },
    scripting: { executeScript },
    runtime: { sendMessage: vi.fn(async () => undefined) },
  });
  await db.pins.clear();
  await db.meta.clear();
  invalidateSearchCache();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("cleanTags", () => {
  it("trims, lowercases, dedupes, drops empties, and bounds size", () => {
    expect(cleanTags(["  Design ", "design", "", "   ", "Research"])).toEqual([
      "design",
      "research",
    ]);
    expect(cleanTags(undefined)).toEqual([]);
    const long = "x".repeat(60);
    expect(cleanTags([long])[0]).toHaveLength(40);
    const many = Array.from({ length: 30 }, (_, index) => `tag-${index}`);
    expect(cleanTags(many)).toHaveLength(20);
  });
});

describe("captureActiveTab", () => {
  it("writes locally and returns immediately with an optimistic result", async () => {
    addTab(7, "https://example.com/article?utm_source=feed");
    nextPage = page("https://example.com/article?utm_source=feed");
    await getSettings();

    const result = await captureActiveTab("my note", 7);

    expect(result.ok).toBe(true);
    expect(result.target).toBe("local");
    expect(result.outcome).toBe("local");
    expect(result.syncing).toBe(false);
    expect(result.updated).toBe(false);
    expect(result.relatedPins).toEqual([]);
    expect(result.pin?.urlCanonical).toBe("https://example.com/article");
    expect(result.pin?.title).toBe("Page title");
    expect(result.pin?.note).toBe("my note");
    expect(result.pin?.selection).toBe("a highlight");
    expect(result.pin?.tags).toContain("dark mode");
    expect(result.pin?.embedding?.length).toBeGreaterThan(0);
    expect(kv.get(BRIDGE_TICK_KEY)).toEqual(expect.any(Number));
    expect(kv.get(SYNC_STATE_KEY)).toBeUndefined();

    const settings = await getSettings();
    const store = resolveTarget(settings).store;
    const saved = await store.findByUrl(canonicalizeUrl("https://example.com/article"));
    expect(saved?.id).toBe(result.pin?.id);
  });

  it("awaits sync only when waitForSync is requested", async () => {
    addTab(8, "https://example.com/sync-me");
    nextPage = page("https://example.com/sync-me");

    const result = await captureActiveTab(undefined, 8, { waitForSync: true });

    expect(result.ok).toBe(true);
    expect(result.outcome).toBe("local");
    expect(kv.get(SYNC_STATE_KEY)).toMatchObject({ state: "idle", outcome: "local" });
  });

  it("returns immediate locked/revoked outcomes for a connected account without a key", async () => {
    addTab(9, "https://example.com/locked");
    nextPage = page("https://example.com/locked");
    await updateSettings({
      account: {
        boardId: "capture-locked",
        deviceToken: "token",
        deviceId: "device",
        label: "locked",
        pondId: "account:capture-locked",
        connectedAt: 1,
        status: "ok",
      },
    });
    const locked = await captureActiveTab(undefined, 9);
    expect(locked.ok).toBe(true);
    expect(locked.outcome).toBe("locked");
    expect(locked.syncing).toBe(false);

    await updateSettings({
      account: {
        boardId: "capture-revoked",
        deviceToken: "token",
        deviceId: "device",
        label: "revoked",
        pondId: "account:capture-revoked",
        connectedAt: 1,
        status: "revoked",
      },
    });
    addTab(10, "https://example.com/revoked");
    nextPage = page("https://example.com/revoked");
    const revoked = await captureActiveTab(undefined, 10);
    expect(revoked.ok).toBe(true);
    expect(revoked.outcome).toBe("revoked");
    expect(revoked.syncing).toBe(false);
  });

  it("applies user tags and preserves existing tags/note on duplicate saves", async () => {
    const url = "https://example.com/dupe";
    addTab(11, url);
    nextPage = page(url);

    const first = await captureActiveTab("first note", 11, {
      tags: ["  Design ", "Inspiration"],
    });
    expect(first.ok).toBe(true);
    expect(first.updated).toBe(false);
    expect(first.pin?.tags).toEqual(["design", "inspiration"]);

    nextPage = page(url, { selection: "" });
    const second = await captureActiveTab(undefined, 11);
    expect(second.ok).toBe(true);
    expect(second.updated).toBe(true);
    expect(second.pin?.id).toBe(first.pin?.id);
    expect(second.pin?.note).toBe("first note");
    expect(second.pin?.tags).toEqual(["design", "inspiration"]);
    expect(second.pin?.selection).toBe("a highlight");
    expect(second.pin!.updatedAt).toBeGreaterThan(first.pin!.updatedAt);
    expect(second.pin?.createdAt).toBe(first.pin?.createdAt);

    nextPage = page(url, { selection: "updated selection" });
    const third = await captureActiveTab("second note", 11, {
      tags: ["Research", "research", "Typography"],
    });
    expect(third.ok).toBe(true);
    expect(third.updated).toBe(true);
    expect(third.pin?.note).toBe("second note");
    expect(third.pin?.tags).toEqual(["research", "typography"]);
    expect(third.pin?.selection).toBe("updated selection");

    nextPage = page(url);
    const cleared = await captureActiveTab(undefined, 11, { tags: [] });
    expect(cleared.ok).toBe(true);
    expect(cleared.pin?.tags).toEqual([]);
  });

  it("saves readerText, unread, rule tags, and preserves the raw url fragment", async () => {
    const url = "https://example.com/reader#install-steps";
    addTab(14, url);
    nextPage = page(url, { readerText: "A clean reader body from the page." });
    await updateSettings({
      autoTagRules: 'example.com reading "dark mode"',
    });

    const created = await captureActiveTab(undefined, 14, { unread: true });
    expect(created.ok).toBe(true);
    expect(created.updated).toBe(false);
    expect(created.pin?.url).toBe(url);
    expect(created.pin?.urlCanonical).toBe("https://example.com/reader");
    expect(created.pin?.readerText).toBe("A clean reader body from the page.");
    expect(created.pin?.unread).toBe(true);
    expect(created.pin?.tags.slice(0, 2)).toEqual(["reading", "dark mode"]);
    expect(created.pin?.tags.filter((tag) => tag === "dark mode")).toHaveLength(1);
    expect(created.pin?.tags).toContain("typography");

    nextPage = page(url, {
      readerText: "A clean reader body from the page.",
      selection: "",
    });
    const updated = await captureActiveTab(undefined, 14, { unread: false });
    expect(updated.ok).toBe(true);
    expect(updated.updated).toBe(true);
    expect(updated.pin?.id).toBe(created.pin?.id);
    expect(updated.pin?.unread).toBe(false);
    expect(updated.pin?.tags.slice(0, 2)).toEqual(["reading", "dark mode"]);
  });

  it("merges rule tags with explicit user tags and dedupes them", async () => {
    const url = "https://example.org/guide";
    addTab(15, url);
    nextPage = page(url);
    await updateSettings({ autoTagRules: "example.org guide auto" });

    const result = await captureActiveTab(undefined, 15, {
      tags: ["  Design ", "Auto", "guide"],
    });
    expect(result.ok).toBe(true);
    expect(result.pin?.tags).toEqual(["guide", "auto", "design"]);
  });

  it("applies multi-signal auto-tags on silent capture", async () => {
    const url = "https://winkfold.dev/";
    addTab(16, url);
    nextPage = page(url, {
      title: "Winkfold — React SVG animation library",
      description:
        "A lightweight TypeScript component library for animated SVG graphics in React.",
      favicon: "https://winkfold.dev/icon.png",
      keywords: ["react", "svg", "typescript", "animation"],
      headings: "React components · SVG animation",
      pageType: "softwareApplication",
      readerText:
        "Build motion graphics and interactive vector illustrations for React applications.",
      selection: "",
    });

    const result = await captureActiveTab(undefined, 16);

    expect(result.ok).toBe(true);
    expect(result.updated).toBe(false);
    expect(result.pin?.favicon).toBe("https://winkfold.dev/icon.png");
    expect(result.pin?.tags).toEqual(
      expect.arrayContaining(["react", "svg", "typescript", "animation"]),
    );
    expect(result.pin?.tags.length).toBeLessThanOrEqual(6);
  });

  it("returns related pins for saved pages", async () => {
    const urlA = "https://example.com/dark-design";
    const urlB = "https://example.com/dark-portfolio";
    addTab(12, urlA);
    nextPage = page(urlA, {
      title: "Dark portfolio design",
      description: "Typography layout and dark mode inspiration",
      selection: "",
    });
    const first = await captureActiveTab(undefined, 12);
    expect(first.ok).toBe(true);

    addTab(13, urlB);
    nextPage = page(urlB, {
      title: "Dark typography studio",
      description: "Portfolio layout dark inspiration",
      selection: "",
    });
    const second = await captureActiveTab(undefined, 13);
    expect(second.ok).toBe(true);
    expect(second.relatedPins.map((pin) => pin.id)).toContain(first.pin?.id);
  });
});

describe("captureLink", () => {
  it("rejects non-http urls", async () => {
    for (const url of ["javascript:alert(1)", "ftp://example.com/file", "not a url"]) {
      const result = await captureLink({ url });
      expect(result.ok).toBe(false);
      expect(result.error).toBeTruthy();
      expect(result.updated).toBe(false);
      expect(result.relatedPins).toEqual([]);
    }
  });

  it("creates and then updates a linked page", async () => {
    const url = "https://example.org/post";
    const created = await captureLink({
      url,
      title: "A linked post",
      note: "read later",
      tags: ["Design"],
      selection: "quoted line",
      unread: true,
    });
    expect(created.ok).toBe(true);
    expect(created.updated).toBe(false);
    expect(created.target).toBe("local");
    expect(created.outcome).toBe("local");
    expect(created.pin?.urlCanonical).toBe(canonicalizeUrl(url));
    expect(created.pin?.title).toBe("A linked post");
    expect(created.pin?.note).toBe("read later");
    expect(created.pin?.selection).toBe("quoted line");
    expect(created.pin?.unread).toBe(true);
    expect(created.pin?.tags).toEqual(["design"]);
    expect(kv.get(BRIDGE_TICK_KEY)).toEqual(expect.any(Number));

    const again = await captureLink({ url, tags: ["Research"], unread: false });
    expect(again.ok).toBe(true);
    expect(again.updated).toBe(true);
    expect(again.pin?.id).toBe(created.pin?.id);
    expect(again.pin?.title).toBe("A linked post");
    expect(again.pin?.note).toBe("read later");
    expect(again.pin?.unread).toBe(false);
    expect(again.pin?.tags).toEqual(["research"]);
  });
});

describe("importCaptures", () => {
  it("bulk-dedupes against the pond and within the batch", async () => {
    const first = await importCaptures([
      { url: "https://a.example/1", title: "A" },
      { url: "https://a.example/1?utm_source=feed", title: "A duplicate" },
      { url: "https://b.example/2", title: "B" },
      { url: "javascript:void(0)", title: "bad" },
    ]);
    expect(first.added).toBe(2);
    expect(first.skipped).toBe(2);
    expect(first.target).toBe("local");
    expect(first.outcome).toBe("local");

    const settings = await getSettings();
    const store = resolveTarget(settings).store;
    expect((await store.all()).filter((pin) => !pin.deleted)).toHaveLength(2);
    expect((await store.findByUrl(canonicalizeUrl("https://a.example/1")))?.title).toBe("A");

    const second = await importCaptures([
      { url: "https://a.example/1", title: "A again" },
      { url: "https://b.example/2", title: "B again" },
      { url: "https://c.example/3", title: "C" },
    ]);
    expect(second.added).toBe(1);
    expect(second.skipped).toBe(2);
    expect((await store.all()).filter((pin) => !pin.deleted)).toHaveLength(3);
  });
});
