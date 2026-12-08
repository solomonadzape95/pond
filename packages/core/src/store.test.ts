import "fake-indexeddb/auto";
import Dexie from "dexie";
import { afterEach, describe, expect, it } from "vitest";
import { canonicalizeUrl } from "./canonical";
import { linkPond, setActivePond } from "./ponds";
import {
  createPinboardDb,
  createPinStore,
  createPondStore,
  ensureBoard,
  LEGACY_POND_ID,
  makePin,
  mergeRemote,
  stablePinId,
  syncLocalStore,
  type PinboardDatabase,
} from "./store";
import type { Pin, Pond, PondRegistry } from "./types";

const stores: Array<ReturnType<typeof createPinStore>> = [];
const databases: PinboardDatabase[] = [];
const newStore = () => {
  const store = createPinStore(`test-${crypto.randomUUID()}`);
  stores.push(store);
  return store;
};
const newDb = (name = `test-${crypto.randomUUID()}`) => {
  const db = createPinboardDb(name);
  databases.push(db);
  return db;
};

afterEach(async () => {
  await Promise.all(stores.splice(0).map((store) => store.db.delete()));
  await Promise.all(databases.splice(0).map((db) => db.delete()));
});

const pin = (overrides: Partial<Pin> = {}): Pin => ({
  id: "pin-1",
  url: "https://example.com",
  urlCanonical: "https://example.com/",
  domain: "example.com",
  title: "Example",
  description: "A pin",
  summary: "A pin",
  tags: ["web design"],
  status: "ready",
  createdAt: 1,
  updatedAt: 100,
  dirty: 1,
  ...overrides,
});

describe("pin store", () => {
  it("derives a stable id per board and url", async () => {
    const a = await makePin({ url: "https://example.com", title: "Example" }, "board-a");
    const b = await makePin({ url: "https://example.com", title: "Again" }, "board-a");
    const c = await makePin({ url: "https://example.com", title: "Example" }, "board-b");
    expect(a.id).toBe(b.id);
    expect(a.id).not.toBe(c.id);
  });

  it("only marks the pushed version clean", async () => {
    const store = newStore();
    await store.put(pin());
    await store.markClean([{ id: "pin-1", updatedAt: 99 }]);
    expect((await store.get("pin-1"))?.dirty).toBe(1);
    await store.markClean([{ id: "pin-1", updatedAt: 100 }]);
    expect((await store.get("pin-1"))?.dirty).toBe(0);
  });

  it("tombstones a future-dated pin with a larger timestamp", async () => {
    const store = newStore();
    const future = Date.now() + 60_000;
    await store.put(pin({ updatedAt: future }));
    await store.remove("pin-1");
    const removed = await store.get("pin-1");
    expect(removed?.deleted).toBe(true);
    expect(removed?.updatedAt).toBeGreaterThan(future);
  });

  it("lets the server win an equal-timestamp tie against a dirty local pin", async () => {
    const store = newStore();
    await store.put(pin());
    const merged = await mergeRemote(store, pin({ title: "From server", dirty: undefined }));
    expect(merged).toBe(true);
    const stored = await store.get("pin-1");
    expect(stored?.title).toBe("From server");
    expect(stored?.dirty).toBe(0);
  });

  it("leaves dirty pins and the cursor unchanged when a push fails", async () => {
    const store = newStore();
    await store.put(pin());
    await store.metaSet("boardId", "board-fail");
    const sync = {
      pull: async (sinceSeq: number) => ({ pins: [] as Pin[], seq: sinceSeq }),
      push: async () => {
        throw new Error("offline");
      },
    };
    await expect(syncLocalStore(store, "board-fail", sync)).rejects.toThrow("offline");
    expect((await store.get("pin-1"))?.dirty).toBe(1);
    expect(await store.metaGet("lastPulledSeq")).toBeUndefined();
  });

  it("does not clear a pin saved after switching boards", async () => {
    const store = newStore();
    await store.put(pin());
    await store.metaSet("boardId", "board-a");
    await ensureBoard(store, "board-b");
    await store.put(pin({ id: "new-pin", updatedAt: 200 }));
    const sync = {
      pull: async (sinceSeq: number) => ({ pins: [] as Pin[], seq: sinceSeq }),
      push: async () => undefined,
    };
    await syncLocalStore(store, "board-b", sync);
    expect(await store.get("new-pin")).toBeTruthy();
    expect(await store.get("pin-1")).toBeUndefined();
  });

  it("resets local state when the board changes", async () => {
    const store = newStore();
    const pulled: number[] = [];
    const pushed: string[] = [];
    const sync = {
      pull: async (sinceSeq: number) => {
        pulled.push(sinceSeq);
        return { pins: [] as Pin[], seq: sinceSeq };
      },
      push: async (pins: Array<Pin & { dirty?: 0 | 1 }>) => {
        pushed.push(...pins.map((item) => item.id));
      },
    };

    await store.put(pin());
    await store.metaSet("boardId", "board-a");
    await syncLocalStore(store, "board-a", sync);
    expect(pushed).toEqual(["pin-1"]);
    expect((await store.get("pin-1"))?.dirty).toBe(0);
    expect(await store.metaGet("lastPulledSeq")).toBe(0);

    await syncLocalStore(store, "board-b", sync);
    expect(await store.all()).toEqual([]);
    expect(await store.metaGet("boardId")).toBe("board-b");
    expect(await store.metaGet("lastPulledSeq")).toBe(0);
    expect(pulled).toContain(0);
  });
});

