import type { Pond, PondLink, PondRegistry } from "./types";

/**
 * Persistence boundary for the pond registry. The web app and extension
 * provide their own adapters; this module never imports browser storage.
 */
export type PondStorage = {
  read: () => Promise<PondRegistry | null>;
  write: (registry: PondRegistry) => Promise<void>;
};

export const REGISTRY_VERSION = 1 as const;

/** An empty registry. `activePondId: ""` means no pond is active yet. */
export const emptyRegistry = (): PondRegistry => ({
  version: REGISTRY_VERSION,
  activePondId: "",
  ponds: [],
});

/** Returns the stored registry, or `null` when none has been written yet. */
export const loadRegistry = async (adapter: PondStorage): Promise<PondRegistry | null> => {
  const registry = await adapter.read();
  if (!registry) return null;
  if (registry.version !== REGISTRY_VERSION) {
    throw new Error(`Unsupported pond registry version: ${String(registry.version)}`);
  }
  return registry;
};

export const saveRegistry = async (
  adapter: PondStorage,
  registry: PondRegistry,
): Promise<void> => {
  await adapter.write(registry);
};

/**
 * Loads the registry and adds `pond` only when no pond exists yet. Existing
 * registries, including ones whose ponds are all archived, are left untouched.
 */
export const ensureFirstPond = async (
  adapter: PondStorage,
  pond: Pond,
): Promise<PondRegistry> => {
  const registry = await loadRegistry(adapter);
  if (registry && registry.ponds.length > 0) return registry;

  const next: PondRegistry = {
    version: REGISTRY_VERSION,
    activePondId: pond.id,
    ponds: [pond],
  };
  await saveRegistry(adapter, next);
  return next;
};

/** Returns a new registry with `pondId` active. Throws for unknown or archived ponds. */
export const setActivePond = (registry: PondRegistry, pondId: string): PondRegistry => {
  const pond = registry.ponds.find((item) => item.id === pondId);
  if (!pond) throw new Error(`Unknown pond: ${pondId}`);
  if (pond.archivedAt) throw new Error(`Cannot activate an archived pond: ${pondId}`);
  if (registry.activePondId === pondId) return registry;
  return { ...registry, activePondId: pondId };
};

/** The active, non-archived pond, if one exists. */
export const activePond = (registry: PondRegistry | null | undefined): Pond | undefined => {
  if (!registry) return undefined;
  const pond = registry.ponds.find((item) => item.id === registry.activePondId);
  return pond && !pond.archivedAt ? pond : undefined;
};

/**
 * Marks a pond archived. Archiving is idempotent. If the active pond is
 * archived, the first remaining pond becomes active; if every pond is
 * archived, `activePondId` becomes `""`.
 */
export const archivePond = (
  registry: PondRegistry,
  pondId: string,
  now = Date.now(),
): PondRegistry => {
  const index = registry.ponds.findIndex((pond) => pond.id === pondId);
  if (index === -1) throw new Error(`Unknown pond: ${pondId}`);

  const pond = registry.ponds[index];
  if (!pond) throw new Error(`Unknown pond: ${pondId}`);
  if (pond.archivedAt) return registry;

  const ponds = registry.ponds.map((pond, i) =>
    i === index ? { ...pond, archivedAt: now } : pond,
  );
  const activePondId =
    registry.activePondId === pondId
      ? (ponds.find((pond) => !pond.archivedAt)?.id ?? "")
      : registry.activePondId;
  return { ...registry, activePondId, ponds };
};

const samePondLink = (a: PondLink, b: PondLink): boolean => {
  if (a.mode === "local") return b.mode === "local";
  return b.mode === "synced" && a.boardId === b.boardId && a.ownerUserId === b.ownerUserId;
};

/**
 * Changes only a pond's link; `Pond.id`, name, timestamps, archive state, and
 * every pin in the pond-scoped store are untouched. Linking or switching ponds
 * therefore cannot clear another pond. Throws for an unknown pond or a synced
 * link without a board id.
 */
export const linkPond = (
  registry: PondRegistry,
  pondId: string,
  link: PondLink,
): PondRegistry => {
  const index = registry.ponds.findIndex((pond) => pond.id === pondId);
  if (index === -1) throw new Error(`Unknown pond: ${pondId}`);
  if (link.mode === "synced" && !link.boardId.trim()) {
    throw new Error("A synced pond link requires a board id");
  }

  const pond = registry.ponds[index];
  if (!pond) throw new Error(`Unknown pond: ${pondId}`);
  if (samePondLink(pond.link, link)) return registry;

  const ponds = registry.ponds.map((item, i) => (i === index ? { ...item, link } : item));
  return { ...registry, ponds };
};

/**
 * Clears a pond's archived timestamp. If no pond is active (empty id or a
 * dangling/archived pointer), the unarchived pond becomes active. `now` is
 * accepted for parity with `archivePond` and is not persisted.
 */
export const unarchivePond = (
  registry: PondRegistry,
  pondId: string,
  _now?: number,
): PondRegistry => {
  const index = registry.ponds.findIndex((pond) => pond.id === pondId);
  if (index === -1) throw new Error(`Unknown pond: ${pondId}`);

  const target = registry.ponds[index];
  if (!target) throw new Error(`Unknown pond: ${pondId}`);
  if (!target.archivedAt) return registry;

  const ponds = registry.ponds.map((pond, i) => {
    if (i !== index) return pond;
    const restored = { ...pond };
    delete restored.archivedAt;
    return restored;
  });
  const activePondId = activePond(registry) ? registry.activePondId : pondId;
  return { ...registry, activePondId, ponds };
};

/**
 * Removes a pond from the registry. Pin data is not touched here; callers
 * delete it separately. If the removed pond was active, the first remaining
 * non-archived pond becomes active, or `""` when none is left.
 */
export const removePond = (registry: PondRegistry, pondId: string): PondRegistry => {
  if (!registry.ponds.some((pond) => pond.id === pondId)) {
    throw new Error(`Unknown pond: ${pondId}`);
  }
  const ponds = registry.ponds.filter((pond) => pond.id !== pondId);
  const activePondId =
    registry.activePondId === pondId
      ? (ponds.find((pond) => !pond.archivedAt)?.id ?? "")
      : registry.activePondId;
  return { ...registry, activePondId, ponds };
};
