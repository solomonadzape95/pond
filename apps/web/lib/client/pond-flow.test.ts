import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  base64UrlToBytes,
  bytesToBase64Url,
  generatePondDek,
  generateRecoveryCode,
  unwrapDekWithRecovery,
  wrapDekWithPrf,
  wrapDekWithRecovery,
  type WrapBlob,
} from "@pinboard/core";
import {
  ApiError,
  createPond,
  getAccountPond,
  listPondKeys,
  putPondKeys,
  type AccountPond,
  type PondKey,
} from "./api";
import { forgetDek, sealDek, unsealDek } from "./keyring";
import {
  createPondKey,
  deleteLocalPondKeys,
  ensureAccountPond,
  findPrfWraps,
  loadRecoveryWraps,
  PondFlowError,
  unlockPond,
  unlockWithRecovery,
} from "./pond-flow";

vi.mock("./api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./api")>();
  return {
    ...actual,
    createPond: vi.fn(),
    getAccountPond: vi.fn(),
    listPondKeys: vi.fn(),
    putPondKeys: vi.fn(),
  };
});

vi.mock("./keyring", () => ({
  sealDek: vi.fn(),
  unsealDek: vi.fn(),
  forgetDek: vi.fn(),
}));

const BOARD_ID = "board-1";
const LOCAL_POND_ID = "local-1";

const accountPond = (overrides: Partial<AccountPond> = {}): AccountPond => ({
  id: BOARD_ID,
  name: null,
  state: "synced",
  keyVersion: 1,
  bytesUsed: 0,
  claimedAt: null,
  createdAt: 1,
  ...overrides,
});

const keyRow = (wrap: WrapBlob, overrides: Partial<PondKey> = {}): PondKey => ({
  id: "key-1",
  version: wrap.version,
  kdf: wrap.kdf,
  kdfSalt: wrap.kdfSalt,
  wrapAlg: "AES-GCM-256",
  nonce: wrap.nonce,
  wrappedKey: wrap.wrappedKey,
  prfSalt: wrap.kdf === "prf-hkdf-sha256" ? wrap.prfSalt : null,
  credentialId: wrap.kdf === "prf-hkdf-sha256" ? wrap.credentialId : null,
  createdAt: 1,
  revokedAt: null,
  ...overrides,
});

const mockKeys = (keys: PondKey[], boardId = BOARD_ID): void => {
  vi.mocked(listPondKeys).mockResolvedValue({ boardId, keyVersion: 1, keys });
};

const errorFrom = async (promise: Promise<unknown>): Promise<unknown> =>
  promise.then(
    () => {
      throw new Error("Expected the promise to reject");
    },
    (error: unknown) => error,
  );

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getAccountPond).mockResolvedValue(null);
  vi.mocked(createPond).mockResolvedValue(accountPond());
  vi.mocked(listPondKeys).mockResolvedValue({
    boardId: BOARD_ID,
    keyVersion: 1,
    keys: [],
  });
  vi.mocked(putPondKeys).mockResolvedValue({
    boardId: BOARD_ID,
    keyVersion: 1,
    keys: [],
  });
  vi.mocked(sealDek).mockResolvedValue(true);
  vi.mocked(unsealDek).mockResolvedValue(null);
  vi.mocked(forgetDek).mockResolvedValue(undefined);
});

describe("ensureAccountPond", () => {
  it("reuses the existing account pond", async () => {
    vi.mocked(getAccountPond).mockResolvedValue(accountPond({ name: "Focus" }));

    await expect(ensureAccountPond()).resolves.toMatchObject({
      id: BOARD_ID,
      name: "Focus",
    });
    expect(createPond).not.toHaveBeenCalled();
  });

  it("creates a pond when the account has none", async () => {
    vi.mocked(createPond).mockResolvedValue(
      accountPond({ id: "board-new", name: "Focus" }),
    );

    await expect(ensureAccountPond("Focus")).resolves.toMatchObject({
      id: "board-new",
    });
    expect(createPond).toHaveBeenCalledWith("Focus");
  });

  it("re-reads after a concurrent create wins the race", async () => {
    vi.mocked(getAccountPond)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(accountPond());
    vi.mocked(createPond).mockRejectedValueOnce(
      new ApiError(409, "conflict", "account already has a pond"),
    );

    await expect(ensureAccountPond()).resolves.toMatchObject({ id: BOARD_ID });
    expect(getAccountPond).toHaveBeenCalledTimes(2);
  });
});

