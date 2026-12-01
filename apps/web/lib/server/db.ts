import { createHash, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { z } from "zod";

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
  db.exec(`
    CREATE TABLE IF NOT EXISTS boards (
      id TEXT PRIMARY KEY,
      auth_hash TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS records (
      board_id TEXT NOT NULL,
      id TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      deleted INTEGER NOT NULL,
      nonce TEXT NOT NULL,
      ciphertext TEXT NOT NULL,
      PRIMARY KEY (board_id, id)
    );
    CREATE TABLE IF NOT EXISTS changes (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      board_id TEXT NOT NULL,
      record_id TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      deleted INTEGER NOT NULL,
      nonce TEXT NOT NULL,
      ciphertext TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS changes_board_seq ON changes(board_id, seq);
  `);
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

export type RegisterResult = "created" | "ok" | "unauthorized";

export const boardExists = (boardId: string): boolean => {
  const db = getDb();
  return Boolean(db.prepare("SELECT 1 FROM boards WHERE id = ?").get(boardId));
};

export const registerBoard = (boardId: string, authHash: string): RegisterResult => {
  const db = getDb();
  const inserted = db
    .prepare("INSERT OR IGNORE INTO boards (id, auth_hash, created_at) VALUES (?, ?, ?)")
    .run(boardId, authHash, Date.now());
  const row = db.prepare("SELECT auth_hash FROM boards WHERE id = ?").get(boardId) as { auth_hash: string } | undefined;
  if (!row) throw new Error("Could not register board");
  if (!safeEqual(row.auth_hash, authHash)) return "unauthorized";
  return inserted.changes > 0 ? "created" : "ok";
};

export const verifyBoardToken = (boardId: string, token: string): boolean => {
  const db = getDb();
  const row = db.prepare("SELECT auth_hash FROM boards WHERE id = ?").get(boardId) as { auth_hash: string } | undefined;
  if (!row) return false;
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

export const pushChanges = (
  boardId: string,
  records: Array<z.infer<typeof recordSchema>>,
): number => {
  const db = getDb();
  const find = db.prepare("SELECT updated_at FROM records WHERE board_id = ? AND id = ?");
  const upsertRecord = db.prepare(
    `INSERT INTO records (board_id, id, updated_at, deleted, nonce, ciphertext)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(board_id, id) DO UPDATE SET
       updated_at = excluded.updated_at,
       deleted = excluded.deleted,
       nonce = excluded.nonce,
       ciphertext = excluded.ciphertext`,
  );
  const insertChange = db.prepare(
    `INSERT INTO changes (board_id, record_id, updated_at, deleted, nonce, ciphertext)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );

  let accepted = 0;
  const tx = db.transaction(() => {
    for (const record of records) {
      const existing = find.get(boardId, record.id) as { updated_at: number } | undefined;
      if (existing && existing.updated_at >= record.updatedAt) continue;
      upsertRecord.run(boardId, record.id, record.updatedAt, record.deleted ? 1 : 0, record.nonce, record.ciphertext);
      insertChange.run(boardId, record.id, record.updatedAt, record.deleted ? 1 : 0, record.nonce, record.ciphertext);
      accepted += 1;
    }
  });
  tx();
  return accepted;
};
