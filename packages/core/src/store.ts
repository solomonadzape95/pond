import Dexie, { type Table } from "dexie";
import { canonicalizeUrl, domainOf, isHttpUrl, titleFromUrl } from "./canonical";
import { EMBEDDING_MODEL, embedPin, KNOWN_EMBEDDING_MODELS } from "./embedding";
import { extractTags } from "./tags";
import type { CapturedPage, Pin, PinStatus, SyncResult } from "./types";

export type LocalPin = Pin & { dirty?: 0 | 1 };

type MetaRow = { key: string; value: unknown };
type VersionSnapshot = { id: string; updatedAt: number };

/** Pond id stamped on pins written before pond scoping existed. */
export const LEGACY_POND_ID = "legacy";

const metaKeyFor = (pondId: string, key: string): string => `pond:${pondId}:${key}`;

export class PinboardDatabase extends Dexie {
  pins!: Table<LocalPin, string>;
  meta!: Table<MetaRow, string>;

  constructor(name: string) {
    super(name);
    this.version(1).stores({
      pins: "id, updatedAt, status, domain, *tags, dirty",
      meta: "key",
    });
    this.version(2).stores({
      pins: "id, updatedAt, status, domain, *tags, dirty, urlCanonical",
      meta: "key",
    });
    this.version(3)
      .stores({
        pins: "id, updatedAt, status, domain, *tags, dirty, urlCanonical, pondId, [pondId+urlCanonical]",
        meta: "key",
      })
      .upgrade(async (tx) => {
        // Pre-scoping pins belong to the implicit legacy pond. Stamping them
        // keeps existing data readable through both the legacy and scoped APIs.
        await tx
          .table<LocalPin, string>("pins")
          .toCollection()
          .modify((pin) => {
            if (!pin.pondId) pin.pondId = LEGACY_POND_ID;
          });

        // Keep the legacy sync cursor available to scoped readers too. The
        // original keys stay in place for createPinStore compatibility.
        const legacyMeta = await tx
          .table<MetaRow, string>("meta")
          .where("key")
          .anyOf("boardId", "lastPulledSeq")
          .toArray();
        for (const row of legacyMeta) {
          await tx.table<MetaRow, string>("meta").put({
            key: metaKeyFor(LEGACY_POND_ID, row.key),
            value: row.value,
          });
        }
      });
  }
}

/** Opens (or creates) the pond database without binding it to a pond. */
export const createPinboardDb = (name = "pinboard"): PinboardDatabase =>
  new PinboardDatabase(name);

export type PinStore = {
  db: PinboardDatabase;
  all: () => Promise<LocalPin[]>;
  get: (id: string) => Promise<LocalPin | undefined>;
  findByUrl: (urlCanonical: string) => Promise<LocalPin | undefined>;
  put: (pin: LocalPin) => Promise<void>;
  bulkPut: (pins: LocalPin[]) => Promise<void>;
  remove: (id: string) => Promise<void>;
  dirty: () => Promise<LocalPin[]>;
  markClean: (versions: VersionSnapshot[]) => Promise<void>;
  metaGet: <T>(key: string) => Promise<T | undefined>;
  metaSet: (key: string, value: unknown) => Promise<void>;
};

/**
 * A store facade bound to one pond. Pin reads and writes only ever touch
 * `pondId`; `metaScoped` namespaces meta keys per pond. The legacy
 * compatibility facade uses `metaScoped: false` to preserve existing
 * `boardId`/`lastPulledSeq` keys.
 */
export type PondPinStore = PinStore & {
  pondId: string;
  metaScoped: boolean;
};

const isPondPinStore = (store: PinStore): store is PondPinStore =>
  "pondId" in store && "metaScoped" in store;

