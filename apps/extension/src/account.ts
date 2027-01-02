import {
  base64UrlToBytes,
  bytesToBase64Url,
  mergeLocalIntoPond,
  normalizeRecoveryCode,
  parsePairCode,
  unwrapDekWithRecovery,
  type RecoveryWrapBlob,
} from "@pinboard/core";
import {
  accountPondId,
  getSettings,
  normalizeWebUrl,
  updateSettings,
  type AccountConnection,
} from "./settings";
import { BRIDGE_TICK_KEY } from "./messages";
import { accountStore, db, keyring, localStore } from "./store";

/** Safe, user-facing failure. Messages never include a token or key. */
export class AccountError extends Error {
  constructor(
    readonly code:
      | "invalid_input"
      | "invalid_connect_code"
      | "network"
      | "revoked"
      | "no_recovery_wraps"
      | "invalid_recovery_code"
      | "not_connected"
      | "server",
    message: string,
  ) {
    super(message);
    this.name = "AccountError";
  }
}

const TIMEOUT_MS = 15_000;

const call = async (url: string, init: RequestInit): Promise<Response> => {
  try {
    return await fetch(url, {
      ...init,
      credentials: "omit",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new AccountError("network", "Could not reach the pond. Check the dashboard URL.");
  }
};

const browserName = (): string => {
  const name = import.meta.env.BROWSER;
  return name && /^[a-z0-9-]+$/i.test(name) ? name[0]!.toUpperCase() + name.slice(1) : "Browser";
};

type KeyRow = {
  version: number;
  kdf: string;
  kdfSalt: string;
  nonce: string;
  wrappedKey: string;
  createdAt: number;
  revokedAt: number | null;
};

const fetchRecoveryWraps = async (
  connection: AccountConnection,
  webUrl: string,
): Promise<RecoveryWrapBlob[]> => {
  const response = await call(`${webUrl}/api/ponds/keys`, {
    headers: { authorization: `Bearer ${connection.deviceToken}` },
  });
  if (response.status === 401 || response.status === 403) {
    await markRevoked();
    throw new AccountError("revoked", "This extension's access was revoked. Connect it again.");
  }
  if (!response.ok) throw new AccountError("server", `The pond answered ${response.status}.`);
  const body = (await response.json()) as { boardId: string; keys: KeyRow[] };
  if (body.boardId !== connection.boardId) {
    throw new AccountError("server", "The account pond changed. Connect the extension again.");
  }
  return body.keys
    .filter((key) => key.version === 1 && key.revokedAt === null)
    .filter((key) => key.kdf === "recovery-hkdf-sha256")
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((key) => ({
      version: 1,
      kdf: "recovery-hkdf-sha256",
      kdfSalt: key.kdfSalt,
      nonce: key.nonce,
      wrappedKey: key.wrappedKey,
    }));
};

const normalizeCode = (recoveryCode: string): string => {
  try {
    return normalizeRecoveryCode(recoveryCode);
  } catch {
    throw new AccountError("invalid_recovery_code", "That recovery code is not valid.");
  }
};

const DEK_RE = /^[A-Za-z0-9_-]{43}$/;
const DEK_BYTES = 32;

/** Validates that `raw` is a canonical 32-byte base64url pond key. */
const normalizeDek = (raw: string): string => {
  const trimmed = raw.trim();
  try {
    if (!DEK_RE.test(trimmed)) throw new Error("invalid");
    const bytes = base64UrlToBytes(trimmed);
    if (bytes.length !== DEK_BYTES || bytesToBase64Url(bytes) !== trimmed) {
      throw new Error("invalid");
    }
    return trimmed;
  } catch {
    throw new AccountError("invalid_input", "That pond key is not valid.");
  }
};

/**
 * Unwraps the pond key with the recovery code and seals it in the extension
 * keyring. The recovery code and the key never leave this device.
 */
export const unlockAccount = async (recoveryCode: string): Promise<void> => {
  const settings = await getSettings();
  const connection = settings.account;
  if (!connection) throw new AccountError("not_connected", "Connect an account first.");
  const normalized = normalizeCode(recoveryCode);

  const wraps = await fetchRecoveryWraps(connection, settings.webUrl);
  if (!wraps.length) {
    throw new AccountError("no_recovery_wraps", "This pond has no recovery code stored.");
  }
  for (const wrap of wraps) {
    let dek: string;
    try {
      dek = await unwrapDekWithRecovery(wrap, normalized, connection.boardId);
    } catch {
      continue;
    }
    if (!(await keyring.sealDek(connection.pondId, dek))) {
      throw new AccountError("server", "This browser could not store the pond key.");
    }
    return;
  }
  throw new AccountError("invalid_recovery_code", "That recovery code does not unlock this pond.");
};

/** The pond key for the connected account, or null while locked. */
export const accountDek = async (connection: AccountConnection): Promise<string | null> => {
  const bytes = await keyring.unsealDek(connection.pondId);
  return bytes ? bytesToBase64Url(bytes) : null;
};

/**
 * Redeems a one-time connect code from the web app. The recovery code is
 * validated before the connect code is spent, and the device token is stored
 * before unlocking, so a wrong recovery code leaves a connected-but-locked
 * extension instead of a wasted code.
 */
export const connectAccount = async (input: {
  connectCode: string;
  recoveryCode: string;
  webUrl: string;
}): Promise<{ unlocked: boolean; unlockError?: string }> => {
  const connectCode = input.connectCode.trim();
  if (connectCode.length < 16) {
    throw new AccountError("invalid_connect_code", "Paste the connect code from the pond.");
  }
  normalizeCode(input.recoveryCode);
  let webUrl: string;
  try {
    webUrl = normalizeWebUrl(input.webUrl);
  } catch {
    throw new AccountError("invalid_input", "The dashboard URL is not valid.");
  }

  const label = `pond extension · ${browserName()}`;
  const response = await call(`${webUrl}/api/devices/connect/redeem`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code: connectCode, label }),
  });
  if (response.status === 401 || response.status === 400) {
    throw new AccountError(
      "invalid_connect_code",
      "That connect code is wrong, used, or expired. Make a new one in the pond.",
    );
  }
  if (response.status === 429) {
    throw new AccountError("server", "Too many attempts. Wait a few minutes and try again.");
  }
  if (!response.ok) throw new AccountError("server", `The pond answered ${response.status}.`);

  const body = (await response.json()) as {
    token: string;
    boardId: string;
    device: { id: string; label: string };
  };
  await updateSettings({
    webUrl,
    account: {
      boardId: body.boardId,
      deviceToken: body.token,
      deviceId: body.device.id,
      label: body.device.label,
      pondId: accountPondId(body.boardId),
      connectedAt: Date.now(),
      status: "ok",
    },
  });

  try {
    await unlockAccount(input.recoveryCode);
    return { unlocked: true };
  } catch (cause) {
    return {
      unlocked: false,
      unlockError: cause instanceof Error ? cause.message : "Could not unlock the pond.",
    };
  }
};

