import { afterEach, describe, expect, it, vi } from "vitest";
import type { LocalPin, PondPinStore } from "@pinboard/core";
import { connectExtensionBridge, importDrops } from "./extension-bridge";

const localPin = (overrides: Partial<LocalPin> = {}): LocalPin => ({
  id: "pin-existing",
  pondId: "pond-1",
  url: "https://example.com/existing",
  urlCanonical: "https://example.com/existing",
  domain: "example.com",
  title: "Existing",
  description: "",
  summary: "Existing",
  tags: [],
  status: "ready",
  createdAt: 1,
  updatedAt: 1,
  dirty: 0,
  ...overrides,
});

type FakeStore = {
  store: PondPinStore;
  rows: LocalPin[];
  queries: () => number;
  bulkPuts: () => number;
  putCalls: () => number;
};

const createStore = (seed: LocalPin[] = [], pondId = "pond-1"): FakeStore => {
  const rows = seed.map((item) => ({ ...item, pondId }));
  let queryCount = 0;
  let bulkPutCount = 0;
  let putCount = 0;

  const db = {
    pins: {
      where: (index: string) => {
        if (index !== "pondId") throw new Error(`Unexpected index ${index}`);
        return {
          equals: (value: string) => ({
            toArray: async () => {
              queryCount += 1;
              return rows.filter((row) => row.pondId === value).map((row) => ({ ...row }));
            },
          }),
        };
      },
    },
  };

  const store = {
    db,
    pondId,
    metaScoped: true,
    all: async () => rows.filter((row) => row.pondId === pondId).map((row) => ({ ...row })),
    get: async (id: string) => rows.find((row) => row.id === id && row.pondId === pondId),
    findByUrl: async (urlCanonical: string) =>
      rows.find(
        (row) => row.pondId === pondId && row.urlCanonical === urlCanonical && !row.deleted,
      ),
    put: async (item: LocalPin) => {
      putCount += 1;
      const stamped = { ...item, pondId };
      const index = rows.findIndex((row) => row.id === stamped.id);
      if (index >= 0) rows[index] = stamped;
      else rows.push(stamped);
    },
    bulkPut: async (items: LocalPin[]) => {
      bulkPutCount += 1;
      for (const item of items) {
        const stamped = { ...item, pondId };
        const index = rows.findIndex((row) => row.id === stamped.id);
        if (index >= 0) rows[index] = stamped;
        else rows.push(stamped);
      }
    },
    remove: async () => undefined,
    dirty: async () => rows.filter((row) => row.pondId === pondId && row.dirty === 1),
    markClean: async () => undefined,
    metaGet: async () => undefined,
    metaSet: async () => undefined,
  };

  return {
    store: store as unknown as PondPinStore,
    rows,
    queries: () => queryCount,
    bulkPuts: () => bulkPutCount,
    putCalls: () => putCount,
  };
};

