import {
  bytesToBase64Url,
  generatePondDek,
  hashAuthToken,
  generateRecoveryCode,
  normalizeRecoveryCode,
  unwrapDekWithRecovery,
  wrapDekWithRecovery,
  type PrfWrapBlob,
  type RecoveryWrapBlob,
} from "@pinboard/core";
import {
  ApiError,
  claimLegacyBoard,
  createPond,
  getAccountPond,
  listPondKeys,
  putPondKeys,
  type AccountPond,
  type PondKey,
} from "./api";
import { forgetDek, sealDek, unsealDek } from "./keyring";

/**
 * Account pond and wrapped-key flow.
 *
 * Two ids are deliberately kept separate:
 * - `boardId` is the server board/crypto salt. Wraps are bound to it.
 * - `localPondId` is the device registry id (`Pond.id`) used by the keyring.
 * They are not interchangeable; pass the registry id to anything that seals or
 * unseals a DEK.
 *
 * Secrets stay client-side. The only key material sent to the server is the
 * opaque `WrapBlob` envelope. The DEK, recovery code, and PRF output are never
 * included in a request body, log line, or error message.
 *
 * Passkey/PRF follow-up (intentionally not wired in this slice):
 * 1. On passkey registration, generate a 32-byte base64url PRF salt and pass it
 *    to `navigator.credentials.create` with the `prf` extension.
 * 2. Read the PRF output, call `wrapDekWithPrf(dek, prfOutput, boardId, {
 *    prfSalt, credentialId })`, and store the returned wrap with `putPondKeys`.
 * 3. On a new device, call `findPrfWraps(boardId)`, choose the wrap for the
 *    asserted credential, evaluate PRF with that wrap's `prfSalt`, call
 *    `unwrapDekWithPrf`, then `sealDek(localPondId, dek)`.
 * 4. Recover with the recovery code when PRF is unavailable or the passkey is
 *    gone. Always create the recovery wrap first; never make passkey the sole
 *    wrapper.
 * 5. Never send the PRF output, DEK, or recovery code to the server.
 */

export type PondFlowErrorCode =
  | "invalid_input"
  | "board_mismatch"
  | "no_recovery_wraps"
  | "invalid_recovery_code";

/** A safe, user-displayable failure. Messages never echo key material. */
export class PondFlowError extends Error {
  constructor(
    readonly code: PondFlowErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "PondFlowError";
  }
}

const requireId = (value: string, label: string): string => {
  if (typeof value !== "string" || !value) {
    throw new PondFlowError("invalid_input", `${label} is required.`);
  }
  return value;
};

/**
 * Returns the signed-in account's pond, creating it when the account has none.
 * A 409 means another tab won the create race, so re-read instead of failing.
 */
export const ensureAccountPond = async (name?: string): Promise<AccountPond> => {
  const existing = await getAccountPond();
  if (existing) return existing;

  try {
    return await createPond(name);
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) {
      const raced = await getAccountPond();
      if (raced) return raced;
    }
    throw error;
  }
};

export type CreatedPondKey = {
  boardId: string;
  localPondId: string;
  /** Base64url pond DEK. Keep it in memory; never persist or transmit it. */
  dek: string;
  /** Show once, then discard. The server only stores the wrap. */
  recoveryCode: string;
  wrap: RecoveryWrapBlob;
  /** False when this device could not remember the DEK; warn the user. */
  sealed: boolean;
};

/**
 * Creates a new pond DEK, stores a recovery wrap server-side, and seals the DEK
 * on this device under `localPondId`. `localPondId` must be the registry
 * `Pond.id`, not another copy of `boardId`.
 *
 * Call this once when a synced pond is created. Re-minting a DEK for an
 * existing pond would replace the recovery wrap and lock out devices that
 * still hold the old key.
 */
export const createPondKey = async (
  boardId: string,
  localPondId: string,
): Promise<CreatedPondKey> => {
  requireId(boardId, "Board id");
  requireId(localPondId, "Local pond id");

  const dek = generatePondDek();
  const recoveryCode = generateRecoveryCode();
  const wrap = await wrapDekWithRecovery(dek, recoveryCode, boardId);

  // Only the wrapped envelope crosses the network boundary.
  await putPondKeys([wrap]);
  const sealed = await sealDek(localPondId, dek);

  return { boardId, localPondId, dek, recoveryCode, wrap, sealed };
};

const loadActiveKeys = async (boardId: string): Promise<PondKey[]> => {
  requireId(boardId, "Board id");
  const response = await listPondKeys();

  // Wraps are board-bound by AAD, but a mismatch means the local registry is
  // pointing at a different pond than the account. Fail before trying to unlock.
  if (response.boardId !== boardId) {
    throw new PondFlowError(
      "board_mismatch",
      "The account pond does not match this device pond.",
    );
  }

  return response.keys.filter((key) => key.version === 1 && key.revokedAt === null);
};

const newestFirst = (left: PondKey, right: PondKey): number =>
  right.createdAt - left.createdAt || left.id.localeCompare(right.id);

/**
 * Recovery wraps for the account pond, newest first. Revoked and non-recovery
 * rows are excluded. The caller should try every wrap so a re-wrap can fall
 * back to an older envelope.
 */
export const loadRecoveryWraps = async (boardId: string): Promise<RecoveryWrapBlob[]> =>
  (await loadActiveKeys(boardId))
    .filter((key) => key.kdf === "recovery-hkdf-sha256")
    .sort(newestFirst)
    .map((key) => ({
      version: 1,
      kdf: "recovery-hkdf-sha256",
      kdfSalt: key.kdfSalt,
      nonce: key.nonce,
      wrappedKey: key.wrappedKey,
    }));

