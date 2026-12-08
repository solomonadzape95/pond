import { createHash, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { z } from "zod";
import { migrate } from "./migrations";
import { POND_QUOTA, QuotaExceededError, recordSizeBytes } from "./quotas";

export const boardIdSchema = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/);
export const authHashSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

export const recordSchema = z.object({
  id: z.string().min(1).max(128),
  updatedAt: z.number().int().nonnegative(),
  deleted: z.boolean(),
  nonce: z.string().min(1).max(256),
  ciphertext: z.string().min(1).max(500_000),
});

export const pushSchema = z.object({
  records: z.array(recordSchema).max(500),
});

type ChangeRow = {
  seq: number;
  record_id: string;
  updated_at: number;
  deleted: number;
  nonce: string;
  ciphertext: string;
};

export type BoardState = "synced" | "detached" | "deleting";

export type BoardRow = {
  id: string;
  auth_hash: string | null;
  created_at: number;
  owner_user_id: string | null;
  state: BoardState;
  name: string | null;
  key_version: number;
  bytes_used: number;
  claimed_at: number | null;
  deleted_at: number | null;
};

type PinboardGlobal = typeof globalThis & {
  __pinboardDb?: Database.Database;
};

const ensureDir = (file: string) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
};

export const getDb = (): Database.Database => {
  const globalRef = globalThis as PinboardGlobal;
  if (globalRef.__pinboardDb) return globalRef.__pinboardDb;

  const file = process.env.DATABASE_PATH ?? path.join(process.cwd(), "data", "pinboard.db");
  ensureDir(file);
  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  migrate(db);
  globalRef.__pinboardDb = db;
  return db;
};

export const hashToken = (token: string): string =>
  createHash("sha256").update(`pinboard-auth:${token}`).digest("base64url");

const safeEqual = (a: string, b: string): boolean => {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};

const BOARD_COLUMNS = `id, auth_hash, created_at, owner_user_id, state, name, key_version, bytes_used, claimed_at, deleted_at`;

export const getBoard = (boardId: string): BoardRow | undefined => {
  const db = getDb();
  return db.prepare(`SELECT ${BOARD_COLUMNS} FROM boards WHERE id = ?`).get(boardId) as
    | BoardRow
    | undefined;
};

export type RegisterResult = "created" | "ok" | "unauthorized";

export const boardExists = (boardId: string): boolean => {
  const db = getDb();
  return Boolean(db.prepare("SELECT 1 FROM boards WHERE id = ?").get(boardId));
};

/**
 * Legacy sync-code registration. Account-owned boards cannot be registered or
 * verified through this path; their auth_hash is cleared when claimed and all
 * access goes through a session or a board-scoped device token.
 */
export const registerBoard = (boardId: string, authHash: string): RegisterResult => {
  const db = getDb();
  const inserted = db
    .prepare("INSERT OR IGNORE INTO boards (id, auth_hash, created_at) VALUES (?, ?, ?)")
    .run(boardId, authHash, Date.now());
  const row = db
    .prepare("SELECT auth_hash, owner_user_id FROM boards WHERE id = ?")
    .get(boardId) as { auth_hash: string | null; owner_user_id: string | null } | undefined;
  if (!row) throw new Error("Could not register board");
  if (row.owner_user_id !== null) return "unauthorized";
  if (!row.auth_hash || !safeEqual(row.auth_hash, authHash)) return "unauthorized";
  return inserted.changes > 0 ? "created" : "ok";
};

export const verifyBoardToken = (boardId: string, token: string): boolean => {
  const db = getDb();
  const row = db
    .prepare("SELECT auth_hash, owner_user_id FROM boards WHERE id = ?")
    .get(boardId) as { auth_hash: string | null; owner_user_id: string | null } | undefined;
  if (!row || row.owner_user_id !== null || !row.auth_hash) return false;
  return safeEqual(row.auth_hash, hashToken(token));
};

