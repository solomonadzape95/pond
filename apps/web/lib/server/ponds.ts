import { randomBytes, timingSafeEqual } from "node:crypto";
import { recordAuthAudit } from "./audit";
import { getDb, type BoardRow } from "./db";
import { HttpError } from "./http";

export {
  POND_QUOTA,
  QuotaExceededError,
  assertPondBytes,
  assertPondRecords,
  assertRecordSize,
  recordSizeBytes,
} from "./quotas";
export type { QuotaKind } from "./quotas";

export type PondSummary = {
  id: string;
  name: string | null;
  state: BoardRow["state"];
  keyVersion: number;
  bytesUsed: number;
  claimedAt: number | null;
  createdAt: number;
};

const BOARD_COLUMNS = `id, auth_hash, created_at, owner_user_id, state, name, key_version, bytes_used, claimed_at, deleted_at`;

const isUniqueViolation = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  String((error as { code: unknown }).code) === "SQLITE_CONSTRAINT_UNIQUE";

const hashesEqual = (left: string, right: string): boolean => {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
};

export const pondSummary = (row: BoardRow): PondSummary => ({
  id: row.id,
  name: row.name,
  state: row.state,
  keyVersion: row.key_version,
  bytesUsed: row.bytes_used,
  claimedAt: row.claimed_at,
  createdAt: row.created_at,
});

export const getAccountPond = (userId: string): BoardRow | undefined => {
  const db = getDb();
  return db
    .prepare(`SELECT ${BOARD_COLUMNS} FROM boards WHERE owner_user_id = ? LIMIT 1`)
    .get(userId) as BoardRow | undefined;
};

/**
 * Boards are the pond row. `id` is the client's HKDF salt, so account pond ids
 * are minted server-side and never derived from the clock or the user id.
 */
export const createAccountPond = (
  userId: string,
  name?: string | null,
  options: { ip?: string | null } = {},
): PondSummary => {
  const db = getDb();
  if (getAccountPond(userId)) {
    throw new HttpError(409, "account already has a pond");
  }

  const trimmed = name?.trim() || null;
  if (trimmed && trimmed.length > 120) {
    throw new HttpError(400, "pond name is too long");
  }

  const id = randomBytes(18).toString("base64url");
  const now = Date.now();

  try {
    db.prepare(
      `INSERT INTO boards (id, auth_hash, created_at, owner_user_id, state, name, key_version, bytes_used)
       VALUES (?, NULL, ?, ?, 'synced', ?, 0, 0)`,
    ).run(id, now, userId, trimmed);
  } catch (error) {
    if (isUniqueViolation(error)) throw new HttpError(409, "account already has a pond");
    throw error;
  }

  recordAuthAudit("pond.create", { userId, ip: options.ip ?? null, detail: { boardId: id } });

  return pondSummary(db.prepare(`SELECT ${BOARD_COLUMNS} FROM boards WHERE id = ?`).get(id) as BoardRow);
};

export type ClaimLegacyResult =
  | "claimed"
  | "already-owned"
  | "conflict"
  | "unauthorized"
  | "not-found";

/**
 * A legacy board can be claimed exactly once, and only by presenting the same
 * auth hash the sync code would present on a normal read. Claiming clears the
 * legacy hash so the old bearer stops working immediately.
 */
export const claimLegacyBoard = (
  userId: string,
  boardId: string,
  authHash: string,
  options: { ip?: string | null } = {},
): ClaimLegacyResult => {
  const db = getDb();
  const tx = db.transaction((): ClaimLegacyResult => {
    const board = db
      .prepare("SELECT auth_hash, owner_user_id FROM boards WHERE id = ? AND deleted_at IS NULL")
      .get(boardId) as { auth_hash: string | null; owner_user_id: string | null } | undefined;

    if (!board) return "not-found";
    if (board.owner_user_id === userId) return "already-owned";
    if (board.owner_user_id !== null) return "conflict";
    if (!board.auth_hash || !hashesEqual(board.auth_hash, authHash)) return "unauthorized";

    if (db.prepare("SELECT 1 FROM boards WHERE owner_user_id = ?").get(userId)) {
      return "conflict";
    }

    const updated = db
      .prepare(
        `UPDATE boards
         SET owner_user_id = ?, auth_hash = NULL, state = 'synced', claimed_at = ?
         WHERE id = ? AND owner_user_id IS NULL`,
      )
      .run(userId, Date.now(), boardId);

    return updated.changes === 1 ? "claimed" : "conflict";
  });

  let result: ClaimLegacyResult;
  try {
    result = tx.immediate();
  } catch (error) {
    if (isUniqueViolation(error)) return "conflict";
    throw error;
  }

  if (result === "claimed") {
    recordAuthAudit("pond.claim", { userId, ip: options.ip ?? null, detail: { boardId } });
  }
  return result;
};

