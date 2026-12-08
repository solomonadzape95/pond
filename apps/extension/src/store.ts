import {
  createKeyring,
  createPinboardDb,
  createPondStore,
  LEGACY_POND_ID,
  parseSyncCode,
  type PondPinStore,
} from "@pinboard/core";
import {
  accountPondId,
  getSettings,
  legacyPondId,
  type ExtensionSettings,
} from "./settings";

/** Same database name as the pre-pond extension, so existing drops are kept. */
export const db = createPinboardDb("pinboard-extension");
export const keyring = createKeyring("pinboard-extension-keyring");

export type CaptureTarget =
  | { kind: "account"; store: PondPinStore; boardId: string; idScope: string }
  | { kind: "legacy"; store: PondPinStore; boardId: string; idScope: string; syncCode: string }
  | { kind: "local"; store: PondPinStore; idScope: string };

const legacyBoardOf = (syncCode: string): string | null => {
  if (!syncCode.trim()) return null;
  try {
    return parseSyncCode(syncCode).boardId;
  } catch {
    return null;
  }
};

/**
 * Where a capture goes. Local first: with nothing connected, drops stay in the
 * device-only pond. An account connection wins over a legacy sync code. Each
 * target has its own pond-scoped store, so switching never clears another.
 */
export const resolveTarget = (settings: ExtensionSettings): CaptureTarget => {
  if (settings.account) {
    const { boardId, pondId } = settings.account;
    return { kind: "account", store: createPondStore(db, pondId), boardId, idScope: boardId };
  }
  const legacyBoard = legacyBoardOf(settings.syncCode);
  if (legacyBoard) {
    return {
      kind: "legacy",
      store: createPondStore(db, legacyPondId(legacyBoard)),
      boardId: legacyBoard,
      idScope: legacyBoard,
      syncCode: settings.syncCode,
    };
  }
  return {
    kind: "local",
    store: createPondStore(db, settings.localPondId),
    idScope: settings.localPondId,
  };
};

export const localStore = (settings: ExtensionSettings): PondPinStore =>
  createPondStore(db, settings.localPondId);

export const accountStore = (boardId: string): PondPinStore =>
  createPondStore(db, accountPondId(boardId));

const MIGRATION_KEY = "pinboard.migrations";
const PONDS_V1 = "ponds-v1";
let migration: Promise<void> | null = null;

/**
 * One-time move of pre-pond drops (stamped `legacy` by the core DB upgrade)
 * into a scoped pond. Drops that belong to the current sync code go to that
 * legacy pond, with the sync cursor; everything else goes to the local pond.
 * Nothing is deleted.
 */
const migrate = async (): Promise<void> => {
  const stored = await browser.storage.local.get(MIGRATION_KEY);
  const done = (stored[MIGRATION_KEY] as string[] | undefined) ?? [];
  if (done.includes(PONDS_V1)) return;

  const settings = await getSettings();
  const storedBoard = (await db.meta.get("boardId"))?.value as string | undefined;
  const storedSeq = (await db.meta.get("lastPulledSeq"))?.value as number | undefined;
  const codeBoard = legacyBoardOf(settings.syncCode);
  const target =
    storedBoard && codeBoard === storedBoard ? legacyPondId(storedBoard) : settings.localPondId;

  await db.transaction("rw", db.pins, db.meta, async () => {
    await db.pins.where("pondId").equals(LEGACY_POND_ID).modify({ pondId: target });
    if (target !== settings.localPondId && storedBoard) {
      const scoped = createPondStore(db, target);
      await scoped.metaSet("boardId", storedBoard);
      if (typeof storedSeq === "number") await scoped.metaSet("lastPulledSeq", storedSeq);
    }
  });

  await browser.storage.local.set({ [MIGRATION_KEY]: [...done, PONDS_V1] });
};

export const ensureMigrated = (): Promise<void> => {
  migration ??= migrate().catch((cause) => {
    migration = null;
    throw cause;
  });
  return migration;
};
