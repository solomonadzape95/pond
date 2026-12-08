import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { hashAuthToken } from "@pinboard/core";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The Better Auth session lookup is the only third-party boundary mocked here.
 * Everything below it (principal resolution, board ownership, quotas, device
 * tokens, deletion) runs against the real migration/schema/helpers.
 */
vi.mock("./auth", () => ({
  auth: {
    api: {
      getSession: async ({ headers }: { headers: Headers }) => {
        const userId = headers.get("x-test-user");
        return userId ? { user: { id: userId }, session: { id: "test-session" } } : null;
      },
    },
  },
}));

const file = path.join(os.tmpdir(), `pinboard-authz-${process.pid}-${Date.now()}.db`);
const BASE = "http://localhost:3000";

type DbModule = typeof import("./db");
type PondsModule = typeof import("./ponds");
type DevicesModule = typeof import("./devices");
type PondsRoute = typeof import("../../app/api/ponds/route");
type KeysRoute = typeof import("../../app/api/ponds/keys/route");
type DevicesRoute = typeof import("../../app/api/devices/route");
type DeviceRoute = typeof import("../../app/api/devices/[id]/route");
type ConnectRoute = typeof import("../../app/api/devices/connect/route");
type RedeemRoute = typeof import("../../app/api/devices/connect/redeem/route");
type AccountRoute = typeof import("../../app/api/account/route");
type ExportRoute = typeof import("../../app/api/account/export/route");
type BoardsRoute = typeof import("../../app/api/boards/[boardId]/route");
type RecordsRoute = typeof import("../../app/api/boards/[boardId]/records/route");

let db: DbModule;
let ponds: PondsModule;
let devices: DevicesModule;
let pondsRoute: PondsRoute;
let keysRoute: KeysRoute;
let devicesRoute: DevicesRoute;
let deviceRoute: DeviceRoute;
let connectRoute: ConnectRoute;
let redeemRoute: RedeemRoute;
let accountRoute: AccountRoute;
let exportRoute: ExportRoute;
let boardsRoute: BoardsRoute;
let recordsRoute: RecordsRoute;

beforeAll(async () => {
  process.env.DATABASE_PATH = file;
  process.env.BETTER_AUTH_URL = BASE;
  process.env.CORS_ORIGIN = BASE;

  db = await import("./db");
  ponds = await import("./ponds");
  devices = await import("./devices");
  pondsRoute = await import("../../app/api/ponds/route");
  keysRoute = await import("../../app/api/ponds/keys/route");
  devicesRoute = await import("../../app/api/devices/route");
  deviceRoute = await import("../../app/api/devices/[id]/route");
  connectRoute = await import("../../app/api/devices/connect/route");
  redeemRoute = await import("../../app/api/devices/connect/redeem/route");
  accountRoute = await import("../../app/api/account/route");
  exportRoute = await import("../../app/api/account/export/route");
  boardsRoute = await import("../../app/api/boards/[boardId]/route");
  recordsRoute = await import("../../app/api/boards/[boardId]/records/route");
});

afterAll(() => {
  try {
    db.getDb().close();
  } finally {
    const globalRef = globalThis as typeof globalThis & { __pinboardDb?: unknown };
    delete globalRef.__pinboardDb;
  }
  for (const suffix of ["", "-wal", "-shm"]) fs.rmSync(`${file}${suffix}`, { force: true });
});

const createUser = (id: string): void => {
  db.getDb()
    .prepare(
      `INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt")
       VALUES (?, ?, ?, 1, ?, ?)`,
    )
    .run(id, id, `${id}@example.com`, "2026-01-01T00:00:00.000Z", "2026-01-01T00:00:00.000Z");
};

