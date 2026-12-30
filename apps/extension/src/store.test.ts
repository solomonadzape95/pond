import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import type { ExtensionSettings } from "@/src/settings";
import type { LocalPin } from "@pinboard/core";

const storage = new Map<string, unknown>();

const createBrowser = () => ({
  storage: {
    local: {
      get: async (keys: string | string[] | Record<string, unknown>) => {
        const out: Record<string, unknown> = {};
        const list =
          typeof keys === "string" ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
        for (const key of list) {
          if (storage.has(key)) out[key] = structuredClone(storage.get(key));
          else if (!Array.isArray(keys) && typeof keys !== "string") out[key] = keys[key];
        }
        return out;
      },
      set: async (values: Record<string, unknown>) => {
        for (const [key, value] of Object.entries(values)) storage.set(key, structuredClone(value));
      },
      remove: async (keys: string | string[]) => {
        for (const key of Array.isArray(keys) ? keys : [keys]) storage.delete(key);
      },
    },
    onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
  },
});

const resetIndexedDb = () => {
  Object.defineProperty(globalThis, "indexedDB", {
    value: new IDBFactory(),
    configurable: true,
    writable: true,
  });
};

const pin = (overrides: Partial<LocalPin> = {}): LocalPin => ({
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
  updatedAt: 10,
  dirty: 1,
  ...overrides,
});

beforeEach(() => {
  storage.clear();
  resetIndexedDb();
  vi.resetModules();
  vi.stubGlobal("browser", createBrowser());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const baseSettings = (overrides: Partial<ExtensionSettings> = {}): ExtensionSettings => ({
  webUrl: "https://pond.test",
  syncCode: "",
  localPondId: "local:test",
  autoTagRules: "",
  account: null,
  ...overrides,
});

const accountConnection = {
  boardId: "acct-board-1",
  deviceToken: "token",
  deviceId: "device",
  label: "test",
  pondId: "account:acct-board-1",
  connectedAt: 1,
  status: "ok" as const,
};

const VALID_SYNC_CODE = "pinboard://board-1234.syncsecret-1234567890";

describe("resolveTarget", () => {
  it("prefers account over legacy over local", async () => {
    const { resolveTarget } = await import("@/src/store");

    const account = resolveTarget(
      baseSettings({ syncCode: VALID_SYNC_CODE, account: accountConnection }),
    );
    expect(account.kind).toBe("account");
    if (account.kind !== "account") throw new Error("expected account target");
    expect(account.boardId).toBe("acct-board-1");
    expect(account.idScope).toBe("acct-board-1");
    expect(account.store.pondId).toBe("account:acct-board-1");
    expect(account.store.metaScoped).toBe(true);

    const legacy = resolveTarget(baseSettings({ syncCode: VALID_SYNC_CODE }));
    expect(legacy.kind).toBe("legacy");
    if (legacy.kind !== "legacy") throw new Error("expected legacy target");
    expect(legacy.boardId).toBe("board-1234");
    expect(legacy.idScope).toBe("board-1234");
    expect(legacy.syncCode).toBe(VALID_SYNC_CODE);
    expect(legacy.store.pondId).toBe("legacy:board-1234");

    const local = resolveTarget(baseSettings({ syncCode: "not a sync code" }));
    expect(local.kind).toBe("local");
    expect(local.store.pondId).toBe("local:test");
    expect(local.idScope).toBe("local:test");
  });

  it("exposes scoped local/account store helpers", async () => {
    const { accountStore, localStore } = await import("@/src/store");
    expect(localStore(baseSettings()).pondId).toBe("local:test");
    expect(accountStore("acct-board-1").pondId).toBe("account:acct-board-1");
  });
});

describe("ponds-v1 migration", () => {
  it("moves legacy pins to the legacy pond and copies board meta when the sync code matches", async () => {
    await browser.storage.local.set({
      "pinboard.settings": {
        webUrl: "https://pond.test",
        syncCode: VALID_SYNC_CODE,
        localPondId: "local:test",
        account: null,
      },
    });
    const { db, ensureMigrated } = await import("@/src/store");
    await db.pins.put(pin({ id: "legacy-1", pondId: "legacy" }));
    await db.pins.put(pin({ id: "local-1", pondId: "local:test" }));
    await db.meta.put({ key: "boardId", value: "board-1234" });
    await db.meta.put({ key: "lastPulledSeq", value: 42 });

    await ensureMigrated();

    const moved = await db.pins.get("legacy-1");
    expect(moved?.pondId).toBe("legacy:board-1234");
    expect((await db.pins.get("local-1"))?.pondId).toBe("local:test");
    expect((await db.meta.get("pond:legacy:board-1234:boardId"))?.value).toBe("board-1234");
    expect((await db.meta.get("pond:legacy:board-1234:lastPulledSeq"))?.value).toBe(42);
    const migrations = (await browser.storage.local.get("pinboard.migrations"))[
      "pinboard.migrations"
    ] as string[];
    expect(migrations).toContain("ponds-v1");
    await db.close();
  });

  it("moves legacy pins to the local pond when no matching board is stored", async () => {
    await browser.storage.local.set({
      "pinboard.settings": {
        webUrl: "https://pond.test",
        syncCode: "",
        localPondId: "local:test",
        account: null,
      },
    });
    const { db, ensureMigrated } = await import("@/src/store");
    await db.pins.put(pin({ id: "legacy-2", pondId: "legacy" }));
    await db.meta.put({ key: "boardId", value: "other-board" });
    await db.meta.put({ key: "lastPulledSeq", value: 9 });

    await ensureMigrated();

    expect((await db.pins.get("legacy-2"))?.pondId).toBe("local:test");
    expect(await db.meta.get("pond:legacy:other-board:boardId")).toBeUndefined();
    const migrations = (await browser.storage.local.get("pinboard.migrations"))[
      "pinboard.migrations"
    ] as string[];
    expect(migrations).toContain("ponds-v1");
    await db.close();
  });

  it("moves legacy pins to the local pond when the stored board does not match the current sync code", async () => {
    await browser.storage.local.set({
      "pinboard.settings": {
        webUrl: "https://pond.test",
        syncCode: VALID_SYNC_CODE,
        localPondId: "local:test",
        account: null,
      },
    });
    const { db, ensureMigrated } = await import("@/src/store");
    await db.pins.put(pin({ id: "legacy-3", pondId: "legacy" }));
    await db.meta.put({ key: "boardId", value: "different-board" });

    await ensureMigrated();

    expect((await db.pins.get("legacy-3"))?.pondId).toBe("local:test");
    await db.close();
  });
});
