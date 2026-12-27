import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { enrichPin, makePin } from "@pinboard/core";
import type { LocalPin } from "@pinboard/core";
import { SYNC_STATE_KEY, type SyncStateSnapshot } from "@/src/messages";
import { accountPondId, getSettings, updateSettings } from "@/src/settings";
import { db, keyring, resolveTarget } from "@/src/store";
import {
  readSyncState,
  setSyncCacheInvalidator,
  syncExtension,
} from "@/src/sync";

const VALID_SYNC_CODE = "pinboard://board-1234.syncsecret-1234567890";

let kv: Map<string, unknown>;
let stateWrites: Array<Record<string, unknown>>;
let fetchMock: ReturnType<typeof vi.fn>;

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
      stateWrites.push(clone(values));
      for (const [key, value] of Object.entries(values)) kv.set(key, clone(value));
    },
    remove: async (keys: string | string[]) => {
      for (const key of Array.isArray(keys) ? keys : [keys]) kv.delete(key);
    },
  };
};

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const noContent = (): Response => new Response(null, { status: 204 });

const connectAccount = async (boardId: string, status: "ok" | "revoked" = "ok") => {
  await updateSettings({
    webUrl: "https://pond.test",
    syncCode: "",
    account: {
      boardId,
      deviceToken: "device-token",
      deviceId: "device-1",
      label: "test device",
      pondId: accountPondId(boardId),
      connectedAt: 1,
      status,
    },
  });
  return (await getSettings()).account!;
};

const seal = async (boardId: string) => {
  const ok = await keyring.sealDek(accountPondId(boardId), new Uint8Array(32).fill(7));
  expect(ok).toBe(true);
};

const seedPendingLocal = async (): Promise<{ pin: LocalPin; pondId: string }> => {
  const target = resolveTarget(await getSettings());
  const pin = await makePin(
    { url: `https://example.com/pending-${crypto.randomUUID()}`, title: "Pending" },
    target.idScope,
  );
  await target.store.put(pin);
  return { pin, pondId: target.store.pondId };
};

const seedReadyPin = async (url: string, dirty: 0 | 1 = 1): Promise<LocalPin> => {
  const target = resolveTarget(await getSettings());
  const pin = enrichPin(await makePin({ url, title: "Ready" }, target.idScope));
  const stored: LocalPin = { ...pin, dirty };
  await target.store.put(stored);
  return stored;
};

const stateHistory = (): SyncStateSnapshot[] =>
  stateWrites
    .map((write) => write[SYNC_STATE_KEY] as SyncStateSnapshot | undefined)
    .filter((state): state is SyncStateSnapshot => Boolean(state));

