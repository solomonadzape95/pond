import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { createPinStore, ensureBoard, makePin, mergeRemote, syncLocalStore } from "./store";
import type { Pin } from "./types";

const stores: Array<ReturnType<typeof createPinStore>> = [];
const newStore = () => {
  const store = createPinStore(`test-${crypto.randomUUID()}`);
  stores.push(store);
  return store;
};

afterEach(async () => {
  await Promise.all(stores.splice(0).map((store) => store.db.delete()));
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
