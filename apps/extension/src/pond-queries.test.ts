import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  enrichPin,
  hashedEmbedding,
  makePin,
  type LocalPin,
} from "@pinboard/core";
import { AVAILABLE_UPDATE_KEY, BRIDGE_TICK_KEY } from "@/src/messages";
import {
  deletePinById,
  getPopupInit,
  getRelatedForPin,
  invalidateSearchCache,
  restorePinById,
  searchTargetPond,
  toPinSummary,
  updatePinDetails,
} from "@/src/pond-queries";
import { IMPORT_PROGRESS_KEY, IMPORT_RUNNING_KEY, LAST_IMPORT_KEY, SYNC_STATE_KEY } from "@/src/messages";
import { getSettings, updateSettings } from "@/src/settings";
import { db, resolveTarget } from "@/src/store";

let kv: Map<string, unknown>;
let tabs: Map<number, { id: number; url: string; title?: string }>;
let scriptResult: unknown;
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

const seedPin = async (input: {
  url: string;
  title: string;
  description?: string;
  tags?: string[];
  createdAt?: number;
  embedding?: number[];
  status?: LocalPin["status"];
}): Promise<{ pin: LocalPin; target: ReturnType<typeof resolveTarget> }> => {
  const target = resolveTarget(await getSettings());
  const base = await makePin(
    { url: input.url, title: input.title, description: input.description ?? "" },
    target.idScope,
  );
  let pin = enrichPin({ ...base, tags: input.tags ?? [] });
  pin = {
    ...pin,
    ...(input.createdAt !== undefined ? { createdAt: input.createdAt } : {}),
    ...(input.embedding !== undefined ? { embedding: input.embedding } : {}),
    ...(input.status !== undefined ? { status: input.status } : {}),
  };
  if (input.status === "ready" && input.embedding === undefined) {
    const { embedding: _embedding, embeddingModel: _model, ...withoutEmbedding } = pin;
    pin = withoutEmbedding as LocalPin;
  }
  await target.store.put(pin);
  invalidateSearchCache();
  return { pin, target };
};

beforeEach(async () => {
  kv = new Map();
  tabs = new Map();
  scriptResult = "";
  executeScript = vi.fn(async () => [{ result: scriptResult }]);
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
    runtime: { getManifest: vi.fn(() => ({ version: "0.2.0" })) },
  });
  await db.pins.clear();
  await db.meta.clear();
  invalidateSearchCache();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("toPinSummary", () => {
  it("strips embedding fields and copies tags", async () => {
    const { pin } = await seedPin({
      url: "https://example.com/summary",
      title: "Summary",
      description: "A short description",
      tags: ["design"],
    });
    const summary = toPinSummary({
      ...pin,
      image: "https://example.com/i.png",
      favicon: "https://example.com/favicon.ico",
      note: "n",
      selection: "s",
      unread: true,
    });
    expect(summary).toMatchObject({
      id: pin.id,
      url: pin.url,
      urlCanonical: pin.urlCanonical,
      domain: pin.domain,
      title: "Summary",
      description: "A short description",
      image: "https://example.com/i.png",
      favicon: "https://example.com/favicon.ico",
      note: "n",
      selection: "s",
      unread: true,
      tags: ["design"],
      createdAt: pin.createdAt,
      updatedAt: pin.updatedAt,
    });
    expect("embedding" in summary).toBe(false);
    expect("embeddingModel" in summary).toBe(false);
    expect(summary).not.toHaveProperty("embedding");
    expect(summary).not.toHaveProperty("embeddingModel");
    summary.tags.push("mutated");
    expect(pin.tags).not.toContain("mutated");
  });
});