/**
 * PRF wraps for the account pond, newest first. Passkey support stops here in
 * this slice; the WebAuthn ceremony and PRF evaluation are a follow-up.
 */
export const findPrfWraps = async (boardId: string): Promise<PrfWrapBlob[]> =>
  (await loadActiveKeys(boardId))
    .filter(
      (
        key,
      ): key is PondKey & {
        kdf: "prf-hkdf-sha256";
        prfSalt: string;
        credentialId: string;
      } =>
        key.kdf === "prf-hkdf-sha256" &&
        typeof key.prfSalt === "string" &&
        key.prfSalt.length > 0 &&
        typeof key.credentialId === "string" &&
        key.credentialId.length > 0,
    )
    .sort(newestFirst)
    .map((key) => ({
      version: 1,
      kdf: "prf-hkdf-sha256",
      kdfSalt: key.kdfSalt,
      nonce: key.nonce,
      wrappedKey: key.wrappedKey,
      prfSalt: key.prfSalt,
      credentialId: key.credentialId,
    }));

/**
 * Unlocks from a DEK sealed on this device. Returns null when no sealed key is
 * available, which callers should treat as locked (and offer recovery).
 */
export const unlockPond = async (
  localPondId: string,
  boardId: string,
): Promise<string | null> => {
  if (!localPondId || !boardId) return null;
  const dek = await unsealDek(localPondId);
  return dek ? bytesToBase64Url(dek) : null;
};

/**
 * Unlocks with the recovery code, trying every stored recovery wrap newest
 * first. On success the DEK is sealed for this device and returned.
 *
 * Throws `PondFlowError` with `no_recovery_wraps` when none exist, and
 * `invalid_recovery_code` for a malformed or wrong code. A failed seal is not
 * fatal: the DEK is still returned for the current session.
 */
export const unlockWithRecovery = async (
  localPondId: string,
  boardId: string,
  recoveryCode: string,
): Promise<string> => {
  requireId(localPondId, "Local pond id");
  requireId(boardId, "Board id");

  let normalized: string;
  try {
    normalized = normalizeRecoveryCode(recoveryCode);
  } catch {
    throw new PondFlowError(
      "invalid_recovery_code",
      "That recovery code is not valid.",
    );
  }

  const wraps = await loadRecoveryWraps(boardId);
  if (wraps.length === 0) {
    throw new PondFlowError(
      "no_recovery_wraps",
      "This pond has no recovery code stored.",
    );
  }

  for (const wrap of wraps) {
    let dek: string;
    try {
      dek = await unwrapDekWithRecovery(wrap, normalized, boardId);
    } catch {
      // Wrong code or a damaged envelope. Try the next wrap without leaking
      // which one failed.
      continue;
    }

    await sealDek(localPondId, dek);
    return dek;
  }

  throw new PondFlowError(
    "invalid_recovery_code",
    "That recovery code does not unlock this pond.",
  );
};

/**
 * Moves a legacy sync-code pond into the signed-in account.
 *
 * The legacy sync secret is already 32 random bytes and is the HKDF input for
 * the board's encryption key, so it becomes the account DEK unchanged and no
 * record is re-encrypted. A fresh recovery code wraps it; the caller shows
 * that code once and should then forget the sync code on this device.
 *
 * Safe to retry: if the board is already this account's pond, the claim is
 * skipped. An existing wrap is never replaced, so a retry after a successful
 * wrap returns `recoveryCode: null`.
 */
export const claimLegacyPond = async (
  localPondId: string,
  boardId: string,
  syncSecret: string,
  authToken: string,
): Promise<{ boardId: string; dek: string; recoveryCode: string | null; sealed: boolean }> => {
  requireId(localPondId, "Local pond id");
  requireId(boardId, "Board id");

  const existing = await getAccountPond();
  if (existing && existing.id !== boardId) {
    throw new PondFlowError(
      "board_mismatch",
      "This account already has a pond. Merge this pond into it from the pond switcher instead.",
    );
  }
  if (!existing) {
    try {
      await claimLegacyBoard(boardId, await hashAuthToken(authToken));
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        throw new PondFlowError(
          "board_mismatch",
          "This account already has a pond, or the pond belongs to another account.",
        );
      }
      if (error instanceof ApiError && error.status === 401) {
        throw new PondFlowError("invalid_input", "The sync code no longer matches this pond.");
      }
      throw error;
    }
  }

  const keys = await listPondKeys();
  if (keys.boardId !== boardId) {
    throw new PondFlowError("board_mismatch", "The account pond does not match this pond.");
  }
  const hasRecovery = keys.keys.some(
    (key) => key.kdf === "recovery-hkdf-sha256" && key.revokedAt === null,
  );

  let recoveryCode: string | null = null;
  if (!hasRecovery) {
    recoveryCode = generateRecoveryCode();
    await putPondKeys([await wrapDekWithRecovery(syncSecret, recoveryCode, boardId)]);
  }
  const sealed = await sealDek(localPondId, syncSecret);
  return { boardId, dek: syncSecret, recoveryCode, sealed };
};

/** Drops the sealed DEK for one local pond. Other ponds are untouched. */
export const deleteLocalPondKeys = async (localPondId: string): Promise<void> => {
  if (!localPondId) return;
  await forgetDek(localPondId);
};
