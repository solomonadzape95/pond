import { createHash, randomBytes } from "node:crypto";
import { recordAuthAudit } from "./audit";
import { getDb } from "./db";
import { HttpError } from "./http";
import { DEVICE_TOKEN_PREFIX, hashDeviceToken } from "./principal";

export const DEVICE_TOKEN_TTL_MS = 90 * 24 * 60 * 60 * 1000;
export const CONNECT_CODE_TTL_MS = 10 * 60 * 1000;
const CONNECT_CODE_RETENTION_MS = 24 * 60 * 60 * 1000;

export type DeviceTokenSummary = {
  id: string;
  boardId: string;
  label: string;
  createdAt: number;
  lastSeenAt: number | null;
  expiresAt: number | null;
  revokedAt: number | null;
};

export type IssuedDeviceToken = {
  token: string;
  device: DeviceTokenSummary;
};

type DeviceRow = {
  id: string;
  board_id: string;
  label: string;
  created_at: number;
  last_seen_at: number | null;
  expires_at: number | null;
  revoked_at: number | null;
};

const deviceSummary = (row: DeviceRow): DeviceTokenSummary => ({
  id: row.id,
  boardId: row.board_id,
  label: row.label,
  createdAt: row.created_at,
  lastSeenAt: row.last_seen_at,
  expiresAt: row.expires_at,
  revokedAt: row.revoked_at,
});

export const hashConnectCode = (code: string): string =>
  createHash("sha256").update(`pond-connect:${code}`).digest("base64url");

const assertBoardOwned = (userId: string, boardId: string): void => {
  const db = getDb();
  const board = db
    .prepare("SELECT owner_user_id, state, deleted_at FROM boards WHERE id = ?")
    .get(boardId) as
    | { owner_user_id: string | null; state: string; deleted_at: number | null }
    | undefined;

  if (!board || board.owner_user_id !== userId) {
    throw new HttpError(404, "pond not found");
  }
  if (board.deleted_at !== null || board.state === "deleting") {
    throw new HttpError(409, "pond is being deleted");
  }
};

const normalizeLabel = (label: string | undefined): string => {
  const trimmed = label?.trim() || "Connected device";
  if (trimmed.length > 80) throw new HttpError(400, "device label is too long");
  return trimmed;
};

/**
 * Issue a raw device token exactly once. Only the domain-separated hash is
 * stored, so a lost token can be revoked and reissued but never recovered.
 */
export const issueDeviceToken = (
  userId: string,
  boardId: string,
  options: { label?: string; ip?: string | null; expiresAt?: number } = {},
): IssuedDeviceToken => {
  assertBoardOwned(userId, boardId);

  const db = getDb();
  const now = Date.now();
  const expiresAt = options.expiresAt ?? now + DEVICE_TOKEN_TTL_MS;
  if (!Number.isFinite(expiresAt) || expiresAt <= now) {
    throw new HttpError(400, "invalid device token expiry");
  }

  const token = `${DEVICE_TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  const id = randomBytes(16).toString("base64url");
  const label = normalizeLabel(options.label);

  db.prepare(
    `INSERT INTO device_tokens (id, user_id, board_id, token_hash, label, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, userId, boardId, hashDeviceToken(token), label, now, expiresAt);

  recordAuthAudit("device.issue", {
    userId,
    ip: options.ip ?? null,
    detail: { boardId, deviceId: id },
  });

  return {
    token,
    device: {
      id,
      boardId,
      label,
      createdAt: now,
      lastSeenAt: null,
      expiresAt,
      revokedAt: null,
    },
  };
};