beforeEach(async () => {
  kv = new Map();
  stateWrites = [];
  fetchMock = vi.fn();
  vi.stubGlobal("browser", {
    storage: {
      local: createStorage(),
      onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
    },
  });
  vi.stubGlobal("fetch", fetchMock);
  setSyncCacheInvalidator(null);
  await db.pins.clear();
  await db.meta.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("syncExtension outcomes", () => {
  it("enriches pending local pins and returns local without network access", async () => {
    const { pin, pondId } = await seedPendingLocal();
    const target = resolveTarget(await getSettings());
    const ready = enrichPin(
      await makePin(
        { url: "https://example.com/already-ready", title: "Ready" },
        target.idScope,
      ),
    );
    const readyBefore = { ...ready, dirty: 0 as const };
    await target.store.put(readyBefore);
    const touchBefore = (await target.store.get(readyBefore.id))?.updatedAt;

    const invalidator = vi.fn();
    setSyncCacheInvalidator(invalidator);
    const outcome = await syncExtension();

    expect(outcome).toBe("local");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(invalidator).toHaveBeenCalled();
    const stored = await target.store.get(pin.id);
    expect(stored?.status).toBe("ready");
    expect(stored?.embedding?.length).toBeGreaterThan(0);
    expect((await target.store.get(readyBefore.id))?.updatedAt).toBe(touchBefore);
    expect(pondId).toBe(target.store.pondId);
    expect(stateHistory().map((state) => state.state)).toEqual(["syncing", "idle"]);
    expect(await readSyncState()).toMatchObject({ state: "idle", outcome: "local" });
    expect((await readSyncState()).lastSyncedAt).toBeUndefined();
  });

  it("syncs a legacy sync-code pond and reports synced", async () => {
    await updateSettings({ webUrl: "https://pond.test", syncCode: VALID_SYNC_CODE });
    await seedReadyPin("https://example.com/legacy-1", 1);
    fetchMock
      .mockResolvedValueOnce(noContent())
      .mockResolvedValueOnce(jsonResponse({ records: [], seq: 0 }))
      .mockResolvedValueOnce(jsonResponse({ accepted: 1 }));

    const outcome = await syncExtension();

    expect(outcome).toBe("synced");
    expect(
      fetchMock.mock.calls.map((call) => (call[1] as RequestInit | undefined)?.method ?? "GET"),
    ).toEqual(["PUT", "GET", "POST"]);
    expect(await readSyncState()).toMatchObject({ state: "idle", outcome: "synced" });
    expect((await readSyncState()).lastSyncedAt).toEqual(expect.any(Number));
    const target = resolveTarget(await getSettings());
    expect((await target.store.get((await target.store.all())[0]!.id))?.dirty).toBe(0);
  });

  it("returns locked when an account is connected but its key is not sealed", async () => {
    await connectAccount("sync-locked");
    const outcome = await syncExtension();

    expect(outcome).toBe("locked");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await readSyncState()).toMatchObject({ state: "idle", outcome: "locked" });
    expect((await readSyncState()).lastSyncedAt).toBeUndefined();
  });

  it("returns revoked without network access when the connection is already revoked", async () => {
    await connectAccount("sync-revoked", "revoked");
    const outcome = await syncExtension();

    expect(outcome).toBe("revoked");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await readSyncState()).toMatchObject({ state: "idle", outcome: "revoked" });
  });

  it("syncs a sealed account pond using device auth", async () => {
    await connectAccount("sync-account");
    await seal("sync-account");
    await seedReadyPin("https://example.com/account-1", 1);
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ records: [], seq: 3 }))
      .mockResolvedValueOnce(jsonResponse({ accepted: 1 }));

    const outcome = await syncExtension();

    expect(outcome).toBe("synced");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const first = fetchMock.mock.calls[0]!;
    expect(String(first[0])).toBe(
      "https://pond.test/api/boards/sync-account/records?sinceSeq=0",
    );
    expect(new Headers((first[1] as RequestInit).headers).get("authorization")).toBe(
      "Bearer device-token",
    );
    expect((first[1] as RequestInit).credentials).toBe("omit");
    const target = resolveTarget(await getSettings());
    expect(await target.store.metaGet("lastPulledSeq")).toBe(3);
    expect((await target.store.all()).every((pin) => pin.dirty === 0)).toBe(true);
    expect(await readSyncState()).toMatchObject({ state: "idle", outcome: "synced" });
    expect((await readSyncState()).lastSyncedAt).toEqual(expect.any(Number));
  });

  it("marks the account revoked when the server rejects the device token", async () => {
    await connectAccount("sync-unauthorized");
    await seal("sync-unauthorized");
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: "unauthorized" }, 401));

    const outcome = await syncExtension();

    expect(outcome).toBe("revoked");
    expect((await getSettings()).account?.status).toBe("revoked");
    expect(await readSyncState()).toMatchObject({ state: "idle", outcome: "revoked" });
  });
});

describe("sync error recovery", () => {
  it("resets the cursor to minSeq and retries a min-seq sync once", async () => {
    await connectAccount("sync-minseq");
    await seal("sync-minseq");
    const target = resolveTarget(await getSettings());
    await target.store.metaSet("lastPulledSeq", 5);
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ error: "min-seq", minSeq: 12 }, 409))
      .mockResolvedValueOnce(jsonResponse({ records: [], seq: 12 }));

    const outcome = await syncExtension();

    expect(outcome).toBe("synced");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0]![0])).toContain("sinceSeq=5");
    expect(String(fetchMock.mock.calls[1]![0])).toContain("sinceSeq=12");
    expect(await target.store.metaGet("lastPulledSeq")).toBe(12);
    expect(await readSyncState()).toMatchObject({ state: "idle", outcome: "synced" });
    expect((await readSyncState()).lastSyncedAt).toEqual(expect.any(Number));
  });

  it("does not retry min-seq forever and records an error state", async () => {
    await connectAccount("sync-minseq-twice");
    await seal("sync-minseq-twice");
    const target = resolveTarget(await getSettings());
    await target.store.metaSet("lastPulledSeq", 2);
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ error: "min-seq", minSeq: 4 }, 409))
      .mockResolvedValueOnce(jsonResponse({ error: "min-seq", minSeq: 6 }, 409));

    await expect(syncExtension()).rejects.toThrow(/min-seq/);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(await target.store.metaGet("lastPulledSeq")).toBe(4);
    const state = await readSyncState();
    expect(state.state).toBe("error");
    expect(state.error).toBeTruthy();
  });

  it("turns a quota failure into a clear message and error state", async () => {
    await connectAccount("sync-quota");
    await seal("sync-quota");
    await seedReadyPin("https://example.com/quota", 1);
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ records: [], seq: 0 }))
      .mockResolvedValueOnce(jsonResponse({ error: "quota exceeded" }, 507));

    await expect(syncExtension()).rejects.toThrow(
      "Your synced pond is full. Free space in your pond settings to keep syncing.",
    );
    const state = await readSyncState();
    expect(state.state).toBe("error");
    expect(state.error).toBe(
      "Your synced pond is full. Free space in your pond settings to keep syncing.",
    );
  });

  it("deduplicates concurrent sync calls into one in-flight run", async () => {
    await connectAccount("sync-concurrent");
    await seal("sync-concurrent");
    fetchMock.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      return jsonResponse({ records: [], seq: 1 });
    });

    const first = syncExtension();
    const second = syncExtension();
    expect(first).toBe(second);
    await expect(first).resolves.toBe("synced");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