const createScopedStore = (
  db: PinboardDatabase,
  pondId: string,
  metaScoped: boolean,
): PondPinStore => {
  if (!pondId) throw new Error("A pond id is required");

  const metaKey = (key: string) => (metaScoped ? metaKeyFor(pondId, key) : key);
  const stamp = (pin: LocalPin): LocalPin => ({ ...pin, pondId });

  const assertWritable = (existing: LocalPin | undefined, id: string) => {
    if (existing && existing.pondId !== pondId) {
      throw new Error(`Pin ${id} belongs to pond ${existing.pondId ?? "unknown"}`);
    }
  };

  return {
    db,
    pondId,
    metaScoped,
    all: () => db.pins.where("pondId").equals(pondId).toArray(),
    get: async (id) => {
      const pin = await db.pins.get(id);
      return pin?.pondId === pondId ? pin : undefined;
    },
    findByUrl: async (urlCanonical) => {
      const found = await db.pins
        .where("[pondId+urlCanonical]")
        .equals([pondId, urlCanonical])
        .toArray();
      return found
        .filter((pin) => !pin.deleted)
        .sort((a, b) => b.updatedAt - a.updatedAt)[0];
    },
    put: (pin) =>
      db.transaction("rw", db.pins, async () => {
        assertWritable(await db.pins.get(pin.id), pin.id);
        await db.pins.put(stamp(pin));
      }),
    bulkPut: (pins) =>
      db.transaction("rw", db.pins, async () => {
        if (!pins.length) return;
        const existing = await db.pins.bulkGet(pins.map((pin) => pin.id));
        existing.forEach((pin, index) => {
          const next = pins[index];
          if (next) assertWritable(pin, next.id);
        });
        await db.pins.bulkPut(pins.map(stamp));
      }),
    remove: (id) =>
      db.transaction("rw", db.pins, async () => {
        const pin = await db.pins.get(id);
        if (!pin || pin.pondId !== pondId) return;
        await db.pins.put({ ...pin, deleted: true, dirty: 1, updatedAt: touch(pin) });
      }),
    dirty: () =>
      db.pins
        .where("pondId")
        .equals(pondId)
        .and((pin) => pin.dirty === 1)
        .toArray(),
    markClean: (versions) =>
      db.transaction("rw", db.pins, async () => {
        if (!versions.length) return;
        const byId = new Map(versions.map((version) => [version.id, version.updatedAt]));
        const pins = await db.pins.bulkGet([...byId.keys()]);
        await db.pins.bulkPut(
          pins
            .filter((pin): pin is LocalPin => pin !== undefined && pin.pondId === pondId)
            .filter((pin) => byId.get(pin.id) === pin.updatedAt)
            .map((pin) => ({ ...pin, dirty: 0 })),
        );
      }),
    metaGet: async <T>(key: string) => (await db.meta.get(metaKey(key)))?.value as T | undefined,
    metaSet: async (key, value) => {
      await db.meta.put({ key: metaKey(key), value });
    },
  };
};

/**
 * Creates a facade whose reads and writes are confined to `pondId`. Use this
 * for every new local/synced pond instead of `createPinStore`.
 */
export const createPondStore = (db: PinboardDatabase, pondId: string): PondPinStore =>
  createScopedStore(db, pondId, true);

/**
 * @deprecated Legacy single-pond store. It delegates to the implicit
 * `LEGACY_POND_ID` pond and keeps global meta keys so current web/extension
 * callers continue to work. New code must use `createPondStore`.
 */
export const createPinStore = (name = "pinboard"): PondPinStore => {
  const db = createPinboardDb(name);
  return createScopedStore(db, LEGACY_POND_ID, false);
};

/**
 * Permanently deletes one pond's pins and scoped meta from this device. Other
 * ponds in the same database are untouched. Server copies are not affected.
 */
export const deletePondData = async (db: PinboardDatabase, pondId: string): Promise<number> => {
  if (!pondId) throw new Error("A pond id is required");
  return db.transaction("rw", db.pins, db.meta, async () => {
    const removed = await db.pins.where("pondId").equals(pondId).delete();
    await db.meta.where("key").startsWith(metaKeyFor(pondId, "")).delete();
    return removed;
  });
};

/**
 * Detaches a pond from its server board without losing drops: the sync
 * cursor and board binding are cleared and every pin is marked dirty, so a
 * later link to a new board starts clean and pushes everything.
 */
export const detachPondData = async (db: PinboardDatabase, pondId: string): Promise<void> => {
  if (!pondId) throw new Error("A pond id is required");
  await db.transaction("rw", db.pins, db.meta, async () => {
    await db.meta.where("key").startsWith(metaKeyFor(pondId, "")).delete();
    await db.pins.where("pondId").equals(pondId).modify({ dirty: 1 });
  });
};

/** Local edits must always beat the version they are replacing, even with clock skew. */
export const touch = (pin: Pick<Pin, "updatedAt">): number => Math.max(Date.now(), pin.updatedAt + 1);

/**
 * Deterministic pin id for a pond (or legacy board) plus canonical URL.
 * Local-mode pins use a pond id so merging never creates random duplicates.
 */
export const stablePinId = async (scopeId: string, urlCanonical: string): Promise<string> => {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`pinboard-pin:${scopeId}:${urlCanonical}`),
  );
  const hex = [...new Uint8Array(digest)]
    .slice(0, 16)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  return `pin_${hex}`;
};

const clip = (value: string | undefined, max: number): string | undefined => {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, max);
};

const safeAsset = (value: string | undefined): string | undefined => {
  const clipped = clip(value, 2000);
  return clipped && isHttpUrl(clipped) ? clipped : undefined;
};

