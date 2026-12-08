import { describe, expect, it } from "vitest";
import {
  activePond,
  archivePond,
  emptyRegistry,
  ensureFirstPond,
  linkPond,
  loadRegistry,
  saveRegistry,
  setActivePond,
  unarchivePond,
  type PondStorage,
} from "./ponds";
import type { Pond, PondRegistry } from "./types";

const pond = (id: string, createdAt = 1): Pond => ({
  id,
  name: id,
  createdAt,
  link: { mode: "local" },
});

const memoryStorage = (initial: PondRegistry | null = null): PondStorage => {
  let registry = initial;
  return {
    read: async () => registry,
    write: async (next) => {
      registry = next;
    },
  };
};

const registryWith = (activePondId: string, ponds: Pond[]): PondRegistry => ({
  version: 1,
  activePondId,
  ponds,
});

describe("pond registry", () => {
  it("starts as a versioned empty registry", () => {
    expect(emptyRegistry()).toEqual({ version: 1, activePondId: "", ponds: [] });
    expect(activePond(emptyRegistry())).toBeUndefined();
    expect(activePond(null)).toBeUndefined();
  });

  it("loads null before the first save and round-trips a registry", async () => {
    const storage = memoryStorage();
    expect(await loadRegistry(storage)).toBeNull();

    const registry = registryWith("a", [pond("a")]);
    await saveRegistry(storage, registry);
    expect(await loadRegistry(storage)).toEqual(registry);
  });

  it("rejects unsupported registry versions", async () => {
    const storage = memoryStorage({
      version: 2,
      activePondId: "",
      ponds: [],
    } as unknown as PondRegistry);
    await expect(loadRegistry(storage)).rejects.toThrow("Unsupported pond registry version");
  });

  it("creates the first pond only when the registry has none", async () => {
    const storage = memoryStorage();
    expect(await ensureFirstPond(storage, pond("first"))).toEqual(
      registryWith("first", [pond("first")]),
    );

    const existing = await ensureFirstPond(storage, pond("second"));
    expect(existing.activePondId).toBe("first");
    expect(existing.ponds.map((item) => item.id)).toEqual(["first"]);
  });

  it("switches the active pond and rejects unknown or archived ponds", () => {
    const registry = registryWith("a", [pond("a"), pond("b"), { ...pond("c"), archivedAt: 5 }]);

    const switched = setActivePond(registry, "b");
    expect(switched.activePondId).toBe("b");
    expect(registry.activePondId).toBe("a");
    expect(() => setActivePond(registry, "missing")).toThrow("Unknown pond");
    expect(() => setActivePond(registry, "c")).toThrow("Cannot activate an archived pond");
  });

  it("links a pond in place without changing its id or the active pond", () => {
    const registry = registryWith("a", [pond("a"), pond("b")]);

    const linked = linkPond(registry, "a", { mode: "synced", boardId: "board-1" });
    expect(linked.ponds[0]).toEqual({
      ...pond("a"),
      link: { mode: "synced", boardId: "board-1" },
    });
    expect(linked.activePondId).toBe("a");
    expect(registry.ponds[0].link).toEqual({ mode: "local" });
    expect(linkPond(linked, "a", { mode: "synced", boardId: "board-1" })).toBe(linked);

    expect(() => linkPond(registry, "missing", { mode: "local" })).toThrow("Unknown pond");
    expect(() => linkPond(registry, "a", { mode: "synced", boardId: " " })).toThrow(
      "requires a board id",
    );
  });

  it("archives idempotently and moves the active pointer to a remaining pond", () => {
    const registry = registryWith("a", [pond("a"), pond("b")]);

    const archived = archivePond(registry, "a", 10);
    expect(archived.ponds[0].archivedAt).toBe(10);
    expect(archived.activePondId).toBe("b");
    expect(activePond(archived)?.id).toBe("b");
    expect(archivePond(archived, "a", 20)).toBe(archived);

    const allArchived = archivePond(archived, "b", 30);
    expect(allArchived.activePondId).toBe("");
    expect(activePond(allArchived)).toBeUndefined();
  });

  it("throws when archiving an unknown pond", () => {
    expect(() => archivePond(registryWith("a", [pond("a")]), "missing")).toThrow("Unknown pond");
  });

  it("unarchives without changing a valid active pond", () => {
    const registry = registryWith("a", [pond("a"), { ...pond("b"), archivedAt: 5 }]);

    const restored = unarchivePond(registry, "b", 10);
    expect(restored.activePondId).toBe("a");
    expect(restored.ponds[1].archivedAt).toBeUndefined();
    expect("archivedAt" in restored.ponds[1]).toBe(false);
    expect(unarchivePond(restored, "b")).toBe(restored);
  });

  it("activates an unarchived pond when no pond is active", () => {
    const registry = registryWith("", [
      { ...pond("a"), archivedAt: 1 },
      { ...pond("b"), archivedAt: 2 },
    ]);

    const restored = unarchivePond(registry, "b", 20);
    expect(restored.activePondId).toBe("b");
    expect(activePond(restored)?.id).toBe("b");
  });

  it("throws when unarchiving an unknown pond", () => {
    expect(() => unarchivePond(registryWith("a", [pond("a")]), "missing")).toThrow("Unknown pond");
  });
});