const installWindow = () => {
  let listener: ((event: MessageEvent) => void) | undefined;
  const posted: unknown[] = [];
  const fakeWindow = {
    location: { origin: "https://app.test" },
    postMessage: vi.fn((message: unknown, _targetOrigin: string) => {
      posted.push(message);
    }),
    addEventListener: vi.fn((type: string, handler: (event: MessageEvent) => void) => {
      if (type === "message") listener = handler;
    }),
    removeEventListener: vi.fn((type: string, handler: (event: MessageEvent) => void) => {
      if (type === "message" && listener === handler) listener = undefined;
    }),
  };
  vi.stubGlobal("window", fakeWindow);
  const emit = (data: unknown) => {
    listener?.({
      source: fakeWindow,
      origin: "https://app.test",
      data,
    } as unknown as MessageEvent);
  };
  return { posted, emit };
};

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("importDrops", () => {
  it("deduplicates against existing and deleted pins in one query and one bulk write", async () => {
    const fake = createStore([
      localPin({ id: "existing", urlCanonical: "https://example.com/existing" }),
      localPin({
        id: "deleted",
        url: "https://example.com/deleted",
        urlCanonical: "https://example.com/deleted",
        deleted: true,
      }),
    ]);

    const count = await importDrops(fake.store, "pond-1", [
      {
        url: "https://example.com/existing?utm_source=news",
        title: "Existing again",
        updatedAt: 10,
      },
      { url: "https://example.com/deleted", title: "Deleted again", updatedAt: 20 },
      { url: "https://www.example.com/new?utm_source=feed#frag", title: "New", updatedAt: 30 },
      { url: "https://example.com/new/", title: "New duplicate", updatedAt: 40 },
    ]);

    expect(count).toBe(1);
    expect(fake.queries()).toBe(1);
    expect(fake.bulkPuts()).toBe(1);
    expect(fake.putCalls()).toBe(0);
    expect(fake.rows.map((row) => row.id)).toEqual([
      "existing",
      "deleted",
      expect.any(String),
    ]);
    expect(fake.rows.find((row) => row.id === "deleted")?.deleted).toBe(true);
    const imported = fake.rows[fake.rows.length - 1];
    expect(imported?.urlCanonical).toBe("https://example.com/new");
    expect(imported?.title).toBe("New");
    expect(imported?.pondId).toBe("pond-1");
  });

  it("preserves unread: true and defaults cleanly when omitted", async () => {
    const fake = createStore();
    const count = await importDrops(fake.store, "pond-1", [
      { url: "https://example.com/read-later", title: "Read later", unread: true, updatedAt: 10 },
      { url: "https://example.com/regular", title: "Regular", updatedAt: 20 },
      { url: "https://example.com/truthy", title: "Truthy", unread: "yes", updatedAt: 30 },
    ]);

    expect(count).toBe(3);
    const byUrl = (url: string) => fake.rows.find((row) => row.urlCanonical === url);
    expect(byUrl("https://example.com/read-later")?.unread).toBe(true);
    expect(byUrl("https://example.com/regular")?.unread).toBeUndefined();
    expect(byUrl("https://example.com/truthy")?.unread).toBeUndefined();
  });

  it("clamps untrusted fields and rejects non-http URLs", async () => {
    const fake = createStore();
    const before = Date.now();
    const tags = [
      "design",
      "",
      "x".repeat(70),
      42,
      "ok",
      ...Array.from({ length: 40 }, (_, index) => `tag-${index}`),
    ];

    const count = await importDrops(fake.store, "pond-1", [
      null,
      "not-an-object",
      { url: "javascript:alert(1)" },
      { url: "ftp://example.com/file" },
      { url: "not a url" },
      { url: "data:text/html,<script>alert(1)</script>" },
      {
        url: "https://example.com/safe",
        title: "T".repeat(400),
        description: "D".repeat(2500),
        image: "https://example.com/image.png",
        favicon: "javascript:alert(1)",
        note: "N".repeat(1500),
        selection: "S".repeat(5000),
        tags,
        createdAt: before + 60_000,
        updatedAt: before + 60_000,
      },
    ]);

    expect(count).toBe(1);
    expect(fake.rows).toHaveLength(1);
    const stored = fake.rows[0];
    expect(stored?.urlCanonical).toBe("https://example.com/safe");
    expect(stored?.title).toBe("T".repeat(300));
    expect(stored?.description).toBe("D".repeat(2000));
    expect(stored?.summary).toBe("D".repeat(2000));
    expect(stored?.note).toBe("N".repeat(1000));
    expect(stored?.selection).toBe("S".repeat(4000));
    expect(stored?.image).toBe("https://example.com/image.png");
    expect(stored?.favicon).toBeUndefined();
    expect(stored?.tags).toHaveLength(30);
    expect(stored?.tags.slice(0, 3)).toEqual(["design", "ok", "tag-0"]);
    expect(stored?.createdAt).toBeLessThanOrEqual(Date.now());
    expect(stored?.updatedAt).toBeLessThanOrEqual(Date.now() + 1000);
    expect(stored?.status).toBe("ready");
  });
});

describe("connectExtensionBridge", () => {
  it("advances the incremental since cursor without changing the initial request", async () => {
    const fake = createStore();
    const { posted, emit } = installWindow();
    const onImported = vi.fn();
    const disconnect = connectExtensionBridge(fake.store, "pond-1", onImported);

    expect(posted[0]).toEqual({ source: "pond-web", type: "hello" });

    emit({ source: "pond-extension", type: "ready" });
    expect(posted[posted.length - 1]).toEqual({
      source: "pond-web",
      type: "request-drops",
    });
    expect(posted[posted.length - 1]).not.toHaveProperty("since");

    emit({
      source: "pond-extension",
      type: "drops",
      drops: [
        { url: "https://example.com/one", title: "One", updatedAt: 1000 },
        { url: "https://example.com/two", title: "Two", updatedAt: 2500 },
        { url: "https://example.com/three", title: "Three", updatedAt: 1500 },
      ],
    });
    await vi.waitFor(() => expect(onImported).toHaveBeenNthCalledWith(1, 3));
    await flush();

    emit({ source: "pond-extension", type: "changed" });
    expect(posted[posted.length - 1]).toEqual({
      source: "pond-web",
      type: "request-drops",
      since: 2500,
    });

    emit({
      source: "pond-extension",
      type: "drops",
      drops: [
        { url: "https://example.com/four", title: "Four", updatedAt: 1200 },
        { url: "https://example.com/one", title: "One again", updatedAt: 900 },
      ],
    });
    await vi.waitFor(() => expect(onImported).toHaveBeenNthCalledWith(2, 1));
    await flush();
    emit({ source: "pond-extension", type: "changed" });
    expect(posted[posted.length - 1]).toEqual({
      source: "pond-web",
      type: "request-drops",
      since: 2500,
    });

    emit({
      source: "pond-extension",
      type: "drops",
      drops: [{ url: "https://example.com/five", title: "Five", updatedAt: 4000 }],
    });
    await vi.waitFor(() => expect(onImported).toHaveBeenNthCalledWith(3, 1));
    await flush();
    emit({ source: "pond-extension", type: "ready" });
    expect(posted[posted.length - 1]).toEqual({
      source: "pond-web",
      type: "request-drops",
      since: 4000,
    });

    disconnect();
  });
});