const normalizeTags = (tags: string[] | undefined): string[] => {
  if (!Array.isArray(tags)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const tag of tags) {
    const normalized = tag.trim().toLowerCase();
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    result.push(normalized);
  }
  return result;
};

export const makePin = async (
  capture: CapturedPage,
  boardOrPondId?: string,
): Promise<LocalPin> => {
  const now = Date.now();
  const url = capture.url.trim();
  const urlCanonical = canonicalizeUrl(capture.url);
  const domain = domainOf(urlCanonical);
  const title = clip(capture.title, 300) || titleFromUrl(urlCanonical);
  const description = clip(capture.description, 2000) ?? "";
  const scopeId = boardOrPondId?.trim();
  const createdAt =
    typeof capture.createdAt === "number" &&
    Number.isFinite(capture.createdAt) &&
    capture.createdAt > 0
      ? capture.createdAt
      : now;
  return {
    id: scopeId ? await stablePinId(scopeId, urlCanonical) : crypto.randomUUID(),
    ...(scopeId ? { pondId: scopeId } : {}),
    url,
    urlCanonical,
    domain,
    title,
    description,
    summary: description || title,
    tags: normalizeTags(capture.tags),
    favicon: safeAsset(capture.favicon),
    image: safeAsset(capture.image),
    note: clip(capture.note, 1000),
    selection: clip(capture.selection, 4000),
    ...(typeof capture.unread === "boolean" ? { unread: capture.unread } : {}),
    ...(typeof capture.archived === "boolean" ? { archived: capture.archived } : {}),
    readerText: clip(capture.readerText, 20_000),
    status: "pending",
    createdAt,
    updatedAt: Math.max(now, createdAt),
    dirty: 1,
  };
};

export const enrichPin = (pin: LocalPin): LocalPin => {
  const tags = pin.tags.length ? pin.tags : extractTags(pin);
  const enriched: LocalPin = {
    ...pin,
    tags,
    summary: pin.summary || pin.description || pin.title,
    status: "ready" as PinStatus,
    updatedAt: touch(pin),
    dirty: 1,
  };
  enriched.embedding = embedPin(enriched);
  enriched.embeddingModel = EMBEDDING_MODEL;
  return enriched;
};

export const enrichPins = async (store: PinStore): Promise<number> => {
  const pins = await store.all();
  const pending = pins.filter(
    (pin) =>
      !pin.deleted &&
      (pin.status !== "ready" ||
        !pin.embedding?.length ||
        !KNOWN_EMBEDDING_MODELS.has(pin.embeddingModel ?? "")),
  );
  const enriched = pending.map(enrichPin);
  if (enriched.length) await store.bulkPut(enriched);
  return enriched.length;
};

export const bulkUpdatePins = async (
  store: PinStore,
  ids: string[],
  updater: (pin: LocalPin) => LocalPin | null,
): Promise<number> => {
  if (!ids.length) return 0;
  const wanted = new Set(ids);
  const pins = await store.all();
  const writes: LocalPin[] = [];
  for (const pin of pins) {
    if (pin.deleted || !wanted.has(pin.id)) continue;
    const next = updater(pin);
    if (!next) continue;
    writes.push({ ...next, dirty: 1, updatedAt: touch(pin) });
  }
  if (writes.length) await store.bulkPut(writes);
  return writes.length;
};

export const renameTagInStore = async (
  store: PinStore,
  fromTag: string,
  toTag: string,
): Promise<number> => {
  const from = fromTag.trim().toLowerCase();
  const to = toTag.trim().toLowerCase();
  if (!from || !to) return 0;
  const pins = await store.all();
  const writes: LocalPin[] = [];
  for (const pin of pins) {
    if (pin.deleted) continue;
    const seen = new Set<string>();
    const tags: string[] = [];
    let changed = false;
    for (const rawTag of pin.tags) {
      const normalized = rawTag.trim().toLowerCase();
      const nextTag = normalized === from ? to : rawTag;
      if (nextTag !== rawTag) changed = true;
      const key = nextTag.toLowerCase();
      if (seen.has(key)) {
        changed = true;
        continue;
      }
      seen.add(key);
      tags.push(nextTag);
    }
    if (!changed) continue;
    const next: LocalPin = { ...pin, tags, dirty: 1, updatedAt: touch(pin) };
    if (pin.embeddingModel === EMBEDDING_MODEL) next.embedding = embedPin(next);
    writes.push(next);
  }
  if (writes.length) await store.bulkPut(writes);
  return writes.length;
};

