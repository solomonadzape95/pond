import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashAuthToken } from "@pinboard/core";

const file = path.join(os.tmpdir(), `pinboard-test-${Date.now()}.db`);

type DbModule = typeof import("./db");
let db: DbModule;

beforeAll(async () => {
  process.env.DATABASE_PATH = file;
  db = await import("./db");
});

afterAll(() => {
  db.getDb().close();
  for (const suffix of ["", "-wal", "-shm"]) fs.rmSync(`${file}${suffix}`, { force: true });
});

describe("boards", () => {
  it("creates a board and validates its auth hash", async () => {
    const authHash = await hashAuthToken("token-one");
    expect(db.registerBoard("board_12345678", authHash)).toBe("created");
    expect(db.registerBoard("board_12345678", authHash)).toBe("ok");
    expect(db.registerBoard("board_12345678", await hashAuthToken("wrong-token"))).toBe("unauthorized");
  });

  it("verifies a bearer token", async () => {
    const authHash = await hashAuthToken("token-two");
    db.registerBoard("board_abcdefgh", authHash);
    expect(db.verifyBoardToken("board_abcdefgh", "token-two")).toBe(true);
    expect(db.verifyBoardToken("board_abcdefgh", "wrong")).toBe(false);
  });
});

describe("records", () => {
  it("pushes, pulls, skips older updates, and syncs tombstones", async () => {
    const boardId = "board_records1";
    const authHash = await hashAuthToken("records-token");
    db.registerBoard(boardId, authHash);

    const record = { id: "pin-1", updatedAt: 100, deleted: false, nonce: "nonce", ciphertext: "ciphertext" };
    expect(db.pushChanges(boardId, [record])).toBe(1);

    const first = db.pullChanges(boardId, 0);
    expect(first.records).toHaveLength(1);
    expect(first.records[0]).toMatchObject({ record_id: "pin-1", updated_at: 100, deleted: 0 });
    expect(first.seq).toBeGreaterThan(0);

    expect(db.pushChanges(boardId, [{ ...record, updatedAt: 50 }])).toBe(0);

    expect(db.pushChanges(boardId, [{ ...record, updatedAt: 200, deleted: true }])).toBe(1);
    const second = db.pullChanges(boardId, first.seq);
    expect(second.records).toHaveLength(1);
    expect(second.records[0]).toMatchObject({ record_id: "pin-1", updated_at: 200, deleted: 1 });
  });
});
