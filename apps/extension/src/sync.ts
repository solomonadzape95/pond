import {
  deriveEncryptionKey,
  enrichPin,
  isSyncClientError,
  restoreBoardIdentity,
  syncStore,
  type PondPinStore,
} from "@pinboard/core";
import { accountDek, markRevoked } from "./account";
import { SYNC_STATE_KEY, type SyncStateSnapshot } from "./messages";
import { getSettings } from "./settings";
import { db, ensureMigrated, resolveTarget, type CaptureTarget } from "./store";

export type SyncOutcome = "synced" | "local" | "locked" | "revoked";

const QUOTA_MESSAGE =
  "Your synced pond is full. Free space in your pond settings to keep syncing.";

const messageOf = (cause: unknown, fallback = "Sync failed."): string =>
  cause instanceof Error && cause.message ? cause.message : fallback;

export const readSyncState = async (): Promise<SyncStateSnapshot> => {
  try {
    const stored = await browser.storage.local.get(SYNC_STATE_KEY);
    const state = stored[SYNC_STATE_KEY] as SyncStateSnapshot | undefined;
    if (
      !state ||
      typeof state !== "object" ||
      (state.state !== "idle" && state.state !== "syncing" && state.state !== "error")
    ) {
      return { state: "idle" };
    }
    return state;
  } catch {
    return { state: "idle" };
  }
};

const writeSyncState = async (snapshot: SyncStateSnapshot): Promise<void> => {
  try {
    await browser.storage.local.set({ [SYNC_STATE_KEY]: snapshot });
  } catch {
    // State is advisory; a storage hiccup must not break the sync itself.
  }
};

let cacheInvalidator: (() => void) | null = null;

/**
 * Lets the search layer invalidate its in-memory index whenever a sync pulls
 * or enriches records. Optional so sync keeps working without the UI layer.
 */
export const setSyncCacheInvalidator = (hook: (() => void) | null): void => {
  cacheInvalidator = hook;
};

const invalidate = (): void => {
  try {
    cacheInvalidator?.();
  } catch {
    // Cache invalidation is best-effort.
  }
};

const enrichPending = async (store: PondPinStore): Promise<number> => {
  const pending = await db.pins
    .where("pondId")
    .equals(store.pondId)
    .filter(
      (pin) => !pin.deleted && (pin.status !== "ready" || !pin.embedding?.length),
    )
    .toArray();
  if (!pending.length) return 0;
  await store.bulkPut(pending.map(enrichPin));
  return pending.length;
};

const syncWithRetry = async (
  target: CaptureTarget,
  identityOrAuth: Parameters<typeof syncStore>[1],
  webUrl: string,
  encryptionKey?: CryptoKey,
): Promise<void> => {
  let attempt = 0;
  while (true) {
    try {
      await syncStore(target.store, identityOrAuth, webUrl, encryptionKey);
      invalidate();
      return;
    } catch (cause) {
      // Remote records may have been merged before the failure; refresh the
      // cached index regardless of whether the retry succeeds.
      invalidate();
      if (isSyncClientError(cause)) {
        if (cause.code === "min-seq" && attempt === 0) {
          attempt += 1;
          await target.store.metaSet("lastPulledSeq", cause.minSeq ?? 0);
          continue;
        }
        if (cause.quotaExceeded) throw new Error(QUOTA_MESSAGE);
      }
      throw cause;
    }
  }
};

let active: Promise<SyncOutcome> | null = null;

const run = async (): Promise<SyncOutcome> => {
  const prev = await readSyncState();
  await writeSyncState({
    state: "syncing",
    ...(prev.lastSyncedAt ? { lastSyncedAt: prev.lastSyncedAt } : {}),
  });
  const finish = async (outcome: SyncOutcome): Promise<SyncOutcome> => {
    const lastSyncedAt = outcome === "synced" ? Date.now() : prev.lastSyncedAt;
    await writeSyncState({
      state: "idle",
      ...(lastSyncedAt ? { lastSyncedAt } : {}),
      outcome,
    });
    return outcome;
  };
  try {
    await ensureMigrated();
    const settings = await getSettings();
    const target = resolveTarget(settings);

    // Local first: a device-only pond never talks to the server.
    if (target.kind === "local") {
      if (await enrichPending(target.store)) invalidate();
      return await finish("local");
    }

    if (target.kind === "legacy") {
      if (await enrichPending(target.store)) invalidate();
      const identity = await restoreBoardIdentity(target.syncCode);
      try {
        await syncWithRetry(target, identity, settings.webUrl);
      } catch (cause) {
        if (
          isSyncClientError(cause) &&
          (cause.code === "unauthorized" || cause.code === "forbidden")
        ) {
          throw new Error(
            "This sync code no longer works. If the pond moved into an account, connect the extension instead.",
          );
        }
        throw cause;
      }
      return await finish("synced");
    }

    const connection = settings.account!;
    if (await enrichPending(target.store)) invalidate();
    if (connection.status === "revoked") return await finish("revoked");
    const dek = await accountDek(connection);
    if (!dek) return await finish("locked");

    const encryptionKey = await deriveEncryptionKey(dek, target.boardId);
    try {
      await syncWithRetry(
        target,
        { mode: "device", boardId: target.boardId, deviceToken: connection.deviceToken },
        settings.webUrl,
        encryptionKey,
      );
    } catch (cause) {
      if (
        isSyncClientError(cause) &&
        (cause.code === "unauthorized" || cause.code === "revoked" || cause.code === "forbidden")
      ) {
        await markRevoked();
        return await finish("revoked");
      }
      throw cause;
    }
    return await finish("synced");
  } catch (cause) {
    await writeSyncState({
      state: "error",
      ...(prev.lastSyncedAt ? { lastSyncedAt: prev.lastSyncedAt } : {}),
      error: messageOf(cause),
    });
    throw cause;
  }
};

/** Runs one sync at a time; concurrent callers share the in-flight run. */
export const syncExtension = (): Promise<SyncOutcome> => {
  if (active) return active;
  active = run().finally(() => {
    active = null;
  });
  return active;
};