describe("searchTargetPond", () => {
  it("returns recent drops for empty queries and ranked matches for keywords", async () => {
    const old = await seedPin({
      url: "https://example.com/old",
      title: "Minimal Portfolio",
      description: "Typography and layout inspiration",
      tags: ["minimal", "portfolio"],
      createdAt: 100,
    });
    const mid = await seedPin({
      url: "https://example.com/mid",
      title: "Dark Mode Dashboard",
      description: "Data viz colors",
      tags: ["dark mode", "data viz"],
      createdAt: 200,
    });
    const recent = await seedPin({
      url: "https://example.com/recent",
      title: "Solana Dev Tools",
      description: "Crypto coding",
      tags: ["crypto", "dev tools"],
      createdAt: 300,
    });

    const empty = await searchTargetPond("   ", 2);
    expect(empty.total).toBe(3);
    expect(empty.pins.map((pin) => pin.id)).toEqual([recent.pin.id, mid.pin.id]);
    expect(empty.pins[0]).not.toHaveProperty("embedding");

    const portfolio = await searchTargetPond("portfolio");
    expect(portfolio.total).toBeGreaterThanOrEqual(1);
    expect(portfolio.pins[0]?.id).toBe(old.pin.id);

    const dashboard = await searchTargetPond("dashboard", 1);
    expect(dashboard.pins).toHaveLength(1);
    expect(dashboard.pins[0]?.id).toBe(mid.pin.id);

    const dark = await searchTargetPond("dark mode", 1);
    expect(dark.pins[0]?.id).toBe(mid.pin.id);
  });

  it("matches through semantic embeddings even when keywords differ", async () => {
    const semantic = await seedPin({
      url: "https://example.com/semantic",
      title: "Garden notes",
      description: "Flowers and soil",
      tags: ["garden"],
      createdAt: 50,
      embedding: hashedEmbedding("zebrafish quantum"),
    });
    await seedPin({
      url: "https://example.com/other",
      title: "Unrelated",
      description: "Something else",
      tags: ["misc"],
      createdAt: 60,
    });

    const result = await searchTargetPond("zebrafish quantum");
    expect(result.total).toBeGreaterThanOrEqual(1);
    expect(result.pins[0]?.id).toBe(semantic.pin.id);
  });

  it("excludes deleted pins from results", async () => {
    const { pin, target } = await seedPin({
      url: "https://example.com/deleted",
      title: "Gone",
      createdAt: 10,
    });
    await target.store.remove(pin.id);
    invalidateSearchCache();

    const result = await searchTargetPond("");
    expect(result).toEqual({ pins: [], total: 0 });
  });
});

describe("getRelatedForPin", () => {
  it("uses embeddings first and falls back to shared tags", async () => {
    const source = await seedPin({
      url: "https://example.com/source",
      title: "Typography inspiration",
      description: "Minimal font layout",
      tags: ["typography", "minimal"],
      createdAt: 10,
    });
    const embedded = await seedPin({
      url: "https://example.com/embedded",
      title: "Typography reference",
      description: "Font pairing and layout",
      tags: ["typography"],
      createdAt: 20,
    });
    const sharedTag = await seedPin({
      url: "https://example.com/shared-tag",
      title: "Unrelated note",
      description: "Nothing similar here",
      tags: ["typography", "minimal"],
      createdAt: 30,
      embedding: undefined,
      status: "ready",
    });

    const related = await getRelatedForPin(source.pin.id, 2);
    expect(related.map((pin) => pin.id)).toEqual([embedded.pin.id, sharedTag.pin.id]);
    expect(related[0]).not.toHaveProperty("embedding");

    expect(await getRelatedForPin(source.pin.id, 0)).toEqual([]);
    expect(await getRelatedForPin("missing", 3)).toEqual([]);
  });
});

describe("updatePinDetails", () => {
  it("updates note/tags, re-embeds, marks dirty, and invalidates the search cache", async () => {
    const { pin, target } = await seedPin({
      url: "https://example.com/update",
      title: "Editable drop",
      tags: ["minimal"],
    });
    const beforeEmbedding = pin.embedding;
    const beforeUpdatedAt = pin.updatedAt;

    const result = await updatePinDetails({
      id: pin.id,
      note: "  new note  ",
      tags: ["Design", "design", "Research"],
      unread: true,
    });

    expect(result.ok).toBe(true);
    expect(result.pin?.note).toBe("new note");
    expect(result.pin?.tags).toEqual(["design", "research"]);
    expect(result.pin?.unread).toBe(true);
    expect(result.pin?.updatedAt).toBeGreaterThan(beforeUpdatedAt);
    const stored = await target.store.get(pin.id);
    expect(stored?.dirty).toBe(1);
    expect(stored?.note).toBe("new note");
    expect(stored?.tags).toEqual(["design", "research"]);
    expect(stored?.unread).toBe(true);
    expect(stored?.embedding?.length).toBeGreaterThan(0);
    expect(stored?.embedding).not.toEqual(beforeEmbedding);
    expect(kv.get(BRIDGE_TICK_KEY)).toEqual(expect.any(Number));

    const found = await searchTargetPond("research");
    expect(found.pins.map((item) => item.id)).toContain(pin.id);

    const noteOnly = await updatePinDetails({ id: pin.id, note: "only note" });
    expect(noteOnly.ok).toBe(true);
    expect(noteOnly.pin?.note).toBe("only note");
    expect(noteOnly.pin?.tags).toEqual(["design", "research"]);
    expect(noteOnly.pin?.unread).toBe(true);

    const read = await updatePinDetails({ id: pin.id, unread: false });
    expect(read.ok).toBe(true);
    expect(read.pin?.unread).toBe(false);

    const missing = await updatePinDetails({ id: "nope", note: "x" });
    expect(missing.ok).toBe(false);
    expect(missing.error).toBeTruthy();
  });

  it("updates the title and falls back to the existing title when blank", async () => {
    const { pin, target } = await seedPin({
      url: "https://example.com/rename",
      title: "Original title",
    });

    const renamed = await updatePinDetails({ id: pin.id, title: "  Renamed drop  " });
    expect(renamed.ok).toBe(true);
    expect(renamed.pin?.title).toBe("Renamed drop");
    expect((await target.store.get(pin.id))?.title).toBe("Renamed drop");

    const blank = await updatePinDetails({ id: pin.id, title: "   " });
    expect(blank.ok).toBe(true);
    expect(blank.pin?.title).toBe("Renamed drop");
  });
});

