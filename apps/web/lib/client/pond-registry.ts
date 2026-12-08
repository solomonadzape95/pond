import {
  archivePond,
  emptyRegistry,
  ensureFirstPond,
  LEGACY_POND_ID,
  loadRegistry,
  parseSyncCode,
  saveRegistry,
  setActivePond,
  unarchivePond,
  type Pond,
  type PondRegistry,
  type PondStorage,
} from "@pinboard/core";

/**
 * Browser registry adapter. Pins live in pond-scoped databases; this module
 * only stores the small `PondRegistry` document and never touches pin data.
 */

export const REGISTRY_STORAGE_KEY = "pinboard.ponds";
export const LEGACY_SYNC_CODE_KEY = "pinboard.syncCode";
export const DEFAULT_LOCAL_POND_NAME = "My pond";
export const LEGACY_SYNCED_POND_NAME = "Synced pond";

const storageOrNull = (): Storage | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};

const readRaw = (): string | null => {
  const storage = storageOrNull();
  if (!storage) return null;
  try {
    return storage.getItem(REGISTRY_STORAGE_KEY);
  } catch {
    return null;
  }
};

export const pondStorage: PondStorage = {
  read: async () => {
    const raw = readRaw();
    return raw === null ? null : (JSON.parse(raw) as PondRegistry);
  },
  write: async (registry) => {
    const storage = storageOrNull();
    if (!storage) throw new Error("Local storage is unavailable.");
    storage.setItem(REGISTRY_STORAGE_KEY, JSON.stringify(registry));
  },
};

const readLegacySyncCode = (): string | null => {
  const storage = storageOrNull();
  if (!storage) return null;
  try {
    return storage.getItem(LEGACY_SYNC_CODE_KEY);
  } catch {
    return null;
  }
};

/** Reads and validates the registry, or returns null when none was written. */
export const readRegistry = async (): Promise<PondRegistry | null> => {
  if (readRaw() === null) return null;
  return loadRegistry(pondStorage);
};

/** Persists a registry. Throws when localStorage is unavailable or full. */
export const writeRegistry = async (registry: PondRegistry): Promise<void> => {
  await saveRegistry(pondStorage, registry);
};

const localPond = (name: string): Pond => ({
  id: globalThis.crypto.randomUUID(),
  name: name.trim() || DEFAULT_LOCAL_POND_NAME,
  createdAt: Date.now(),
  link: { mode: "local" },
});

/**
 * Creates a `Pond` for an existing legacy sync code and persists it as a
 * synced entry. The server is never contacted and the legacy sync-code key is
 * left in place so the old client can keep working.
 *
 * Returns null when a registry already exists, no code is stored, or the code
 * is malformed. Call `loadOrNull` for the normal boot path.
 */
export const migrateLegacySyncCode = async (): Promise<PondRegistry | null> => {
  if (readRaw() !== null) return null;

  const code = readLegacySyncCode();
  if (!code) return null;

  let boardId: string;
  try {
    ({ boardId } = parseSyncCode(code));
  } catch {
    return null;
  }

  const pond: Pond = {
    // The pre-registry database already stores its rows under `legacy`.
    // Reusing that id keeps existing pins visible after migration.
    id: LEGACY_POND_ID,
    name: LEGACY_SYNCED_POND_NAME,
    createdAt: Date.now(),
    link: { mode: "synced", boardId },
  };
  const registry: PondRegistry = {
    version: 1,
    activePondId: pond.id,
    ponds: [pond],
  };
  await writeRegistry(registry);
  return registry;
};

/**
 * Boot-time registry load. Migrates a legacy sync code only when no registry
 * exists yet; an existing registry always wins and is never rewritten.
 */
export const loadOrNull = async (): Promise<PondRegistry | null> => {
  const registry = await readRegistry();
  if (registry) return registry;
  if (readRaw() !== null) return null;
  return migrateLegacySyncCode();
};

/**
 * Adds a new local pond and makes it active. Unlike `ensureLocalPond`, this
 * always creates a pond when the caller explicitly asked for one.
 */
export const createLocalPond = async (
  name = DEFAULT_LOCAL_POND_NAME,
): Promise<PondRegistry> => {
  const registry = (await loadOrNull()) ?? emptyRegistry();
  const pond = localPond(name);
  const next: PondRegistry = {
    ...registry,
    activePondId: pond.id,
    ponds: [...registry.ponds, pond],
  };
  await writeRegistry(next);
  return next;
};

/**
 * Returns the existing registry untouched when it has any pond. Otherwise
 * writes a first local pond, so a returning account-only user is never given
 * an unexpected extra pond.
 */
export const ensureLocalPond = async (
  name = DEFAULT_LOCAL_POND_NAME,
): Promise<PondRegistry> => {
  const registry = await loadOrNull();
  if (registry && registry.ponds.length > 0) return registry;
  return ensureFirstPond(pondStorage, localPond(name));
};

const requireRegistry = async (): Promise<PondRegistry> => {
  const registry = await loadOrNull();
  if (!registry) throw new Error("No pond registry is stored.");
  return registry;
};

/** Activates a non-archived pond. Throws for unknown or archived ponds. */
export const setActive = async (pondId: string): Promise<PondRegistry> => {
  const next = setActivePond(await requireRegistry(), pondId);
  await writeRegistry(next);
  return next;
};

/**
 * Archives a pond. If it was active, the first remaining pond becomes active;
 * archiving every pond leaves `activePondId` as `""`.
 */
export const archive = async (pondId: string): Promise<PondRegistry> => {
  const next = archivePond(await requireRegistry(), pondId);
  await writeRegistry(next);
  return next;
};

/** Clears an archive and activates the pond only when none is active. */
export const unarchive = async (pondId: string): Promise<PondRegistry> => {
  const next = unarchivePond(await requireRegistry(), pondId);
  await writeRegistry(next);
  return next;
};
