import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { getSchemaVersion, migrate, SCHEMA_VERSION } from "./migrations";

const legacySchema = `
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
`;

const tableNames = (db: Database.Database): string[] =>
  db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").pluck().all() as string[];

const migratedIds = (db: Database.Database): string[] =>
  db.prepare("SELECT id FROM schema_migrations ORDER BY id").pluck().all() as string[];

describe("migrations", () => {
  it("creates the full schema on a fresh database", () => {
    const db = new Database(":memory:");
    try {
      expect(migrate(db)).toBe(SCHEMA_VERSION);
      expect(getSchemaVersion(db)).toBe(SCHEMA_VERSION);
      expect(tableNames(db)).toEqual(
        expect.arrayContaining([
          "account",
          "auth_audit",
          "boards",
          "changes",
          "device_connect_codes",
          "device_tokens",
          "passkey",
          "pond_keys",
          "records",
          "schema_migrations",
          "session",
          "shared_collections",
          "user",
          "verification",
        ]),
      );
      expect(migratedIds(db)).toHaveLength(SCHEMA_VERSION);
      const indexes = db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'index'")
        .pluck()
        .all() as string[];
      expect(indexes).toEqual(
        expect.arrayContaining([
          "boards_owner_user_id_unique",
          "changes_board_created",
          "pond_keys_board_version",
          "device_tokens_user",
          "device_connect_codes_user",
          "shared_collections_owner",
        ]),
      );
    } finally {
      db.close();
    }
  });

  it("adopts a legacy database without losing boards, records, or changes", () => {
    const db = new Database(":memory:");
    try {
      db.exec(legacySchema);
      db.prepare("INSERT INTO boards (id, auth_hash, created_at) VALUES (?, ?, ?)").run(
        "board_legacy1",
        "hash",
        1,
      );
      db.prepare(
        "INSERT INTO records (board_id, id, updated_at, deleted, nonce, ciphertext) VALUES (?, ?, ?, ?, ?, ?)",
      ).run("board_legacy1", "pin-1", 10, 0, "nonce", "ciphertext");
      db.prepare(
        "INSERT INTO changes (board_id, record_id, updated_at, deleted, nonce, ciphertext) VALUES (?, ?, ?, ?, ?, ?)",
      ).run("board_legacy1", "pin-1", 10, 0, "nonce", "ciphertext");

      expect(migrate(db)).toBe(SCHEMA_VERSION);

      expect(db.prepare("SELECT id FROM boards").pluck().all()).toEqual(["board_legacy1"]);
      expect(db.prepare("SELECT id FROM records").pluck().all()).toEqual(["pin-1"]);
      expect(db.prepare("SELECT record_id FROM changes").pluck().all()).toEqual(["pin-1"]);
      expect(getSchemaVersion(db)).toBe(SCHEMA_VERSION);

      // Migration 003 preserves the legacy row as an unowned synced pond and
      // backfills the quota baseline from the stored ciphertext.
      expect(
        db
          .prepare(
            "SELECT auth_hash, owner_user_id, state, key_version, bytes_used FROM boards WHERE id = ?",
          )
          .get("board_legacy1"),
      ).toEqual({
        auth_hash: "hash",
        owner_user_id: null,
        state: "synced",
        key_version: 0,
        bytes_used: "nonce".length + "ciphertext".length,
      });
      expect(db.prepare("SELECT size_bytes FROM records").pluck().get()).toBe(
        "nonce".length + "ciphertext".length,
      );
      expect(db.prepare("SELECT created_at FROM changes").pluck().get()).toBe(0);
    } finally {
      db.close();
    }
  });

  it("allows a null legacy hash and enforces one owned pond per account", () => {
    const db = new Database(":memory:");
    try {
      db.pragma("foreign_keys = ON");
      migrate(db);
      const insertUser = db.prepare(
        `INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt")
         VALUES (?, ?, ?, 1, ?, ?)`,
      );
      insertUser.run("user_one", "One", "one@example.com", "2026-01-01", "2026-01-01");

      const insertBoard = db.prepare(
        "INSERT INTO boards (id, auth_hash, created_at, owner_user_id) VALUES (?, ?, ?, ?)",
      );
      insertBoard.run("board_owned1", null, 1, "user_one");
      expect(() => insertBoard.run("board_owned2", null, 2, "user_one")).toThrow(/UNIQUE/);

      // Multiple unowned legacy boards remain allowed.
      insertBoard.run("board_legacy2", "hash-a", 3, null);
      insertBoard.run("board_legacy3", "hash-b", 4, null);
    } finally {
      db.close();
    }
  });

  it("is idempotent and preserves rows on a second run", () => {
    const db = new Database(":memory:");
    try {
      migrate(db);
      db.prepare("INSERT INTO boards (id, auth_hash, created_at) VALUES (?, ?, ?)").run(
        "board_idempotent",
        "hash",
        2,
      );
      const applied = migratedIds(db);

      expect(migrate(db)).toBe(0);
      expect(migratedIds(db)).toEqual(applied);
      expect(db.prepare("SELECT id FROM boards").pluck().all()).toEqual(["board_idempotent"]);
      expect(getSchemaVersion(db)).toBe(SCHEMA_VERSION);
    } finally {
      db.close();
    }
  });

  it("rejects a database from a newer schema version", () => {
    const db = new Database(":memory:");
    try {
      migrate(db);
      db.pragma(`user_version = ${SCHEMA_VERSION + 1}`);
      expect(() => migrate(db)).toThrow(/newer than this build/);
    } finally {
      db.close();
    }
  });
});