export const deleteTagFromStore = async (store: PinStore, tag: string): Promise<number> => {
  const target = tag.trim().toLowerCase();
  if (!target) return 0;
  const pins = await store.all();
  const writes: LocalPin[] = [];
  for (const pin of pins) {
    if (pin.deleted) continue;
    const tags = pin.tags.filter((candidate) => candidate.trim().toLowerCase() !== target);
    if (tags.length === pin.tags.length) continue;
    const next: LocalPin = { ...pin, tags, dirty: 1, updatedAt: touch(pin) };
    if (pin.embeddingModel === EMBEDDING_MODEL) next.embedding = embedPin(next);
    writes.push(next);
  }
  if (writes.length) await store.bulkPut(writes);
  return writes.length;
};

/**
 * @deprecated Destructive legacy board bootstrap: it clears pins and meta when
 * the board changes. Kept as-is for current `createPinStore` callers during the
 * transition. New pond-scoped code must not use it; when called with a scoped
 * store it only resets that pond so other ponds are never touched.
 */
export const ensureBoard = async (store: PinStore, boardId: string): Promise<void> => {
  const storedBoard = await store.metaGet<string>("boardId");
  const scoped = isPondPinStore(store) && store.metaScoped ? store : undefined;

  if (scoped) {
    if (storedBoard && storedBoard !== boardId) {
      await store.db.transaction("rw", store.db.pins, store.db.meta, async () => {
        await store.db.pins.where("pondId").equals(scoped.pondId).delete();
        await store.db.meta.where("key").startsWith(metaKeyFor(scoped.pondId, "")).delete();
        await store.metaSet("boardId", boardId);
      });
    } else if (!storedBoard) {
      await store.metaSet("boardId", boardId);
    }
    return;
  }

  if (storedBoard && storedBoard !== boardId) {
    await store.db.transaction("rw", store.db.pins, store.db.meta, async () => {
      await store.db.pins.clear();
      await store.db.meta.clear();
      await store.db.meta.put({ key: "boardId", value: boardId });
    });
  } else if (!storedBoard) {
    await store.metaSet("boardId", boardId);
  }
};

export const mergeRemote = async (store: PinStore, pin: Pin): Promise<boolean> =>
  store.db.transaction("rw", store.db.pins, async () => {
    const pondId = isPondPinStore(store) ? store.pondId : undefined;
    const fromServer = pondId ? { ...pin, pondId } : pin;
    const local = await store.db.pins.get(pin.id);
    if (!local) {
      await store.db.pins.put({ ...fromServer, dirty: 0 });
      return true;
    }
    // The server is canonical on an exact timestamp tie. Local edits always
    // advance updatedAt via touch(), so an equal timestamp means a race.
    if (pin.updatedAt < local.updatedAt) return false;
    await store.db.pins.put({ ...fromServer, dirty: 0 });
    return true;
  });

/**
 * Merges a pulled batch inside one transaction. Duplicate ids in the same
 * batch resolve to the newest server version (later wins an exact tie),
 * matching applying `mergeRemote` in order.
 */
export const mergeRemoteBatch = async (store: PinStore, pins: Pin[]): Promise<number> => {
  if (!pins.length) return 0;
  return store.db.transaction("rw", store.db.pins, async () => {
    const pondId = isPondPinStore(store) ? store.pondId : undefined;
    const latestById = new Map<string, Pin>();
    for (const pin of pins) {
      const current = latestById.get(pin.id);
      if (!current || pin.updatedAt >= current.updatedAt) latestById.set(pin.id, pin);
    }
    const candidates = [...latestById.values()];
    const locals = await store.db.pins.bulkGet(candidates.map((pin) => pin.id));
    const writes: LocalPin[] = [];
    candidates.forEach((pin, index) => {
      const local = locals[index];
      if (local && pin.updatedAt < local.updatedAt) return;
      const fromServer = pondId ? { ...pin, pondId } : pin;
      writes.push({ ...fromServer, dirty: 0 });
    });
    if (writes.length) await store.db.pins.bulkPut(writes);
    return writes.length;
  });
};

export const syncLocalStore = async (
  store: PinStore,
  boardId: string,
  sync: {
    pull: (sinceSeq: number) => Promise<{ pins: Pin[]; seq: number }>;
    push: (pins: LocalPin[]) => Promise<void>;
  },
): Promise<SyncResult> => {
  await ensureBoard(store, boardId);

  const since = (await store.metaGet<number>("lastPulledSeq")) ?? 0;
  const remote = await sync.pull(since);
  const pulled = await mergeRemoteBatch(store, remote.pins);

  const local = await store.dirty();
  const toPush = local.filter((pin) => pin.updatedAt > 0);
  if (toPush.length) await sync.push(toPush);
  await store.markClean(toPush.map((pin) => ({ id: pin.id, updatedAt: pin.updatedAt })));
  await store.metaSet("lastPulledSeq", remote.seq);

  return { pulled, pushed: toPush.length, skipped: remote.pins.length - pulled };
};