/**
 * Connects with a connect code and an already-unlocked pond key, for one-click
 * pairing from the pond web app or a `pond-pair://` quick-pair code. The key is
 * sealed locally; it is never sent to the server.
 */
export const pairDirect = async (input: {
  code: string;
  dek: string;
  webUrl: string;
}): Promise<{ label: string }> => {
  const connectCode = input.code.trim();
  if (connectCode.length < 16) {
    throw new AccountError("invalid_connect_code", "Paste the connect code from the pond.");
  }
  const dek = normalizeDek(input.dek);
  let webUrl: string;
  try {
    webUrl = normalizeWebUrl(input.webUrl);
  } catch {
    throw new AccountError("invalid_input", "The dashboard URL is not valid.");
  }

  const label = `pond extension · ${browserName()}`;
  const response = await call(`${webUrl}/api/devices/connect/redeem`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code: connectCode, label }),
  });
  if (response.status === 401 || response.status === 400) {
    throw new AccountError(
      "invalid_connect_code",
      "That connect code is wrong, used, or expired. Make a new one in the pond.",
    );
  }
  if (response.status === 429) {
    throw new AccountError("server", "Too many attempts. Wait a few minutes and try again.");
  }
  if (!response.ok) throw new AccountError("server", `The pond answered ${response.status}.`);

  const body = (await response.json()) as {
    token: string;
    boardId: string;
    device: { id: string; label: string };
  };
  const pondId = accountPondId(body.boardId);
  if (!(await keyring.sealDek(pondId, dek))) {
    throw new AccountError("server", "This browser could not store the pond key.");
  }
  await updateSettings({
    webUrl,
    account: {
      boardId: body.boardId,
      deviceToken: body.token,
      deviceId: body.device.id,
      label: body.device.label,
      pondId,
      connectedAt: Date.now(),
      status: "ok",
    },
  });
  return { label: body.device.label };
};

/** Connects with a one-paste `pond-pair://` code (origin + connect code + DEK). */
export const connectWithPairCode = async (rawPairCode: string): Promise<{ label: string }> => {
  let parts: ReturnType<typeof parsePairCode>;
  try {
    parts = parsePairCode(rawPairCode);
  } catch {
    throw new AccountError("invalid_input", "That quick pair code is not valid.");
  }
  return pairDirect({ code: parts.connectCode, dek: parts.dek, webUrl: parts.webUrl });
};

export const markRevoked = async (): Promise<void> => {
  const settings = await getSettings();
  if (!settings.account || settings.account.status === "revoked") return;
  await updateSettings({ account: { ...settings.account, status: "revoked" } });
};

/**
 * Disconnects this extension. The device token is revoked on the server when
 * reachable and the sealed key is forgotten. Cached drops stay on this device.
 */
export const disconnectAccount = async (): Promise<void> => {
  const settings = await getSettings();
  const connection = settings.account;
  if (!connection) return;
  if (connection.status === "ok") {
    try {
      await call(`${settings.webUrl}/api/devices/current`, {
        method: "DELETE",
        headers: { authorization: `Bearer ${connection.deviceToken}` },
      });
    } catch {
      // Offline: the user can still revoke it from the pond's device list.
    }
  }
  await keyring.forgetDek(connection.pondId);
  await updateSettings({ account: null });
};

export const countLocalDrops = async (): Promise<number> => {
  const settings = await getSettings();
  return db.pins
    .where("pondId")
    .equals(settings.localPondId)
    .filter((pin) => !pin.deleted)
    .count();
};

/**
 * Moves local-only drops into the connected account pond. The user confirms
 * this in the popup; the local copies are removed only after the merge has
 * been written to the account pond's cache.
 */
export const moveLocalDropsToAccount = async (): Promise<{ merged: number; skipped: number }> => {
  const settings = await getSettings();
  const connection = settings.account;
  if (!connection) throw new AccountError("not_connected", "Connect an account first.");
  const source = localStore(settings);
  const target = accountStore(connection.boardId);
  const result = await mergeLocalIntoPond({ source, target, targetBoardId: connection.boardId });
  await db.pins.where("pondId").equals(settings.localPondId).delete();
  await browser.storage.local.set({ [BRIDGE_TICK_KEY]: Date.now() });
  try {
    const { invalidateSearchCache } = await import("./pond-queries");
    invalidateSearchCache();
  } catch {
    // The search cache is optional in background-only contexts.
  }
  return result;
};
