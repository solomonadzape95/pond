import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { canonicalizeUrl } from "./canonical";
import { mergeLocalIntoPond } from "./merge";
import {
  createPinboardDb,
  createPondStore,
  makePin,
  stablePinId,
  type PinboardDatabase,
} from "./store";
import type { Pin } from "./types";

const databases: PinboardDatabase[] = [];
const newDb = () => {
  const db = createPinboardDb(`test-${crypto.randomUUID()}`);
  databases.push(db);
  return db;
};

afterEach(async () => {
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
  tags: [],
  status: "ready",
  createdAt: 1,
  updatedAt: 100,
  dirty: 1,
  ...overrides,
});

const pondPair = () => {
  const db = newDb();
  return {
    db,
    source: createPondStore(db, "pond-source"),
    target: createPondStore(db, "pond-target"),
  };
};

describe("mergeLocalIntoPond", () => {
  it("dedupes, remaps ids, unions tags, and is idempotent without deleting source pins", async () => {
    const { source, target } = pondPair();
    const boardId = "board-target";
    const url = "https://example.com/drop?utm_source=newsletter";
    const canonical = canonicalizeUrl(url);

    await source.bulkPut([
      pin({
        id: "local-old",
        url,
        urlCanonical: canonical,
        title: "Older local",
        tags: ["alpha"],
        updatedAt: 100,
      }),
      pin({
        id: "local-new",
        url,
        urlCanonical: canonical,
        title: "Newer local",
        tags: ["gamma"],
        updatedAt: 200,
      }),
    ]);
    await target.put(
      pin({
        id: "target-random",
        url,
        urlCanonical: canonical,
        title: "Older target",
        tags: ["beta"],
        updatedAt: 50,
      }),
    );

    const first = await mergeLocalIntoPond({ source, target, targetBoardId: boardId });
    expect(first).toEqual({ merged: 1, skipped: 0 });

    const merged = await target.findByUrl(canonical);
    expect(merged?.id).toBe(await stablePinId(boardId, canonical));
    expect(merged?.id).not.toBe("target-random");
    expect(merged?.pondId).toBe("pond-target");
    expect(merged?.title).toBe("Newer local");
    expect(merged?.updatedAt).toBe(200);
    expect(new Set(merged?.tags)).toEqual(new Set(["alpha", "gamma", "beta"]));
    expect(merged?.dirty).toBe(1);
    expect(await target.all()).toHaveLength(1);

    expect(await source.all()).toHaveLength(2);
    expect((await source.get("local-old"))?.deleted).toBeUndefined();
    expect((await source.get("local-new"))?.deleted).toBeUndefined();

    const second = await mergeLocalIntoPond({ source, target, targetBoardId: boardId });
    expect(second).toEqual({ merged: 0, skipped: 1 });
    expect(await target.all()).toHaveLength(1);
    expect(await source.all()).toHaveLength(2);
  });

  it("keeps the newer updatedAt, sends ties to local, and still unions tags", async () => {
    const { source, target } = pondPair();
    const boardId = "board-target";

    const localNewer = "https://example.com/local-newer";
    const targetNewer = "https://example.com/target-newer";
    const tied = "https://example.com/tied";

    await source.bulkPut([
      pin({
        id: "local-newer",
        url: localNewer,
        urlCanonical: localNewer,
        title: "Local newer",
        tags: ["local"],
        updatedAt: 300,
      }),
      pin({
        id: "local-older",
        url: targetNewer,
        urlCanonical: targetNewer,
        title: "Local older",
        tags: ["local"],
        updatedAt: 200,
      }),
      pin({
        id: "local-tie",
        url: tied,
        urlCanonical: tied,
        title: "Local tie",
        tags: ["local"],
        updatedAt: 500,
      }),
    ]);
    await target.bulkPut([
      pin({
        id: await stablePinId(boardId, localNewer),
        url: localNewer,
        urlCanonical: localNewer,
        title: "Target older",
        tags: ["target"],
        updatedAt: 200,
      }),
      pin({
        id: await stablePinId(boardId, targetNewer),
        url: targetNewer,
        urlCanonical: targetNewer,
        title: "Target newer",
        tags: ["target"],
        updatedAt: 400,
      }),
      pin({
        id: await stablePinId(boardId, tied),
        url: tied,
        urlCanonical: tied,
        title: "Target tie",
        tags: ["target"],
        updatedAt: 500,
      }),
    ]);

    const result = await mergeLocalIntoPond({ source, target, targetBoardId: boardId });
    expect(result).toEqual({ merged: 3, skipped: 0 });

    const newer = await target.findByUrl(localNewer);
    expect(newer?.title).toBe("Local newer");
    expect(newer?.updatedAt).toBe(300);
    expect(new Set(newer?.tags)).toEqual(new Set(["local", "target"]));

    const older = await target.findByUrl(targetNewer);
    expect(older?.title).toBe("Target newer");
    expect(older?.updatedAt).toBe(400);
    expect(new Set(older?.tags)).toEqual(new Set(["local", "target"]));
    expect(older?.dirty).toBe(1);

    const tie = await target.findByUrl(tied);
    expect(tie?.title).toBe("Local tie");
    expect(tie?.updatedAt).toBe(500);
    expect(new Set(tie?.tags)).toEqual(new Set(["local", "target"]));
  });

  it("does not resurrect a target tombstone", async () => {
    const { source, target } = pondPair();
    const url = "https://example.com/deleted";
    const canonical = canonicalizeUrl(url);

    await source.put(
      pin({ id: "local", url, urlCanonical: canonical, title: "Local", updatedAt: 500 }),
    );
    await target.put(
      pin({
        id: "target-deleted",
        url,
        urlCanonical: canonical,
        title: "Deleted target",
        updatedAt: 100,
        deleted: true,
      }),
    );

    const result = await mergeLocalIntoPond({ source, target, targetBoardId: "board-target" });
    expect(result).toEqual({ merged: 0, skipped: 1 });
    expect((await target.findByUrl(canonical))?.id).toBeUndefined();
    expect((await target.get("target-deleted"))?.deleted).toBe(true);
    expect((await source.get("local"))?.deleted).toBeUndefined();
  });

  it("keeps local-mode ids stable for the same pond and url", async () => {
    const { source } = pondPair();
    const first = await makePin({ url: "https://example.com/stable", title: "One" }, source.pondId);
    const second = await makePin(
      { url: "https://example.com/stable?utm_source=other", title: "Two" },
      source.pondId,
    );

    expect(first.id).toBe(second.id);
    expect(first.pondId).toBe(source.pondId);
    expect(first.id).toBe(await stablePinId(source.pondId, canonicalizeUrl(first.url)));
  });
});