export const listDeviceTokens = (userId: string): DeviceTokenSummary[] => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, board_id, label, created_at, last_seen_at, expires_at, revoked_at
       FROM device_tokens WHERE user_id = ? ORDER BY created_at DESC`,
    )
    .all(userId) as DeviceRow[];
  return rows.map(deviceSummary);
};

/** Idempotent: revoking an already-revoked owned token still succeeds. */
export const revokeDeviceToken = (
  userId: string,
  id: string,
  options: { ip?: string | null } = {},
): boolean => {
  const db = getDb();
  const row = db
    .prepare("SELECT id, board_id, revoked_at FROM device_tokens WHERE id = ? AND user_id = ?")
    .get(id, userId) as { id: string; board_id: string; revoked_at: number | null } | undefined;
  if (!row) return false;
  if (row.revoked_at !== null) return true;

  db.prepare("UPDATE device_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL").run(
    Date.now(),
    id,
  );
  recordAuthAudit("device.revoke", {
    userId,
    ip: options.ip ?? null,
    detail: { boardId: row.board_id, deviceId: row.id },
  });
  return true;
};

export type IssuedConnectCode = {
  code: string;
  boardId: string;
  expiresAt: number;
};

/** One-time, hashed, 10-minute code for the extension connect flow. */
export const issueConnectCode = (
  userId: string,
  boardId: string,
  options: { ip?: string | null } = {},
): IssuedConnectCode => {
  assertBoardOwned(userId, boardId);
  const db = getDb();
  const now = Date.now();
  const expiresAt = now + CONNECT_CODE_TTL_MS;
  const code = randomBytes(24).toString("base64url");

  db.prepare(
    `INSERT INTO device_connect_codes (code_hash, user_id, board_id, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(hashConnectCode(code), userId, boardId, now, expiresAt);

  // Keep the table small without deleting a code someone may still be typing.
  db.prepare("DELETE FROM device_connect_codes WHERE expires_at < ?").run(
    now - CONNECT_CODE_RETENTION_MS,
  );

  recordAuthAudit("device.connect_code", {
    userId,
    ip: options.ip ?? null,
    detail: { boardId },
  });

  return { code, boardId, expiresAt };
};

/**
 * Redeem a connect code without a session. The code hash is looked up directly;
 * single-use is enforced by a conditional UPDATE inside the same transaction as
 * the device-token insert.
 */
export const redeemConnectCode = (
  code: string,
  options: { label?: string; ip?: string | null } = {},
): IssuedDeviceToken | null => {
  if (typeof code !== "string" || code.length < 16 || code.length > 128) return null;

  const db = getDb();
  const find = db.prepare(
    `SELECT code_hash, user_id, board_id, expires_at, consumed_at
     FROM device_connect_codes WHERE code_hash = ?`,
  );

  const tx = db.transaction((): IssuedDeviceToken | null => {
    const row = find.get(hashConnectCode(code)) as
      | {
          code_hash: string;
          user_id: string;
          board_id: string;
          expires_at: number;
          consumed_at: number | null;
        }
      | undefined;

    if (!row || row.consumed_at !== null || row.expires_at <= Date.now()) return null;

    const board = db
      .prepare("SELECT owner_user_id, state, deleted_at FROM boards WHERE id = ?")
      .get(row.board_id) as
      | { owner_user_id: string | null; state: string; deleted_at: number | null }
      | undefined;
    if (
      !board ||
      board.owner_user_id !== row.user_id ||
      board.deleted_at !== null ||
      board.state === "deleting"
    ) {
      return null;
    }

    const consumed = db
      .prepare(
        `UPDATE device_connect_codes SET consumed_at = ?
         WHERE code_hash = ? AND consumed_at IS NULL AND expires_at > ?`,
      )
      .run(Date.now(), row.code_hash, Date.now());
    if (consumed.changes !== 1) return null;

    const issued = issueDeviceToken(row.user_id, row.board_id, {
      label: options.label,
      ip: options.ip ?? null,
    });

    recordAuthAudit("device.connect", {
      userId: row.user_id,
      ip: options.ip ?? null,
      detail: { boardId: row.board_id, deviceId: issued.device.id },
    });

    return issued;
  });

  return tx.immediate();
};