/**
 * Remove every server-side trace of an account in one transaction. Local ponds
 * and local key material live on the device and are intentionally untouched.
 */
export const deleteAccountData = (
  userId: string,
  options: { ip?: string | null } = {},
): boolean => {
  const db = getDb();
  const tx = db.transaction((): boolean => {
    const user = db.prepare(`SELECT email FROM "user" WHERE id = ?`).get(userId) as
      | { email: string }
      | undefined;
    if (!user) return false;

    db.prepare(
      "DELETE FROM records WHERE board_id IN (SELECT id FROM boards WHERE owner_user_id = ?)",
    ).run(userId);
    db.prepare(
      "DELETE FROM changes WHERE board_id IN (SELECT id FROM boards WHERE owner_user_id = ?)",
    ).run(userId);
    db.prepare(
      "DELETE FROM pond_keys WHERE board_id IN (SELECT id FROM boards WHERE owner_user_id = ?)",
    ).run(userId);
    db.prepare("DELETE FROM device_tokens WHERE user_id = ?").run(userId);
    db.prepare("DELETE FROM device_connect_codes WHERE user_id = ?").run(userId);
    db.prepare("DELETE FROM boards WHERE owner_user_id = ?").run(userId);
    db.prepare(`DELETE FROM "verification" WHERE identifier = ?`).run(user.email);
    db.prepare(`DELETE FROM "user" WHERE id = ?`).run(userId);

    // Security audit rows intentionally have no foreign key to user and are
    // retained (without content) after deletion.
    recordAuthAudit("account.delete", { userId, ip: options.ip ?? null });
    return true;
  });

  return tx.immediate();
};