describe("pond-scoped store", () => {
  it("isolates two ponds that share one database", async () => {
    const db = newDb();
    const a = createPondStore(db, "pond-a");
    const b = createPondStore(db, "pond-b");
    const sharedUrl = "https://example.com/shared";

    await a.put(pin({ id: "a-1", pondId: "pond-b" }));
    await b.put(pin({ id: "b-1", url: sharedUrl, urlCanonical: sharedUrl }));
    await a.put(pin({ id: "a-2", url: sharedUrl, urlCanonical: sharedUrl }));

    expect((await a.all()).map((item) => item.id).sort()).toEqual(["a-1", "a-2"]);
    expect((await b.all()).map((item) => item.id)).toEqual(["b-1"]);
    expect((await a.get("a-1"))?.pondId).toBe("pond-a");
    expect(await a.get("b-1")).toBeUndefined();
    expect(await b.get("a-2")).toBeUndefined();
    expect((await a.findByUrl(sharedUrl))?.id).toBe("a-2");
    expect((await b.findByUrl(sharedUrl))?.id).toBe("b-1");

    await a.metaSet("cursor", 1);
    await b.metaSet("cursor", 2);
    expect(await a.metaGet("cursor")).toBe(1);
    expect(await b.metaGet("cursor")).toBe(2);

    await expect(b.put(pin({ id: "a-1" }))).rejects.toThrow("belongs to pond pond-a");
    await b.remove("a-1");
    expect((await a.get("a-1"))?.deleted).toBeUndefined();

    expect((await a.dirty()).map((item) => item.id).sort()).toEqual(["a-1", "a-2"]);
    expect((await b.dirty()).map((item) => item.id)).toEqual(["b-1"]);
  });

  it("migrates v2 pins into the legacy pond without data loss", async () => {
    const name = `legacy-${crypto.randomUUID()}`;
    const oldDb = new Dexie(name);
    oldDb.version(1).stores({
      pins: "id, updatedAt, status, domain, *tags, dirty",
      meta: "key",
    });
    oldDb.version(2).stores({
      pins: "id, updatedAt, status, domain, *tags, dirty, urlCanonical",
      meta: "key",
    });
    await oldDb.table("pins").bulkPut([
      pin({ id: "legacy-1" }),
      pin({
        id: "legacy-2",
        url: "https://example.com/other",
        urlCanonical: "https://example.com/other",
        title: "Other",
      }),
    ]);
    await oldDb.table("meta").bulkPut([
      { key: "boardId", value: "board-old" },
      { key: "lastPulledSeq", value: 7 },
    ]);
    oldDb.close();

    const db = newDb(name);
    const legacy = createPondStore(db, LEGACY_POND_ID);
    const migrated = await legacy.all();

    expect(migrated.map((item) => item.id).sort()).toEqual(["legacy-1", "legacy-2"]);
    expect(migrated.every((item) => item.pondId === LEGACY_POND_ID)).toBe(true);
    expect((await legacy.get("legacy-1"))?.title).toBe("Example");
    expect((await legacy.get("legacy-2"))?.title).toBe("Other");
    expect(await createPondStore(db, "some-other-pond").all()).toEqual([]);
    expect(await legacy.metaGet("boardId")).toBe("board-old");
    expect(await legacy.metaGet("lastPulledSeq")).toBe(7);
  });

  it("only resets the scoped pond when the deprecated board check switches boards", async () => {
    const db = newDb();
    const a = createPondStore(db, "pond-a");
    const b = createPondStore(db, "pond-b");
    await a.put(pin({ id: "a-1" }));
    await b.put(pin({ id: "b-1" }));
    await a.metaSet("boardId", "board-a");
    await a.metaSet("lastPulledSeq", 4);

    await ensureBoard(a, "board-b");

    expect(await a.all()).toEqual([]);
    expect(await a.metaGet("lastPulledSeq")).toBeUndefined();
    expect(await a.metaGet("boardId")).toBe("board-b");
    expect((await b.all()).map((item) => item.id)).toEqual(["b-1"]);
  });

  it("keeps every pond's pins when a pond is linked and another becomes active", async () => {
    const db = newDb();
    const local = createPondStore(db, "local-pond");
    const synced = createPondStore(db, "synced-pond");
    await local.put(pin({ id: "local-1" }));
    await synced.put(pin({ id: "synced-1" }));

    const ponds: Pond[] = [
      { id: "local-pond", name: "Local", createdAt: 1, link: { mode: "local" } },
      {
        id: "synced-pond",
        name: "Synced",
        createdAt: 2,
        link: { mode: "synced", boardId: "board-existing" },
      },
    ];
    let registry: PondRegistry = { version: 1, activePondId: "local-pond", ponds };
    registry = linkPond(registry, "local-pond", { mode: "synced", boardId: "board-linked" });
    registry = setActivePond(registry, "synced-pond");

    expect(registry.ponds[0].link).toEqual({ mode: "synced", boardId: "board-linked" });
    expect(registry.activePondId).toBe("synced-pond");
    expect((await local.all()).map((item) => item.id)).toEqual(["local-1"]);
    expect((await synced.all()).map((item) => item.id)).toEqual(["synced-1"]);
    expect((await createPondStore(db, "local-pond").all()).map((item) => item.id)).toEqual([
      "local-1",
    ]);
    expect((await createPondStore(db, "synced-pond").all()).map((item) => item.id)).toEqual([
      "synced-1",
    ]);
  });

  it("derives stable local ids from a pond id and canonical url", async () => {
    const first = await makePin(
      { url: "https://example.com/stable?utm_source=newsletter", title: "Stable" },
      "pond-local",
    );
    const second = await makePin(
      { url: "https://example.com/stable?utm_source=other", title: "Again" },
      "pond-local",
    );
    const other = await makePin(
      { url: "https://example.com/stable", title: "Stable" },
      "pond-other",
    );
    const canonical = canonicalizeUrl("https://example.com/stable");

    expect(first.pondId).toBe("pond-local");
    expect(first.id).toBe(second.id);
    expect(first.id).toBe(await stablePinId("pond-local", canonical));
    expect(first.id).not.toBe(other.id);
  });
});