describe("deletePinById and restorePinById", () => {
  it("soft-deletes, hides from search, then restores as dirty", async () => {
    const { pin, target } = await seedPin({
      url: "https://example.com/delete-restore",
      title: "Temporary",
      createdAt: 10,
    });

    const deleted = await deletePinById(pin.id);
    expect(deleted.ok).toBe(true);
    const tombstone = await target.store.get(pin.id);
    expect(tombstone?.deleted).toBe(true);
    expect(tombstone?.dirty).toBe(1);
    expect(tombstone?.updatedAt).toBeGreaterThan(pin.updatedAt);
    expect((await searchTargetPond("")).total).toBe(0);
    expect(kv.get(BRIDGE_TICK_KEY)).toEqual(expect.any(Number));

    const restored = await restorePinById(pin.id);
    expect(restored.ok).toBe(true);
    expect(restored.pin?.id).toBe(pin.id);
    const live = await target.store.get(pin.id);
    expect(live?.deleted).toBe(false);
    expect(live?.dirty).toBe(1);
    expect(live?.updatedAt).toBeGreaterThan(tombstone!.updatedAt);
    const found = await searchTargetPond("");
    expect(found.total).toBe(1);
    expect(found.pins[0]?.id).toBe(pin.id);

    expect((await deletePinById("missing")).ok).toBe(false);
    expect((await restorePinById("missing")).ok).toBe(false);
  });
});