describe("createPondKey", () => {
  it("creates a 32-byte DEK, a usable recovery wrap, and seals the DEK", async () => {
    const created = await createPondKey(BOARD_ID, LOCAL_POND_ID);

    expect(base64UrlToBytes(created.dek)).toHaveLength(32);
    expect(created.recoveryCode).toMatch(/^[A-Z2-7]{4}(?:-[A-Z2-7]{4}){7}$/);
    expect(created.wrap.kdf).toBe("recovery-hkdf-sha256");
    expect(created.sealed).toBe(true);

    expect(putPondKeys).toHaveBeenCalledTimes(1);
    const sent = vi.mocked(putPondKeys).mock.calls[0][0];
    expect(sent).toEqual([created.wrap]);
    expect(JSON.stringify(sent)).not.toContain(created.dek);
    expect(JSON.stringify(sent)).not.toContain(created.recoveryCode);

    expect(sealDek).toHaveBeenCalledWith(LOCAL_POND_ID, created.dek);
    await expect(
      unwrapDekWithRecovery(created.wrap, created.recoveryCode, BOARD_ID),
    ).resolves.toBe(created.dek);
  });

  it("rejects a missing local pond id before generating keys", async () => {
    await expect(createPondKey(BOARD_ID, "")).rejects.toMatchObject({
      name: "PondFlowError",
      code: "invalid_input",
    });
    expect(putPondKeys).not.toHaveBeenCalled();
  });
});

describe("loadRecoveryWraps", () => {
  it("keeps active recovery wraps, newest first", async () => {
    const older = await wrapDekWithRecovery(
      generatePondDek(),
      generateRecoveryCode(),
      BOARD_ID,
    );
    const newer = await wrapDekWithRecovery(
      generatePondDek(),
      generateRecoveryCode(),
      BOARD_ID,
    );
    const prf = keyRow(older, {
      id: "prf",
      kdf: "prf-hkdf-sha256",
      prfSalt: "cHJmLXNhbHQ",
      credentialId: "Y3JlZA",
    });
    const revoked = keyRow(newer, { id: "revoked", revokedAt: 10 });

    mockKeys([
      keyRow(older, { id: "older", createdAt: 1 }),
      keyRow(newer, { id: "newer", createdAt: 2 }),
      prf,
      revoked,
    ]);

    const wraps = await loadRecoveryWraps(BOARD_ID);

    expect(wraps.map((wrap) => wrap.wrappedKey)).toEqual([
      newer.wrappedKey,
      older.wrappedKey,
    ]);
    expect(wraps[0]).not.toHaveProperty("prfSalt");
    expect(wraps[0]).not.toHaveProperty("credentialId");
  });

  it("refuses keys for a different account pond", async () => {
    mockKeys([], "other-board");

    await expect(loadRecoveryWraps(BOARD_ID)).rejects.toMatchObject({
      name: "PondFlowError",
      code: "board_mismatch",
    });
  });
});

describe("findPrfWraps", () => {
  it("returns active PRF wraps, newest first", async () => {
    const dek = generatePondDek();
    const prfOutput = crypto.getRandomValues(new Uint8Array(32));
    const older = await wrapDekWithPrf(dek, prfOutput, BOARD_ID, {
      prfSalt: bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32))),
      credentialId: bytesToBase64Url(crypto.getRandomValues(new Uint8Array(16))),
    });
    const newer = await wrapDekWithPrf(dek, prfOutput, BOARD_ID, {
      prfSalt: bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32))),
      credentialId: bytesToBase64Url(crypto.getRandomValues(new Uint8Array(16))),
    });
    const recovery = await wrapDekWithRecovery(
      dek,
      generateRecoveryCode(),
      BOARD_ID,
    );

    mockKeys([
      keyRow(older, { id: "older", createdAt: 1 }),
      keyRow(newer, { id: "newer", createdAt: 2 }),
      keyRow(recovery, { id: "recovery" }),
      keyRow(newer, { id: "revoked", createdAt: 3, revokedAt: 20 }),
    ]);

    const wraps = await findPrfWraps(BOARD_ID);

    expect(wraps.map((wrap) => wrap.credentialId)).toEqual([
      newer.credentialId,
      older.credentialId,
    ]);
    expect(wraps[0].prfSalt).toBe(newer.prfSalt);
  });
});