type ExportUser = {
  id: string;
  name: string;
  email: string;
  emailVerified: number;
  image: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AccountExport = {
  format: "pond-export-v1";
  exportedAt: number;
  user: ExportUser;
  boards: Array<{
    id: string;
    name: string | null;
    state: BoardRow["state"];
    keyVersion: number;
    bytesUsed: number;
    createdAt: number;
    claimedAt: number | null;
    deletedAt: number | null;
    records: Array<{
      id: string;
      updatedAt: number;
      deleted: boolean;
      nonce: string;
      ciphertext: string;
      sizeBytes: number;
    }>;
    changes: Array<{
      seq: number;
      recordId: string;
      updatedAt: number;
      deleted: boolean;
      nonce: string;
      ciphertext: string;
      createdAt: number;
    }>;
    keys: Array<{
      id: string;
      version: number;
      kdf: string;
      kdfSalt: string;
      wrapAlg: string;
      nonce: string;
      wrappedKey: string;
      prfSalt: string | null;
      credentialId: string | null;
      createdAt: number;
      revokedAt: number | null;
    }>;
  }>;
  devices: Array<{
    id: string;
    boardId: string;
    label: string;
    createdAt: number;
    lastSeenAt: number | null;
    expiresAt: number | null;
    revokedAt: number | null;
  }>;
};

/**
 * Ciphertext-only export. Raw device tokens, connect codes, token hashes, and
 * legacy auth hashes are deliberately excluded.
 */
export const exportAccountData = (userId: string): AccountExport | null => {
  const db = getDb();
  const user = db
    .prepare(
      `SELECT id, name, email, "emailVerified", image, "createdAt", "updatedAt"
       FROM "user" WHERE id = ?`,
    )
    .get(userId) as ExportUser | undefined;
  if (!user) return null;

  const boardRows = db
    .prepare(
      `SELECT id, name, state, key_version, bytes_used, created_at, claimed_at, deleted_at
       FROM boards WHERE owner_user_id = ? ORDER BY created_at ASC`,
    )
    .all(userId) as Array<{
    id: string;
    name: string | null;
    state: BoardRow["state"];
    key_version: number;
    bytes_used: number;
    created_at: number;
    claimed_at: number | null;
    deleted_at: number | null;
  }>;

  const recordStatement = db.prepare(
    `SELECT id, updated_at, deleted, nonce, ciphertext, size_bytes
     FROM records WHERE board_id = ? ORDER BY updated_at ASC`,
  );
  const changeStatement = db.prepare(
    `SELECT seq, record_id, updated_at, deleted, nonce, ciphertext, created_at
     FROM changes WHERE board_id = ? ORDER BY seq ASC`,
  );
  const keyStatement = db.prepare(
    `SELECT id, version, kdf, kdf_salt, wrap_alg, nonce, wrapped_key, prf_salt,
            credential_id, created_at, revoked_at
     FROM pond_keys WHERE board_id = ? ORDER BY created_at ASC`,
  );

  const boards: AccountExport["boards"] = boardRows.map((board) => ({
    id: board.id,
    name: board.name,
    state: board.state,
    keyVersion: board.key_version,
    bytesUsed: board.bytes_used,
    createdAt: board.created_at,
    claimedAt: board.claimed_at,
    deletedAt: board.deleted_at,
    records: (
      recordStatement.all(board.id) as Array<{
        id: string;
        updated_at: number;
        deleted: number;
        nonce: string;
        ciphertext: string;
        size_bytes: number;
      }>
    ).map((record) => ({
      id: record.id,
      updatedAt: record.updated_at,
      deleted: Boolean(record.deleted),
      nonce: record.nonce,
      ciphertext: record.ciphertext,
      sizeBytes: record.size_bytes,
    })),
    changes: (
      changeStatement.all(board.id) as Array<{
        seq: number;
        record_id: string;
        updated_at: number;
        deleted: number;
        nonce: string;
        ciphertext: string;
        created_at: number;
      }>
    ).map((change) => ({
      seq: change.seq,
      recordId: change.record_id,
      updatedAt: change.updated_at,
      deleted: Boolean(change.deleted),
      nonce: change.nonce,
      ciphertext: change.ciphertext,
      createdAt: change.created_at,
    })),
    keys: (
      keyStatement.all(board.id) as Array<{
        id: string;
        version: number;
        kdf: string;
        kdf_salt: string;
        wrap_alg: string;
        nonce: string;
        wrapped_key: string;
        prf_salt: string | null;
        credential_id: string;
        created_at: number;
        revoked_at: number | null;
      }>
    ).map((key) => ({
      id: key.id,
      version: key.version,
      kdf: key.kdf,
      kdfSalt: key.kdf_salt,
      wrapAlg: key.wrap_alg,
      nonce: key.nonce,
      wrappedKey: key.wrapped_key,
      prfSalt: key.prf_salt,
      credentialId: key.credential_id || null,
      createdAt: key.created_at,
      revokedAt: key.revoked_at,
    })),
  }));

  const devices = db
    .prepare(
      `SELECT id, board_id, label, created_at, last_seen_at, expires_at, revoked_at
       FROM device_tokens WHERE user_id = ? ORDER BY created_at ASC`,
    )
    .all(userId) as Array<{
    id: string;
    board_id: string;
    label: string;
    created_at: number;
    last_seen_at: number | null;
    expires_at: number | null;
    revoked_at: number | null;
  }>;

  return {
    format: "pond-export-v1",
    exportedAt: Date.now(),
    user,
    boards,
    devices: devices.map((device) => ({
      id: device.id,
      boardId: device.board_id,
      label: device.label,
      createdAt: device.created_at,
      lastSeenAt: device.last_seen_at,
      expiresAt: device.expires_at,
      revokedAt: device.revoked_at,
    })),
  };
};