describe("getPopupInit", () => {
  it("batches status, existing pin, selection, counts, import and sync state", async () => {
    const { pin } = await seedPin({
      url: "https://example.com/saved",
      title: "Saved Title",
      tags: ["design"],
    });
    const lastImport = {
      ok: true,
      found: 5,
      added: 4,
      skipped: 1,
      target: "local" as const,
      finishedAt: 123456,
    };
    kv.set(LAST_IMPORT_KEY, lastImport);
    kv.set(IMPORT_RUNNING_KEY, Date.now());
    kv.set(IMPORT_PROGRESS_KEY, { found: 3, limit: 10, updatedAt: Date.now() });
    kv.set(SYNC_STATE_KEY, { state: "idle", lastSyncedAt: 100, outcome: "local" });
    tabs.set(5, { id: 5, url: "https://example.com/saved", title: "Tab title" });
    scriptResult = {
      selection: "highlighted selection",
      description: "",
      keywords: [],
      headings: "",
      pageType: "",
      bodyText: "",
      favicon: "",
    };

    const init = await getPopupInit({
      tabId: 5,
      url: "https://example.com/saved?utm_source=feed",
      title: "Saved Title",
    });

    expect(init.status).toMatchObject({
      target: "local",
      localCount: 1,
      account: null,
    });
    expect(init.existingPin?.id).toBe(pin.id);
    expect(init.existingPin).not.toHaveProperty("embedding");
    expect(init.relatedPins).toEqual([]);
    expect(init.suggestedTags).toEqual([]);
    expect(init.selection).toBe("highlighted selection");
    expect(init.totalDrops).toBe(1);
    expect(init.pendingSyncCount).toBe(1);
    expect(init.syncState).toEqual({ state: "idle", lastSyncedAt: 100, outcome: "local" });
    expect(init.lastImport).toEqual(lastImport);
    expect(init.importRunning).toBe(true);
    expect(init.importProgress).toMatchObject({ found: 3, limit: 10 });
  });

  it("reports a newer available update and hides it once installed", async () => {
    kv.set(AVAILABLE_UPDATE_KEY, {
      version: "0.3.0",
      downloadUrl: "https://pond.example.com/downloads/pond-chrome.zip",
      updaterCommand: "curl -fsSL https://pond.example.com/api/extension/update.sh | sh",
      checkedAt: 123,
    });

    const newer = await getPopupInit({});
    expect(newer.extensionVersion).toBe("0.2.0");
    expect(newer.updateAvailable).toMatchObject({ version: "0.3.0" });

    kv.set(AVAILABLE_UPDATE_KEY, {
      version: "0.2.0",
      downloadUrl: "https://pond.example.com/downloads/pond-chrome.zip",
      updaterCommand: "curl -fsSL https://pond.example.com/api/extension/update.sh | sh",
      checkedAt: 124,
    });
    const current = await getPopupInit({});
    expect(current.updateAvailable).toBeNull();
  });

  it("ignores a stale importRunning flag left behind by a crashed worker", async () => {
    kv.set(IMPORT_RUNNING_KEY, Date.now() - 10 * 60 * 1000);
    kv.set(IMPORT_PROGRESS_KEY, { found: 7, limit: 100, updatedAt: Date.now() - 10 * 60 * 1000 });
    tabs.set(8, { id: 8, url: "https://x.com/i/bookmarks", title: "Bookmarks / X" });

    const init = await getPopupInit({ tabId: 8 });
    expect(init.importRunning).toBe(false);
    expect(init.importProgress).toBeNull();
  });

  it("suggests tags from the tab url/title for an unsaved page", async () => {
    await seedPin({ url: "https://example.com/existing", title: "Existing" });
    tabs.set(6, {
      id: 6,
      url: "https://portfolio.example/dark-typography",
      title: "Dark Typography Portfolio",
    });
    scriptResult = {
      selection: "selected text",
      description: "",
      keywords: [],
      headings: "",
      pageType: "",
      bodyText: "",
      favicon: "",
    };

    const init = await getPopupInit({ tabId: 6 });

    expect(init.existingPin).toBeNull();
    expect(init.relatedPins).toEqual([]);
    expect(init.suggestedTags).toContain("portfolio");
    expect(init.selection).toBe("selected text");
    expect(init.totalDrops).toBe(1);
    expect(init.syncState).toEqual({ state: "idle" });
    expect(init.lastImport).toBeNull();
    expect(init.importRunning).toBe(false);
    expect(init.importProgress).toBeNull();
  });

  it("prepends auto-tag rule tags to suggested tags and dedupes them", async () => {
    await updateSettings({
      autoTagRules: 'portfolio.example portfolio "web design" custom',
    });
    tabs.set(9, {
      id: 9,
      url: "https://portfolio.example/dark-typography",
      title: "Dark Typography Portfolio",
    });

    const init = await getPopupInit({ tabId: 9 });

    expect(init.suggestedTags.slice(0, 3)).toEqual([
      "portfolio",
      "web design",
      "custom",
    ]);
    expect(init.suggestedTags.filter((tag) => tag === "portfolio")).toHaveLength(1);
    expect(init.suggestedTags).toContain("typography");
  });

  it("suggests multi-signal tags from extracted page context and pond vocabulary", async () => {
    tabs.set(10, {
      id: 10,
      url: "https://winkfold.dev/",
      title: "Winkfold — React SVG animation library",
    });
    scriptResult = {
      selection: "",
      description:
        "A lightweight TypeScript component library for animated SVG graphics in React.",
      keywords: ["react", "svg", "typescript", "animation"],
      headings: "React components for SVG animation",
      pageType: "softwareApplication",
      bodyText:
        "Build motion graphics and interactive vector illustrations for React applications.",
      favicon: "https://winkfold.dev/icon.png",
    };

    const init = await getPopupInit({ tabId: 10 });

    expect(init.existingPin).toBeNull();
    expect(init.suggestedTags).toEqual(
      expect.arrayContaining(["react", "svg", "typescript", "animation"]),
    );
    expect(init.suggestedTags.length).toBeLessThanOrEqual(6);

    await seedPin({
      url: "https://studio.example/other",
      title: "Studio ceramic notes",
      tags: ["ceramics"],
    });
    tabs.set(11, {
      id: 11,
      url: "https://studio.example/work/lamp",
      title: "Field notes",
    });
    scriptResult = {
      selection: "",
      description: "",
      keywords: [],
      headings: "",
      pageType: "",
      bodyText: "",
      favicon: "",
    };

    const sparse = await getPopupInit({ tabId: 11 });
    expect(sparse.suggestedTags).toContain("ceramics");
  });
});
