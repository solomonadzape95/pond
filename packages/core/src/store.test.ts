import "fake-indexeddb/auto";
import Dexie from "dexie";
import { afterEach, describe, expect, it, vi } from "vitest";
import { canonicalizeUrl } from "./canonical";
import { embedPin, EMBEDDING_MODEL, SEMANTIC_MODEL } from "./embedding";
import { linkPond, setActivePond } from "./ponds";
import {
  bulkUpdatePins,
  createPinboardDb,
  createPinStore,
  createPondStore,
  deleteTagFromStore,
  enrichPins,
  ensureBoard,
  LEGACY_POND_ID,
  makePin,
  mergeRemote,
  mergeRemoteBatch,
  renameTagInStore,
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
  vi.restoreAllMocks();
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

describe("mergeRemoteBatch", () => {
  it("inserts new remote pins cleanly in one transaction", async () => {
    const store = newStore();
    const transaction = vi.spyOn(store.db, "transaction");

    const merged = await mergeRemoteBatch(store, [
      pin({ id: "a", updatedAt: 100 }),
      pin({ id: "b", updatedAt: 200 }),
    ]);

    expect(merged).toBe(2);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect((await store.get("a"))?.dirty).toBe(0);
    expect((await store.get("b"))?.dirty).toBe(0);
  });

  it("keeps the newest version, ignores older ones, and lets the server win ties", async () => {
    const store = newStore();
    await store.put(pin({ id: "newer", title: "Local newer", updatedAt: 200 }));
    await store.put(pin({ id: "older", title: "Local older", updatedAt: 100 }));
    await store.put(pin({ id: "tie", title: "Local tie", updatedAt: 150 }));

    const merged = await mergeRemoteBatch(store, [
      pin({ id: "newer", title: "Remote older", updatedAt: 100 }),
      pin({ id: "older", title: "Remote newer", updatedAt: 300 }),
      pin({ id: "tie", title: "Remote tie", updatedAt: 150 }),
    ]);

    expect(merged).toBe(2);
    expect((await store.get("newer"))?.title).toBe("Local newer");
    expect((await store.get("newer"))?.dirty).toBe(1);
    expect((await store.get("older"))?.title).toBe("Remote newer");
    expect((await store.get("older"))?.dirty).toBe(0);
    expect((await store.get("tie"))?.title).toBe("Remote tie");
    expect((await store.get("tie"))?.dirty).toBe(0);
  });

  it("resolves duplicate ids in one batch to the highest updatedAt", async () => {
    const store = newStore();

    const merged = await mergeRemoteBatch(store, [
      pin({ id: "dup", title: "Old", updatedAt: 100 }),
      pin({ id: "dup", title: "Newest", updatedAt: 300 }),
      pin({ id: "dup", title: "Middle", updatedAt: 200 }),
      pin({ id: "dup-tie", title: "First tie", updatedAt: 400 }),
      pin({ id: "dup-tie", title: "Last tie", updatedAt: 400 }),
    ]);

    expect(merged).toBe(2);
    expect((await store.get("dup"))?.title).toBe("Newest");
    expect((await store.get("dup-tie"))?.title).toBe("Last tie");
  });

  it("stamps scoped store pondId onto merged remote pins", async () => {
    const db = newDb();
    const store = createPondStore(db, "pond-a");
    const other = createPondStore(db, "pond-b");

    const merged = await mergeRemoteBatch(store, [
      pin({ id: "remote-1", pondId: "pond-b", updatedAt: 100 }),
    ]);

    expect(merged).toBe(1);
    expect((await store.get("remote-1"))?.pondId).toBe("pond-a");
    expect(await other.get("remote-1")).toBeUndefined();
    expect((await store.all()).map((item) => item.id)).toEqual(["remote-1"]);
  });

  it("merges pulled batches through syncLocalStore", async () => {
    const store = newStore();
    const result = await syncLocalStore(store, "board-batch", {
      pull: async () => ({
        pins: [
          pin({ id: "r1", updatedAt: 100 }),
          pin({ id: "r2", updatedAt: 200 }),
        ],
        seq: 3,
      }),
      push: async () => undefined,
    });

    expect(result).toEqual({ pulled: 2, pushed: 0, skipped: 0 });
    expect((await store.all()).map((item) => item.id).sort()).toEqual(["r1", "r2"]);
    expect(await store.metaGet("lastPulledSeq")).toBe(3);
  });
});

describe("enrichPins", () => {
  it("writes all enriched pins in a single bulkPut", async () => {
    const store = newStore();
    await store.put(
      pin({
        id: "pending-1",
        status: "pending",
        tags: [],
        embedding: undefined,
        embeddingModel: undefined,
        updatedAt: 100,
      }),
    );
    await store.put(
      pin({
        id: "pending-2",
        status: "ready",
        tags: [],
        embedding: undefined,
        updatedAt: 100,
      }),
    );
    await store.put(
      pin({
        id: "ready",
        status: "ready",
        tags: ["ok"],
        embedding: [1],
        embeddingModel: "hash-v1",
        updatedAt: 100,
      }),
    );
    await store.put(
      pin({
        id: "deleted",
        status: "pending",
        deleted: true,
        embedding: undefined,
        updatedAt: 100,
      }),
    );

    const put = vi.spyOn(store, "put");
    const bulkPut = vi.spyOn(store, "bulkPut");

    await expect(enrichPins(store)).resolves.toBe(2);
    expect(put).not.toHaveBeenCalled();
    expect(bulkPut).toHaveBeenCalledTimes(1);

    const enriched = bulkPut.mock.calls[0]?.[0] ?? [];
    expect(enriched.map((item) => item.id).sort()).toEqual(["pending-1", "pending-2"]);
    for (const item of enriched) {
      expect(item.status).toBe("ready");
      expect(item.embedding?.length).toBeGreaterThan(0);
      expect(item.embeddingModel).toBe("hash-v1");
      expect(item.dirty).toBe(1);
      expect(item.updatedAt).toBeGreaterThan(100);
    }
    expect((await store.get("ready"))?.updatedAt).toBe(100);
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

describe("makePin fidelity and optional fields", () => {
  it("stores the raw trimmed url while keeping canonical fields for identity", async () => {
    const raw = "  https://Example.com/Path?utm_source=newsletter&b=2#section  ";
    const expectedCanonical = canonicalizeUrl(raw);
    const captured = await makePin({ url: raw, title: "Raw" }, "pond-a");

    expect(captured.url).toBe("https://Example.com/Path?utm_source=newsletter&b=2#section");
    expect(captured.urlCanonical).toBe(expectedCanonical);
    expect(captured.url).not.toBe(captured.urlCanonical);
    expect(captured.domain).toBe("example.com");
    expect(captured.id).toBe(await stablePinId("pond-a", expectedCanonical));

    const sameTarget = await makePin(
      { url: "https://example.com/Path?b=2", title: "Canonical" },
      "pond-a",
    );
    expect(sameTarget.id).toBe(captured.id);
  });

  it("persists unread, archived, bounded readerText, normalized tags, and imported createdAt", async () => {
    const store = newStore();
    const past = Date.now() - 60_000;
    const captured = await makePin({
      url: "https://example.com/article",
      title: "Article",
      unread: true,
      archived: true,
      readerText: "r".repeat(25_000),
      tags: ["  Design ", "design", "UI", "", "  "],
      createdAt: past,
    });

    expect(captured.unread).toBe(true);
    expect(captured.archived).toBe(true);
    expect(captured.readerText).toHaveLength(20_000);
    expect(captured.tags).toEqual(["design", "ui"]);
    expect(captured.createdAt).toBe(past);
    expect(captured.updatedAt).toBeGreaterThanOrEqual(past);
    expect(captured.updatedAt).toBeGreaterThanOrEqual(Date.now() - 5_000);

    await store.put(captured);
    const stored = await store.get(captured.id);
    expect(stored?.unread).toBe(true);
    expect(stored?.archived).toBe(true);
    expect(stored?.readerText).toHaveLength(20_000);
    expect(stored?.createdAt).toBe(past);
    expect(stored?.tags).toEqual(["design", "ui"]);
  });

  it("omits unread and archived when unspecified and respects explicit false", async () => {
    const omitted = await makePin({ url: "https://example.com/a", title: "A" });
    expect("unread" in omitted).toBe(false);
    expect("archived" in omitted).toBe(false);
    expect(omitted.tags).toEqual([]);

    const explicit = await makePin({
      url: "https://example.com/b",
      title: "B",
      unread: false,
      archived: false,
      createdAt: Number.NaN,
    });
    expect(explicit.unread).toBe(false);
    expect(explicit.archived).toBe(false);
    expect(explicit.createdAt).toBeGreaterThan(0);
  });

  it("lets an imported future createdAt win for updatedAt", async () => {
    const future = Date.now() + 120_000;
    const captured = await makePin({
      url: "https://example.com/c",
      title: "C",
      createdAt: future,
    });
    expect(captured.createdAt).toBe(future);
    expect(captured.updatedAt).toBe(future);
  });
});

describe("store mutation helpers", () => {
  it("bulkUpdatePins updates matching non-deleted pins in one bulkPut", async () => {
    const store = newStore();
    await store.put(pin({ id: "a", updatedAt: 100 }));
    await store.put(pin({ id: "b", updatedAt: 100 }));
    await store.put(pin({ id: "deleted", updatedAt: 100, deleted: true }));
    await store.put(pin({ id: "untouched", updatedAt: 100 }));
    const bulkPut = vi.spyOn(store, "bulkPut");

    const count = await bulkUpdatePins(store, ["a", "b", "deleted", "missing"], (item) => {
      if (item.id === "b") return null;
      return { ...item, title: "Updated", archived: true };
    });

    expect(count).toBe(1);
    expect(bulkPut).toHaveBeenCalledTimes(1);
    const updated = await store.get("a");
    expect(updated?.title).toBe("Updated");
    expect(updated?.archived).toBe(true);
    expect(updated?.dirty).toBe(1);
    expect(updated?.updatedAt).toBeGreaterThan(100);
    expect((await store.get("b"))?.title).toBe("Example");
    expect((await store.get("deleted"))?.title).toBe("Example");
    expect((await store.get("untouched"))?.updatedAt).toBe(100);
  });

  it("renameTagInStore renames case-insensitively, dedupes merges, and re-embeds hash-v1 pins only", async () => {
    const store = newStore();
    const hashPin = pin({
      id: "hash",
      tags: ["design", "web"],
      embeddingModel: EMBEDDING_MODEL,
      embedding: [0, 0, 1],
      updatedAt: 100,
    });
    const semanticPin = pin({
      id: "semantic",
      tags: ["Design", "design"],
      embeddingModel: SEMANTIC_MODEL,
      embedding: [1, 0, 0],
      updatedAt: 100,
    });
    const otherPin = pin({ id: "other", tags: ["other"], updatedAt: 100 });
    const deletedPin = pin({ id: "deleted", tags: ["design"], deleted: true, updatedAt: 100 });
    const semanticEmbedding = semanticPin.embedding;
    await store.bulkPut([hashPin, semanticPin, otherPin, deletedPin]);

    const count = await renameTagInStore(store, " DESIGN ", "  UI ");

    expect(count).toBe(2);
    const hashStored = await store.get("hash");
    expect(hashStored?.tags).toEqual(["ui", "web"]);
    expect(hashStored?.dirty).toBe(1);
    expect(hashStored?.updatedAt).toBeGreaterThan(100);
    expect(hashStored?.embedding).toEqual(embedPin(hashStored!));

    const semanticStored = await store.get("semantic");
    expect(semanticStored?.tags).toEqual(["ui"]);
    expect(semanticStored?.embeddingModel).toBe(SEMANTIC_MODEL);
    expect(semanticStored?.embedding).toEqual(semanticEmbedding);
    expect(semanticStored?.dirty).toBe(1);

    expect((await store.get("other"))?.tags).toEqual(["other"]);
    expect((await store.get("other"))?.updatedAt).toBe(100);
    expect((await store.get("deleted"))?.tags).toEqual(["design"]);
    expect((await store.get("deleted"))?.updatedAt).toBe(100);
  });

  it("deleteTagFromStore removes tags case-insensitively, re-embeds hash-v1 pins, and marks dirty", async () => {
    const store = newStore();
    const hashPin = pin({
      id: "hash",
      tags: ["design", "web"],
      embeddingModel: EMBEDDING_MODEL,
      embedding: [0, 0, 1],
      updatedAt: 100,
    });
    const semanticPin = pin({
      id: "semantic",
      tags: ["Design"],
      embeddingModel: SEMANTIC_MODEL,
      embedding: [1, 0, 0],
      updatedAt: 100,
    });
    const deletedPin = pin({ id: "deleted", tags: ["design"], deleted: true, updatedAt: 100 });
    await store.bulkPut([hashPin, semanticPin, deletedPin]);
    const bulkPut = vi.spyOn(store, "bulkPut");

    const count = await deleteTagFromStore(store, " DESIGN ");

    expect(count).toBe(2);
    expect(bulkPut).toHaveBeenCalledTimes(1);
    const hashStored = await store.get("hash");
    expect(hashStored?.tags).toEqual(["web"]);
    expect(hashStored?.dirty).toBe(1);
    expect(hashStored?.updatedAt).toBeGreaterThan(100);
    expect(hashStored?.embedding).toEqual(embedPin(hashStored!));

    const semanticStored = await store.get("semantic");
    expect(semanticStored?.tags).toEqual([]);
    expect(semanticStored?.embeddingModel).toBe(SEMANTIC_MODEL);
    expect(semanticStored?.embedding).toEqual([1, 0, 0]);
    expect(semanticStored?.dirty).toBe(1);

    expect((await store.get("deleted"))?.tags).toEqual(["design"]);
    expect((await store.get("deleted"))?.updatedAt).toBe(100);
    await expect(deleteTagFromStore(store, "missing")).resolves.toBe(0);
  });
});
