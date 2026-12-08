import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { activePond, type PondRegistry } from "@pinboard/core";
import {
  LEGACY_SYNC_CODE_KEY,
  REGISTRY_STORAGE_KEY,
  archive,
  createLocalPond,
  ensureLocalPond,
  loadOrNull,
  readRegistry,
  setActive,
  unarchive,
  writeRegistry,
} from "./pond-registry";

class MemoryStorage {
  private readonly values = new Map<string, string>();

  get length(): number {
    return this.values.size;
  }

  clear(): void {
    this.values.clear();
  }

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  key(index: number): string | null {
    return [...this.values.keys()][index] ?? null;
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

const LEGACY_CODE = "pinboard://board1234.secret1234567890abcdef";

let storage: MemoryStorage;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_700_000_000_000);
  storage = new MemoryStorage();
  vi.stubGlobal("localStorage", storage);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const storedRegistry = (): PondRegistry => {
  const raw = storage.getItem(REGISTRY_STORAGE_KEY);
  if (!raw) throw new Error("no stored registry");
  return JSON.parse(raw) as PondRegistry;
};

describe("readRegistry", () => {
  it("returns null when nothing is stored", async () => {
    await expect(readRegistry()).resolves.toBeNull();
  });

  it("returns the stored registry", async () => {
    const registry: PondRegistry = {
      version: 1,
      activePondId: "pond-1",
      ponds: [{ id: "pond-1", name: "One", createdAt: 1, link: { mode: "local" } }],
    };
    await writeRegistry(registry);
    await expect(readRegistry()).resolves.toEqual(registry);
  });
});

describe("legacy migration", () => {
  it("creates one synced pond and keeps the legacy sync code", async () => {
    storage.setItem(LEGACY_SYNC_CODE_KEY, LEGACY_CODE);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const registry = await loadOrNull();

    expect(registry).not.toBeNull();
    expect(registry?.ponds).toHaveLength(1);
    const pond = registry?.ponds[0];
    expect(pond?.link).toEqual({ mode: "synced", boardId: "board1234" });
    expect(pond?.name).toBe("Synced pond");
    expect(pond?.createdAt).toBe(1_700_000_000_000);
    expect(pond?.id).toBe("legacy");
    expect(registry?.activePondId).toBe(pond?.id);
    expect(storage.getItem(LEGACY_SYNC_CODE_KEY)).toBe(LEGACY_CODE);
    expect(storedRegistry()).toEqual(registry);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("ignores a malformed sync code without writing a registry", async () => {
    storage.setItem(LEGACY_SYNC_CODE_KEY, "not-a-code");
    await expect(loadOrNull()).resolves.toBeNull();
    expect(storage.getItem(REGISTRY_STORAGE_KEY)).toBeNull();
  });

  it("never overwrites an existing registry", async () => {
    await ensureLocalPond("Existing");
    storage.setItem(LEGACY_SYNC_CODE_KEY, LEGACY_CODE);

    const registry = await loadOrNull();

    expect(registry?.ponds).toHaveLength(1);
    expect(registry?.ponds[0]?.link).toEqual({ mode: "local" });
  });
});

describe("local ponds", () => {
  it("ensureLocalPond creates a default pond once and then returns it unchanged", async () => {
    const first = await ensureLocalPond();
    const second = await ensureLocalPond("Another");

    expect(first.ponds).toHaveLength(1);
    expect(first.ponds[0]?.name).toBe("My pond");
    expect(first.ponds[0]?.link).toEqual({ mode: "local" });
    expect(first.activePondId).toBe(first.ponds[0]?.id);
    expect(second).toEqual(first);
  });

  it("trims explicit names and falls back to the default for blanks", async () => {
    const trimmed = await ensureLocalPond("  Focus  ");
    expect(trimmed.ponds[0]?.name).toBe("Focus");

    vi.unstubAllGlobals();
    storage = new MemoryStorage();
    vi.stubGlobal("localStorage", storage);
    const blank = await ensureLocalPond("   ");
    expect(blank.ponds[0]?.name).toBe("My pond");
  });

  it("createLocalPond appends a second pond, makes it active, and keeps ids stable", async () => {
    const first = await ensureLocalPond("First");
    const firstId = first.ponds[0]?.id;

    vi.setSystemTime(1_700_000_001_000);
    const second = await createLocalPond("Second");

    expect(second.ponds).toHaveLength(2);
    expect(second.ponds[0]?.id).toBe(firstId);
    expect(second.ponds[1]?.name).toBe("Second");
    expect(second.ponds[1]?.id).not.toBe(firstId);
    expect(second.activePondId).toBe(second.ponds[1]?.id);
    expect(second.ponds[1]?.createdAt).toBe(1_700_000_001_000);
    expect(activePond(second)?.name).toBe("Second");
  });

  it("rejects unknown or archived activation", async () => {
    const registry = await ensureLocalPond("One");
    await createLocalPond("Two");

    await expect(setActive("missing")).rejects.toThrow("Unknown pond");
    await archive(registry.ponds[0]!.id);
    await expect(setActive(registry.ponds[0]!.id)).rejects.toThrow("archived");
  });
});

describe("archive and unarchive", () => {
  it("moves active to the first remaining pond and clears it when all are archived", async () => {
    const one = await ensureLocalPond("One");
    const two = await createLocalPond("Two");
    const oneId = one.ponds[0]!.id;
    const twoId = two.ponds[1]!.id;

    const archivedOne = await archive(oneId);
    expect(archivedOne.activePondId).toBe(twoId);
    expect(archivedOne.ponds.find((pond) => pond.id === oneId)?.archivedAt).toBe(
      1_700_000_000_000,
    );

    const archivedAll = await archive(twoId);
    expect(archivedAll.activePondId).toBe("");
    expect(activePond(archivedAll)).toBeUndefined();

    const restored = await unarchive(oneId);
    expect(restored.activePondId).toBe(oneId);
    expect(restored.ponds.find((pond) => pond.id === oneId)?.archivedAt).toBeUndefined();
  });

  it("is idempotent for archive and a no-op for a pond that is not archived", async () => {
    const one = await ensureLocalPond("One");
    const id = one.ponds[0]!.id;

    const archived = await archive(id);
    const again = await archive(id);
    expect(again).toEqual(archived);

    const unarchived = await unarchive(id);
    const noop = await unarchive(id);
    expect(noop).toEqual(unarchived);
  });
});

describe("storage failures", () => {
  it("propagates write failures instead of silently losing the registry", async () => {
    vi.stubGlobal("localStorage", {
      getItem: () => null,
      setItem: () => {
        throw new Error("quota exceeded");
      },
    });

    await expect(ensureLocalPond()).rejects.toThrow("quota exceeded");
  });
});