export const pullChanges = (boardId: string, sinceSeq: number): { records: Array<Omit<ChangeRow, "seq">>; seq: number } => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT seq, record_id, updated_at, deleted, nonce, ciphertext
       FROM changes WHERE board_id = ? AND seq > ? ORDER BY seq ASC LIMIT 500`,
    )
    .all(boardId, sinceSeq) as ChangeRow[];

  const records: Array<Omit<ChangeRow, "seq">> = [];
  let bytes = 0;
  for (const row of rows) {
    if (records.length && bytes + row.ciphertext.length > 2_000_000) break;
    records.push({
      record_id: row.record_id,
      updated_at: row.updated_at,
      deleted: row.deleted,
      nonce: row.nonce,
      ciphertext: row.ciphertext,
    });
    bytes += row.ciphertext.length;
  }

  return {
    records,
    seq: records.length ? rows[records.length - 1]!.seq : sinceSeq,
  };
};

/**
 * Apply a batch atomically. Quota is checked against the same transaction that
 * writes records, changes, and `boards.bytes_used`, so a rejected push leaves
 * every counter and row untouched.
 */
export const pushChanges = (
  boardId: string,
  records: Array<z.infer<typeof recordSchema>>,
): number => {
  const db = getDb();
  const find = db.prepare(
    "SELECT updated_at, deleted, size_bytes FROM records WHERE board_id = ? AND id = ?",
  );
  const countLive = db.prepare(
    "SELECT COUNT(*) FROM records WHERE board_id = ? AND deleted = 0",
  );
  const getBytesUsed = db.prepare("SELECT bytes_used FROM boards WHERE id = ?");
  const upsertRecord = db.prepare(
    `INSERT INTO records (board_id, id, updated_at, deleted, nonce, ciphertext, size_bytes)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(board_id, id) DO UPDATE SET
       updated_at = excluded.updated_at,
       deleted = excluded.deleted,
       nonce = excluded.nonce,
       ciphertext = excluded.ciphertext,
       size_bytes = excluded.size_bytes`,
  );
  const insertChange = db.prepare(
    `INSERT INTO changes (board_id, record_id, updated_at, deleted, nonce, ciphertext, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  const updateBytesUsed = db.prepare("UPDATE boards SET bytes_used = ? WHERE id = ?");

  const tx = db.transaction(() => {
    const board = getBytesUsed.get(boardId) as { bytes_used: number } | undefined;
    if (!board) throw new Error("Board not found");

    const now = Date.now();
    let bytesUsed = board.bytes_used;
    let liveRecords = countLive.pluck().get(boardId) as number;
    let accepted = 0;

    for (const record of records) {
      const size = recordSizeBytes(record);
      if (size > POND_QUOTA.maxRecordBytes) {
        throw new QuotaExceededError("record", "record exceeds the per-record quota");
      }

      const existing = find.get(boardId, record.id) as
        | { updated_at: number; deleted: number; size_bytes: number }
        | undefined;
      if (existing && existing.updated_at >= record.updatedAt) continue;

      const nextBytes = bytesUsed + size - (existing?.size_bytes ?? 0);
      if (nextBytes > POND_QUOTA.maxBytes) {
        throw new QuotaExceededError("bytes", "pond exceeds the storage quota");
      }

      const wasLive = existing ? existing.deleted === 0 : false;
      const isLive = !record.deleted;
      const nextLive = liveRecords + (isLive ? 1 : 0) - (wasLive ? 1 : 0);
      if (nextLive > POND_QUOTA.maxRecords) {
        throw new QuotaExceededError("records", "pond exceeds the record quota");
      }

      upsertRecord.run(
        boardId,
        record.id,
        record.updatedAt,
        record.deleted ? 1 : 0,
        record.nonce,
        record.ciphertext,
        size,
      );
      insertChange.run(
        boardId,
        record.id,
        record.updatedAt,
        record.deleted ? 1 : 0,
        record.nonce,
        record.ciphertext,
        now,
      );

      bytesUsed = nextBytes;
      liveRecords = nextLive;
      accepted += 1;
    }

    if (accepted > 0) updateBytesUsed.run(bytesUsed, boardId);
    return accepted;
  });

  return tx.immediate();
};