describe("unlockPond", () => {
  it("unlocks from the sealed device key", async () => {
    const dek = generatePondDek();
    vi.mocked(unsealDek).mockResolvedValue(base64UrlToBytes(dek));

    await expect(unlockPond(LOCAL_POND_ID, BOARD_ID)).resolves.toBe(dek);
    expect(unsealDek).toHaveBeenCalledWith(LOCAL_POND_ID);
  });

  it("stays locked when this device has no sealed key", async () => {
    await expect(unlockPond(LOCAL_POND_ID, BOARD_ID)).resolves.toBeNull();
  });
});

describe("unlockWithRecovery", () => {
  it("normalizes the recovery code and seals the recovered DEK", async () => {
    const dek = generatePondDek();
    const code = generateRecoveryCode();
    const wrap = await wrapDekWithRecovery(dek, code, BOARD_ID);
    mockKeys([keyRow(wrap)]);

    const messy = `  ${code.toLowerCase().replace(/-/g, " ")}  `;

    await expect(
      unlockWithRecovery(LOCAL_POND_ID, BOARD_ID, messy),
    ).resolves.toBe(dek);
    expect(sealDek).toHaveBeenCalledWith(LOCAL_POND_ID, dek);
  });

  it("falls back to an older wrap when the newest one does not match", async () => {
    const goodDek = generatePondDek();
    const goodCode = generateRecoveryCode();
    const goodWrap = await wrapDekWithRecovery(goodDek, goodCode, BOARD_ID);
    const decoyWrap = await wrapDekWithRecovery(
      generatePondDek(),
      generateRecoveryCode(),
      BOARD_ID,
    );

    mockKeys([
      keyRow(goodWrap, { id: "old", createdAt: 1 }),
      keyRow(decoyWrap, { id: "new", createdAt: 2 }),
    ]);

    await expect(
      unlockWithRecovery(LOCAL_POND_ID, BOARD_ID, goodCode),
    ).resolves.toBe(goodDek);
  });

  it("fails safely with a wrong recovery code", async () => {
    const code = generateRecoveryCode();
    const wrong = generateRecoveryCode();
    const wrap = await wrapDekWithRecovery(generatePondDek(), code, BOARD_ID);
    mockKeys([keyRow(wrap)]);

    const error = await errorFrom(
      unlockWithRecovery(LOCAL_POND_ID, BOARD_ID, wrong),
    );

    expect(error).toBeInstanceOf(PondFlowError);
    expect(error).toMatchObject({
      name: "PondFlowError",
      code: "invalid_recovery_code",
    });
    expect((error as Error).message).not.toContain(wrong);
    expect((error as Error).message).not.toContain(code);
    expect(sealDek).not.toHaveBeenCalled();
  });

  it("rejects a malformed code before loading wraps", async () => {
    await expect(
      unlockWithRecovery(LOCAL_POND_ID, BOARD_ID, "not-a-recovery-code"),
    ).rejects.toMatchObject({ code: "invalid_recovery_code" });
    expect(listPondKeys).not.toHaveBeenCalled();
  });

  it("reports a clear locked error when no recovery wraps exist", async () => {
    const code = generateRecoveryCode();
    mockKeys([]);

    await expect(
      unlockWithRecovery(LOCAL_POND_ID, BOARD_ID, code),
    ).rejects.toMatchObject({
      name: "PondFlowError",
      code: "no_recovery_wraps",
    });

    const wrap = await wrapDekWithRecovery(generatePondDek(), code, BOARD_ID);
    mockKeys([keyRow(wrap, { revokedAt: 5 })]);

    await expect(
      unlockWithRecovery(LOCAL_POND_ID, BOARD_ID, code),
    ).rejects.toMatchObject({ code: "no_recovery_wraps" });
    expect(sealDek).not.toHaveBeenCalled();
  });
});

describe("deleteLocalPondKeys", () => {
  it("forgets only the requested local pond", async () => {
    await deleteLocalPondKeys(LOCAL_POND_ID);
    expect(forgetDek).toHaveBeenCalledWith(LOCAL_POND_ID);
  });
});
