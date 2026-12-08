import {
  deriveEncryptionKey,
  enrichPins,
  isSyncClientError,
  restoreBoardIdentity,
  syncStore,
} from "@pinboard/core";
import { accountDek, markRevoked } from "./account";
import { getSettings } from "./settings";
import { ensureMigrated, resolveTarget } from "./store";

export type SyncOutcome = "synced" | "local" | "locked" | "revoked";

let active: Promise<SyncOutcome> | null = null;

const run = async (): Promise<SyncOutcome> => {
  await ensureMigrated();
  const settings = await getSettings();
  const target = resolveTarget(settings);

  // Local first: a device-only pond never talks to the server.
  if (target.kind === "local") {
    await enrichPins(target.store);
    return "local";
  }

  if (target.kind === "legacy") {
    const identity = await restoreBoardIdentity(target.syncCode);
    await enrichPins(target.store);
    try {
      await syncStore(target.store, identity, settings.webUrl);
    } catch (cause) {
      if (isSyncClientError(cause) && (cause.code === "unauthorized" || cause.code === "forbidden")) {
        throw new Error(
          "This sync code no longer works. If the pond moved into an account, connect the extension instead.",
        );
      }
      throw cause;
    }
    return "synced";
  }

  const connection = settings.account!;
  await enrichPins(target.store);
  if (connection.status === "revoked") return "revoked";
  const dek = await accountDek(connection);
  if (!dek) return "locked";

  const encryptionKey = await deriveEncryptionKey(dek, target.boardId);
  try {
    await syncStore(
      target.store,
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
      return "revoked";
    }
    throw cause;
  }
  return "synced";
};

/** Runs one sync at a time; concurrent callers share the in-flight run. */
export const syncExtension = (): Promise<SyncOutcome> => {
  if (active) return active;
  active = run().finally(() => {
    active = null;
  });
  return active;
};