const request = (
  method: string,
  pathname: string,
  options: {
    user?: string;
    token?: string;
    origin?: string;
    body?: unknown;
  } = {},
): Request => {
  const headers = new Headers();
  if (options.user) headers.set("x-test-user", options.user);
  if (options.token) headers.set("authorization", `Bearer ${options.token}`);
  if (options.origin) headers.set("origin", options.origin);
  if (options.body !== undefined) headers.set("content-type", "application/json");

  return new Request(new URL(pathname, BASE), {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
};

const boardParams = (boardId: string) => ({ params: Promise.resolve({ boardId }) });
const deviceParams = (id: string) => ({ params: Promise.resolve({ id }) });

const createPond = async (userId: string, name = "Pond") => {
  const response = await pondsRoute.POST(
    request("POST", "/api/ponds", { user: userId, origin: BASE, body: { name } }),
  );
  expect(response.status).toBe(201);
  return ((await response.json()) as { pond: { id: string } }).pond;
};

const pushRecord = async (
  boardId: string,
  options: { user?: string; token?: string },
  record: { id: string; updatedAt: number; nonce?: string; ciphertext?: string; deleted?: boolean },
) => {
  return recordsRoute.POST(
    request("POST", `/api/boards/${boardId}/records`, {
      ...options,
      origin: options.user ? BASE : undefined,
      body: {
        records: [
          {
            id: record.id,
            updatedAt: record.updatedAt,
            deleted: record.deleted ?? false,
            nonce: record.nonce ?? "nonce",
            ciphertext: record.ciphertext ?? "ciphertext",
          },
        ],
      },
    }),
    boardParams(boardId),
  );
};

const b64 = (bytes: number, fill: number): string => Buffer.alloc(bytes, fill).toString("base64url");

const recoveryWrap = {
  version: 1,
  kdf: "recovery-hkdf-sha256",
  kdfSalt: b64(32, 1),
  nonce: b64(12, 2),
  wrappedKey: b64(48, 3),
};

const prfWrap = {
  ...recoveryWrap,
  kdf: "prf-hkdf-sha256",
  prfSalt: b64(32, 4),
  credentialId: b64(16, 5),
};

const count = (sql: string, ...params: Array<string | number>): number =>
  db.getDb().prepare(sql).pluck().get(...params) as number;

describe("account ponds", () => {
  it("creates exactly one pond per account and returns it on GET", async () => {
    createUser("pond_user");

    const pond = await createPond("pond_user", "First pond");
    expect(pond.id).toMatch(/^[A-Za-z0-9_-]{8,64}$/);

    const second = await pondsRoute.POST(
      request("POST", "/api/ponds", { user: "pond_user", origin: BASE, body: { name: "Second" } }),
    );
    expect(second.status).toBe(409);

    const got = await pondsRoute.GET(request("GET", "/api/ponds", { user: "pond_user" }));
    expect(got.status).toBe(200);
    const body = (await got.json()) as { pond: { id: string; name: string; owner?: string } };
    expect(body.pond).toMatchObject({ id: pond.id, name: "First pond" });
    expect(body.pond.owner).toBeUndefined();

    const dbRow = db
      .getDb()
      .prepare("SELECT auth_hash, owner_user_id FROM boards WHERE id = ?")
      .get(pond.id) as { auth_hash: string | null; owner_user_id: string };
    expect(dbRow).toEqual({ auth_hash: null, owner_user_id: "pond_user" });
  });

  it("rejects cross-site cookie mutations but accepts the trusted origin", async () => {
    createUser("csrf_user");

    const blocked = await pondsRoute.POST(
      request("POST", "/api/ponds", {
        user: "csrf_user",
        origin: "https://evil.example",
        body: { name: "Nope" },
      }),
    );
    expect(blocked.status).toBe(403);

    const allowed = await pondsRoute.POST(
      request("POST", "/api/ponds", { user: "csrf_user", origin: BASE, body: { name: "Yes" } }),
    );
    expect(allowed.status).toBe(201);
  });
});

describe("board authorization", () => {
  it("prevents account A from reading or writing account B's pond", async () => {
    createUser("owner_a");
    createUser("owner_b");
    const pondA = await createPond("owner_a", "A");
    const pondB = await createPond("owner_b", "B");

    const seed = await pushRecord(pondA.id, { user: "owner_a" }, { id: "a-pin", updatedAt: 1 });
    expect(seed.status).toBe(200);

    const readAsB = await recordsRoute.GET(
      request("GET", `/api/boards/${pondA.id}/records?sinceSeq=0`, { user: "owner_b" }),
      boardParams(pondA.id),
    );
    expect(readAsB.status).toBe(403);

    const writeAsB = await pushRecord(pondA.id, { user: "owner_b" }, { id: "b-pin", updatedAt: 2 });
    expect(writeAsB.status).toBe(403);

    const deviceIssue = await devicesRoute.POST(
      request("POST", "/api/devices", { user: "owner_b", origin: BASE, body: { label: "B device" } }),
    );
    expect(deviceIssue.status).toBe(201);
    const { token } = (await deviceIssue.json()) as { token: string };

    const deviceOnA = await recordsRoute.GET(
      request("GET", `/api/boards/${pondA.id}/records?sinceSeq=0`, { token }),
      boardParams(pondA.id),
    );
    expect(deviceOnA.status).toBe(403);

    const deviceOnB = await recordsRoute.GET(
      request("GET", `/api/boards/${pondB.id}/records?sinceSeq=0`, { token }),
      boardParams(pondB.id),
    );
    expect(deviceOnB.status).toBe(200);

    const readAAsA = await recordsRoute.GET(
      request("GET", `/api/boards/${pondA.id}/records?sinceSeq=0`, { user: "owner_a" }),
      boardParams(pondA.id),
    );
    expect(readAAsA.status).toBe(200);
  });

  it("keeps unowned legacy boards on the old bearer and allows one claim", async () => {
    createUser("claim_user");
    createUser("thief_user");
    const boardId = "legacy_board_test1";
    const authToken = "legacy-sync-secret";
    const authHash = await hashAuthToken(authToken);

    const register = await boardsRoute.PUT(
      request("PUT", `/api/boards/${boardId}`, { body: { authHash } }),
      boardParams(boardId),
    );
    expect(register.status).toBe(204);

    const legacyRead = await recordsRoute.GET(
      request("GET", `/api/boards/${boardId}/records?sinceSeq=0`, { token: authToken }),
      boardParams(boardId),
    );
    expect(legacyRead.status).toBe(200);

    const legacyPush = await pushRecord(
      boardId,
      { token: authToken },
      { id: "legacy-pin", updatedAt: 1 },
    );
    expect(legacyPush.status).toBe(200);
    const legacyAfterPush = await recordsRoute.GET(
      request("GET", `/api/boards/${boardId}/records?sinceSeq=0`, { token: authToken }),
      boardParams(boardId),
    );
    expect(((await legacyAfterPush.json()) as { records: unknown[] }).records).toHaveLength(1);

    const wrongBearer = await recordsRoute.GET(
      request("GET", `/api/boards/${boardId}/records?sinceSeq=0`, { token: "wrong" }),
      boardParams(boardId),
    );
    expect(wrongBearer.status).toBe(401);

    const claim = await boardsRoute.PUT(
      request("PUT", `/api/boards/${boardId}`, {
        user: "claim_user",
        origin: BASE,
        body: { authHash },
      }),
      boardParams(boardId),
    );
    expect(claim.status).toBe(204);

    const afterClaim = await recordsRoute.GET(
      request("GET", `/api/boards/${boardId}/records?sinceSeq=0`, { token: authToken }),
      boardParams(boardId),
    );
    expect(afterClaim.status).toBe(401);

    const legacyWriteAfterClaim = await pushRecord(
      boardId,
      { token: authToken },
      { id: "legacy-pin-2", updatedAt: 2 },
    );
    expect(legacyWriteAfterClaim.status).toBe(401);

    const ownerRead = await recordsRoute.GET(
      request("GET", `/api/boards/${boardId}/records?sinceSeq=0`, { user: "claim_user" }),
      boardParams(boardId),
    );
    expect(ownerRead.status).toBe(200);
    expect(((await ownerRead.json()) as { records: unknown[] }).records).toHaveLength(1);

    const stolen = await boardsRoute.PUT(
      request("PUT", `/api/boards/${boardId}`, {
        user: "thief_user",
        origin: BASE,
        body: { authHash },
      }),
      boardParams(boardId),
    );
    expect(stolen.status).toBe(403);

    expect(db.registerBoard(boardId, authHash)).toBe("unauthorized");
    expect(ponds.claimLegacyBoard("thief_user", boardId, authHash)).toBe("conflict");

    // The account already has the claimed pond, so account creation is still
    // limited to one pond per user.
    const secondPond = await pondsRoute.POST(
      request("POST", "/api/ponds", { user: "claim_user", origin: BASE, body: {} }),
    );
    expect(secondPond.status).toBe(409);
  });

  it("rejects a wrong legacy hash without claiming", async () => {
    createUser("wrong_hash_user");
    const boardId = "legacy_board_test2";
    const authHash = await hashAuthToken("correct-secret");

    await boardsRoute.PUT(
      request("PUT", `/api/boards/${boardId}`, { body: { authHash } }),
      boardParams(boardId),
    );

    const wrong = await boardsRoute.PUT(
      request("PUT", `/api/boards/${boardId}`, {
        user: "wrong_hash_user",
        origin: BASE,
        body: { authHash: await hashAuthToken("wrong-secret") },
      }),
      boardParams(boardId),
    );
    expect(wrong.status).toBe(401);

    const row = db
      .getDb()
      .prepare("SELECT owner_user_id FROM boards WHERE id = ?")
      .get(boardId) as { owner_user_id: string | null };
    expect(row.owner_user_id).toBeNull();
  });
});

describe("device tokens", () => {
  it("stores only a hash, scopes tokens to a board, and honours revocation/expiry", async () => {
    createUser("device_user");
    const pond = await createPond("device_user", "Device pond");

    const issue = await devicesRoute.POST(
      request("POST", "/api/devices", {
        user: "device_user",
        origin: BASE,
        body: { label: "Laptop" },
      }),
    );
    expect(issue.status).toBe(201);
    const issued = (await issue.json()) as {
      token: string;
      device: { id: string; label: string; boardId: string };
    };
    expect(issued.token.startsWith("pond_dev_")).toBe(true);
    expect(issued.device).toMatchObject({ label: "Laptop", boardId: pond.id });

    const stored = db
      .getDb()
      .prepare("SELECT token_hash FROM device_tokens WHERE id = ?")
      .pluck()
      .get(issued.device.id) as string;
    expect(stored).not.toBe(issued.token);
    expect(stored).toBe(
      createHash("sha256").update(`pond-device:${issued.token}`).digest("base64url"),
    );

    const allowed = await recordsRoute.GET(
      request("GET", `/api/boards/${pond.id}/records?sinceSeq=0`, { token: issued.token }),
      boardParams(pond.id),
    );
    expect(allowed.status).toBe(200);

    const revoke = await deviceRoute.DELETE(
      request("DELETE", `/api/devices/${issued.device.id}`, { user: "device_user", origin: BASE }),
      deviceParams(issued.device.id),
    );
    expect(revoke.status).toBe(204);

    const revoked = await recordsRoute.GET(
      request("GET", `/api/boards/${pond.id}/records?sinceSeq=0`, { token: issued.token }),
      boardParams(pond.id),
    );
    expect(revoked.status).toBe(401);

    const expiredIssue = await devices.issueDeviceToken("device_user", pond.id, { label: "Expired" });
    db.getDb()
      .prepare("UPDATE device_tokens SET expires_at = ? WHERE id = ?")
      .run(Date.now() - 1_000, expiredIssue.device.id);
    const expired = await recordsRoute.GET(
      request("GET", `/api/boards/${pond.id}/records?sinceSeq=0`, { token: expiredIssue.token }),
      boardParams(pond.id),
    );
    expect(expired.status).toBe(401);

    const list = await devicesRoute.GET(request("GET", "/api/devices", { user: "device_user" }));
    const listBody = (await list.json()) as { devices: Array<{ id: string; revokedAt: number | null }> };
    expect(listBody.devices.find((device) => device.id === issued.device.id)?.revokedAt).toBeTypeOf(
      "number",
    );
  });

  it("redeems a one-time connect code and rejects the second use", async () => {
    createUser("connect_user");
    createPond("connect_user", "Connect pond");

    const issue = await connectRoute.POST(
      request("POST", "/api/devices/connect", { user: "connect_user", origin: BASE, body: {} }),
    );
    expect(issue.status).toBe(201);
    const { code } = (await issue.json()) as { code: string };
    const redeem = await redeemRoute.POST(
      request("POST", "/api/devices/connect/redeem", { body: { code, label: "Extension" } }),
    );
    expect(redeem.status).toBe(201);
    const redeemed = (await redeem.json()) as {
      token: string;
      boardId: string;
      device: { label: string };
    };
    expect(redeemed.token.startsWith("pond_dev_")).toBe(true);
    expect(redeemed.device.label).toBe("Extension");

    const reuse = await redeemRoute.POST(
      request("POST", "/api/devices/connect/redeem", { body: { code } }),
    );
    expect(reuse.status).toBe(401);

    const expiredIssue = await connectRoute.POST(
      request("POST", "/api/devices/connect", { user: "connect_user", origin: BASE, body: {} }),
    );
    const expiredCode = ((await expiredIssue.json()) as { code: string }).code;
    db.getDb()
      .prepare("UPDATE device_connect_codes SET expires_at = ? WHERE code_hash = ?")
      .run(Date.now() - 1, devices.hashConnectCode(expiredCode));
    const expired = await redeemRoute.POST(
      request("POST", "/api/devices/connect/redeem", { body: { code: expiredCode } }),
    );
    expect(expired.status).toBe(401);
  });
});

describe("quotas", () => {
  it("rejects over-limit pushes without moving bytes_used or writing rows", async () => {
    createUser("quota_user");
    const pond = await createPond("quota_user", "Quota pond");

    const first = await pushRecord(pond.id, { user: "quota_user" }, { id: "small", updatedAt: 1 });
    expect(first.status).toBe(200);

    const board = db
      .getDb()
      .prepare("SELECT bytes_used FROM boards WHERE id = ?")
      .get(pond.id) as { bytes_used: number };
    expect(board.bytes_used).toBe("nonce".length + "ciphertext".length);

    db.getDb()
      .prepare("UPDATE boards SET bytes_used = ? WHERE id = ?")
      .run(ponds.POND_QUOTA.maxBytes - 4, pond.id);

    const rejected = await pushRecord(
      pond.id,
      { user: "quota_user" },
      { id: "too-big", updatedAt: 2, ciphertext: "x" },
    );
    expect(rejected.status).toBe(507);

    const after = db
      .getDb()
      .prepare("SELECT bytes_used FROM boards WHERE id = ?")
      .get(pond.id) as { bytes_used: number };
    expect(after.bytes_used).toBe(ponds.POND_QUOTA.maxBytes - 4);
    expect(count("SELECT COUNT(*) FROM records WHERE board_id = ?", pond.id)).toBe(1);
    expect(count("SELECT COUNT(*) FROM changes WHERE board_id = ?", pond.id)).toBe(1);

    expect(() =>
      db.pushChanges(pond.id, [
        {
          id: "oversized",
          updatedAt: 3,
          deleted: false,
          nonce: "nonce",
          ciphertext: "a".repeat(600_000),
        },
      ]),
    ).toThrow(ponds.QuotaExceededError);
    expect(count("SELECT COUNT(*) FROM records WHERE board_id = ?", pond.id)).toBe(1);
  });
});

describe("key wraps", () => {
  it("stores only validated ciphertext wraps and rejects plaintext key fields", async () => {
    createUser("key_user");
    const keyPond = await createPond("key_user", "Key pond");
    expect(keyPond.id).toMatch(/^[A-Za-z0-9_-]{8,64}$/);

    const put = await keysRoute.PUT(
      request("PUT", "/api/ponds/keys", {
        user: "key_user",
        origin: BASE,
        body: { wraps: [recoveryWrap] },
      }),
    );
    expect(put.status).toBe(200);

    const withPrf = await keysRoute.PUT(
      request("PUT", "/api/ponds/keys", {
        user: "key_user",
        origin: BASE,
        body: { wraps: [prfWrap] },
      }),
    );
    expect(withPrf.status).toBe(200);

    // Replaying the same wrap is idempotent.
    const replay = await keysRoute.PUT(
      request("PUT", "/api/ponds/keys", {
        user: "key_user",
        origin: BASE,
        body: { wraps: [prfWrap] },
      }),
    );
    expect(replay.status).toBe(200);
    const replayBody = (await replay.json()) as { keys: unknown[]; keyVersion: number };
    expect(replayBody.keys).toHaveLength(2);
    expect(replayBody.keyVersion).toBe(1);

    const get = await keysRoute.GET(request("GET", "/api/ponds/keys", { user: "key_user" }));
    const getBody = (await get.json()) as {
      keys: Array<{ kdf: string; credentialId: string | null; wrappedKey: string }>;
    };
    expect(getBody.keys).toHaveLength(2);
    expect(getBody.keys.find((key) => key.kdf === "recovery-hkdf-sha256")?.credentialId).toBeNull();
    expect(getBody.keys.find((key) => key.kdf === "prf-hkdf-sha256")?.credentialId).toBe(
      prfWrap.credentialId,
    );

    for (const extra of [{ dek: "plaintext" }, { recoveryCode: "ABCD" }, { prfOutput: "AAAA" }]) {
      const rejected = await keysRoute.PUT(
        request("PUT", "/api/ponds/keys", {
          user: "key_user",
          origin: BASE,
          body: { wraps: [{ ...recoveryWrap, ...extra }] },
        }),
      );
      expect(rejected.status).toBe(400);
    }

    const missingCredential = await keysRoute.PUT(
      request("PUT", "/api/ponds/keys", {
        user: "key_user",
        origin: BASE,
        body: { wraps: [{ ...prfWrap, credentialId: undefined }] },
      }),
    );
    expect(missingCredential.status).toBe(400);
  });
});

describe("account lifecycle", () => {
  it("exports ciphertext only", async () => {
    createUser("export_user");
    const pond = await createPond("export_user", "Export pond");
    await pushRecord(pond.id, { user: "export_user" }, { id: "export-pin", updatedAt: 1 });
    await keysRoute.PUT(
      request("PUT", "/api/ponds/keys", {
        user: "export_user",
        origin: BASE,
        body: { wraps: [recoveryWrap] },
      }),
    );
    const issued = await devicesRoute.POST(
      request("POST", "/api/devices", { user: "export_user", origin: BASE, body: {} }),
    );
    const token = ((await issued.json()) as { token: string }).token;

    const response = await exportRoute.GET(
      request("GET", "/api/account/export", { user: "export_user" }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toContain("pond-export.json");

    const text = await response.text();
    expect(text).not.toContain(token);
    expect(text).not.toContain("token_hash");
    expect(text).not.toContain("auth_hash");
    expect(text).not.toContain("code_hash");

    const body = JSON.parse(text) as {
      format: string;
      boards: Array<{
        records: Array<{ ciphertext: string }>;
        keys: Array<{ wrappedKey: string }>;
      }>;
      devices: unknown[];
    };
    expect(body.format).toBe("pond-export-v1");
    expect(body.boards[0]?.records[0]?.ciphertext).toBe("ciphertext");
    expect(body.boards[0]?.keys[0]?.wrappedKey).toBe(recoveryWrap.wrappedKey);
    expect(body.devices).toHaveLength(1);
  });

  it("deletes boards, records, changes, keys, tokens, codes, and the auth user", async () => {
    createUser("delete_user");
    createUser("keep_user");
    const doomed = await createPond("delete_user", "Doomed");
    const kept = await createPond("keep_user", "Kept");

    await pushRecord(doomed.id, { user: "delete_user" }, { id: "doomed-pin", updatedAt: 1 });
    await pushRecord(kept.id, { user: "keep_user" }, { id: "kept-pin", updatedAt: 1 });
    await keysRoute.PUT(
      request("PUT", "/api/ponds/keys", {
        user: "delete_user",
        origin: BASE,
        body: { wraps: [recoveryWrap] },
      }),
    );
    await devicesRoute.POST(
      request("POST", "/api/devices", { user: "delete_user", origin: BASE, body: {} }),
    );
    await connectRoute.POST(
      request("POST", "/api/devices/connect", { user: "delete_user", origin: BASE, body: {} }),
    );

    // Better Auth rows must fall with the user through the vendored cascades.
    db.getDb()
      .prepare(
        `INSERT INTO "session" (id, "expiresAt", token, "createdAt", "updatedAt", "userId")
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run("delete_session", "2027-01-01", "delete-token", "2026-01-01", "2026-01-01", "delete_user");
    db.getDb()
      .prepare(
        `INSERT INTO "account" (id, "accountId", "providerId", "userId", "createdAt", "updatedAt")
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run("delete_account", "delete_user", "credential", "delete_user", "2026-01-01", "2026-01-01");
    db.getDb()
      .prepare(
        `INSERT INTO "verification" (id, identifier, value, "expiresAt", "createdAt", "updatedAt")
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run("delete_verification", "delete_user@example.com", "x", "2027-01-01", "2026-01-01", "2026-01-01");

    const response = await accountRoute.DELETE(
      request("DELETE", "/api/account", { user: "delete_user", origin: BASE }),
    );
    expect(response.status).toBe(200);

    expect(count(`SELECT COUNT(*) FROM "user" WHERE id = ?`, "delete_user")).toBe(0);
    expect(count(`SELECT COUNT(*) FROM "session" WHERE "userId" = ?`, "delete_user")).toBe(0);
    expect(count(`SELECT COUNT(*) FROM "account" WHERE "userId" = ?`, "delete_user")).toBe(0);
    expect(count(`SELECT COUNT(*) FROM "verification" WHERE identifier = ?`, "delete_user@example.com")).toBe(0);
    expect(count("SELECT COUNT(*) FROM boards WHERE id = ?", doomed.id)).toBe(0);
    expect(count("SELECT COUNT(*) FROM records WHERE board_id = ?", doomed.id)).toBe(0);
    expect(count("SELECT COUNT(*) FROM changes WHERE board_id = ?", doomed.id)).toBe(0);
    expect(count("SELECT COUNT(*) FROM pond_keys WHERE board_id = ?", doomed.id)).toBe(0);
    expect(count("SELECT COUNT(*) FROM device_tokens WHERE user_id = ?", "delete_user")).toBe(0);
    expect(count("SELECT COUNT(*) FROM device_connect_codes WHERE user_id = ?", "delete_user")).toBe(0);
    expect(
      count(
        "SELECT COUNT(*) FROM auth_audit WHERE user_id = ? AND event = 'account.delete'",
        "delete_user",
      ),
    ).toBe(1);

    expect(count(`SELECT COUNT(*) FROM "user" WHERE id = ?`, "keep_user")).toBe(1);
    expect(count("SELECT COUNT(*) FROM boards WHERE id = ?", kept.id)).toBe(1);
    expect(count("SELECT COUNT(*) FROM records WHERE board_id = ?", kept.id)).toBe(1);
    expect(count("SELECT COUNT(*) FROM changes WHERE board_id = ?", kept.id)).toBe(1);
  });

  it("rejects device tokens on session-only endpoints", async () => {
    createUser("session_only_user");
    const pond = await createPond("session_only_user", "Session only");
    const issued = await devices.issueDeviceToken("session_only_user", pond.id);

    const devicesAsDevice = await devicesRoute.GET(
      request("GET", "/api/devices", { token: issued.token }),
    );
    expect(devicesAsDevice.status).toBe(401);

    // Devices may read their own board's opaque wraps, but never write them.
    const keysAsDevice = await keysRoute.GET(
      request("GET", "/api/ponds/keys", { token: issued.token }),
    );
    expect(keysAsDevice.status).toBe(200);
    expect(((await keysAsDevice.json()) as { boardId: string }).boardId).toBe(pond.id);

    const putAsDevice = await keysRoute.PUT(
      request("PUT", "/api/ponds/keys", { token: issued.token, body: { wraps: [{}] } }),
    );
    expect(putAsDevice.status).toBe(401);

    devices.revokeDeviceToken("session_only_user", issued.device.id);
    const keysAsRevoked = await keysRoute.GET(
      request("GET", "/api/ponds/keys", { token: issued.token }),
    );
    expect(keysAsRevoked.status).toBe(401);
  });
});
