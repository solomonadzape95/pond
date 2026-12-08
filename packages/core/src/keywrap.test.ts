import { describe, expect, it } from "vitest";
import { base64UrlToBytes } from "./crypto";
import {
  generatePondDek,
  generateRecoveryCode,
  normalizeRecoveryCode,
  unwrapDekWithPrf,
  unwrapDekWithRecovery,
  wrapDekWithPrf,
  wrapDekWithRecovery,
  type PrfWrapOptions,
  type WrapBlob,
} from "./keywrap";

const BOARD_A = "AAAAAAAAAAAA";
const BOARD_B = "BBBBBBBBBBBB";
const PRF_SALT = "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY";
const CREDENTIAL_ID = "Y3JlZGVudGlhbC1pZA";

const prfOutput = (): Uint8Array => crypto.getRandomValues(new Uint8Array(32));

const flipBase64Url = (value: string): string => {
  const first = value[0] === "A" ? "B" : "A";
  return first + value.slice(1);
};

const errorMessage = async (promise: Promise<unknown>): Promise<string> => {
  try {
    await promise;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error("Expected the promise to reject");
};

describe("keywrap", () => {
  it("generates a 32-byte pond DEK", () => {
    const dek = generatePondDek();
    expect(base64UrlToBytes(dek)).toHaveLength(32);
    expect(generatePondDek()).not.toBe(dek);
  });

  it("round-trips a PRF-wrapped DEK", async () => {
    const dek = generatePondDek();
    const output = prfOutput();
    const blob = await wrapDekWithPrf(dek, output, BOARD_A, {
      prfSalt: PRF_SALT,
      credentialId: CREDENTIAL_ID,
    });

    expect(blob.version).toBe(1);
    expect(blob.kdf).toBe("prf-hkdf-sha256");
    expect(blob.prfSalt).toBe(PRF_SALT);
    expect(blob.credentialId).toBe(CREDENTIAL_ID);
    expect(base64UrlToBytes(blob.kdfSalt)).toHaveLength(32);
    expect(base64UrlToBytes(blob.nonce)).toHaveLength(12);
    expect(base64UrlToBytes(blob.wrappedKey)).toHaveLength(48);

    await expect(unwrapDekWithPrf(blob, output, BOARD_A)).resolves.toBe(dek);
    await expect(unwrapDekWithPrf(blob, output.buffer as ArrayBuffer, BOARD_A)).resolves.toBe(dek);
  });

  it("rejects a different PRF output", async () => {
    const dek = generatePondDek();
    const blob = await wrapDekWithPrf(dek, prfOutput(), BOARD_A, { prfSalt: PRF_SALT, credentialId: CREDENTIAL_ID });
    await expect(unwrapDekWithPrf(blob, prfOutput(), BOARD_A)).rejects.toThrow(
      "Unable to unwrap pond key",
    );
  });

  it("rejects short or empty PRF output", async () => {
    const dek = generatePondDek();
    await expect(
      wrapDekWithPrf(dek, new Uint8Array(16), BOARD_A, {
        prfSalt: PRF_SALT,
        credentialId: CREDENTIAL_ID,
      }),
    ).rejects.toThrow("PRF output is too short");
    await expect(
      wrapDekWithPrf(dek, new Uint8Array(0), BOARD_A, {
        prfSalt: PRF_SALT,
        credentialId: CREDENTIAL_ID,
      }),
    ).rejects.toThrow("PRF output is too short");
  });

  it("requires a credential id for PRF wraps", async () => {
    const dek = generatePondDek();
    const output = prfOutput();

    await expect(
      wrapDekWithPrf(dek, output, BOARD_A, {
        prfSalt: PRF_SALT,
      } as unknown as PrfWrapOptions),
    ).rejects.toThrow("Credential id is required");
    await expect(
      wrapDekWithPrf(dek, output, BOARD_A, {
        prfSalt: PRF_SALT,
        credentialId: "not a credential",
      }),
    ).rejects.toThrow("Invalid credential id");

    const blob = await wrapDekWithPrf(dek, output, BOARD_A, {
      prfSalt: PRF_SALT,
      credentialId: CREDENTIAL_ID,
    });
    const { credentialId: _credentialId, ...withoutCredentialId } = blob;
    await expect(
      unwrapDekWithPrf(withoutCredentialId as unknown as WrapBlob, output, BOARD_A),
    ).rejects.toThrow("Invalid wrapped key");
    await expect(
      unwrapDekWithPrf({ ...blob, credentialId: "not a credential" }, output, BOARD_A),
    ).rejects.toThrow("Invalid wrapped key");
  });

  it("rejects PRF metadata on recovery wraps", async () => {
    const dek = generatePondDek();
    const code = generateRecoveryCode();
    const blob = await wrapDekWithRecovery(dek, code, BOARD_A);

    await expect(
      unwrapDekWithRecovery(
        { ...blob, credentialId: CREDENTIAL_ID } as unknown as WrapBlob,
        code,
        BOARD_A,
      ),
    ).rejects.toThrow("Invalid wrapped key");
    await expect(
      unwrapDekWithRecovery(
        { ...blob, prfSalt: PRF_SALT } as unknown as WrapBlob,
        code,
        BOARD_A,
      ),
    ).rejects.toThrow("Invalid wrapped key");
  });

  it("round-trips a recovery-wrapped DEK with a normalized code", async () => {
    const dek = generatePondDek();
    const code = generateRecoveryCode();
    const blob = await wrapDekWithRecovery(dek, code, BOARD_A);

    expect(blob.version).toBe(1);
    expect(blob.kdf).toBe("recovery-hkdf-sha256");
    expect(blob.prfSalt).toBeUndefined();
    expect(blob.credentialId).toBeUndefined();
    expect(base64UrlToBytes(blob.wrappedKey)).toHaveLength(48);

    await expect(unwrapDekWithRecovery(blob, code, BOARD_A)).resolves.toBe(dek);
    await expect(
      unwrapDekWithRecovery(blob, code.toLowerCase().replace(/-/g, " "), BOARD_A),
    ).resolves.toBe(dek);
    await expect(
      unwrapDekWithRecovery(blob, code.toLowerCase().replace(/-/g, ""), BOARD_A),
    ).resolves.toBe(dek);
  });

  it("rejects a wrong recovery code", async () => {
    const dek = generatePondDek();
    const code = generateRecoveryCode();
    const wrongCode = generateRecoveryCode();
    const blob = await wrapDekWithRecovery(dek, code, BOARD_A);

    await expect(unwrapDekWithRecovery(blob, wrongCode, BOARD_A)).rejects.toThrow(
      "Unable to unwrap pond key",
    );

    const message = await errorMessage(unwrapDekWithRecovery(blob, wrongCode, BOARD_A));
    expect(message).not.toContain(code);
    expect(message).not.toContain(wrongCode);
    expect(message).not.toContain(dek);
  });

  it("binds a wrap to its pond", async () => {
    const dek = generatePondDek();
    const output = prfOutput();
    const prfBlob = await wrapDekWithPrf(dek, output, BOARD_A, { prfSalt: PRF_SALT, credentialId: CREDENTIAL_ID });
    const code = generateRecoveryCode();
    const recoveryBlob = await wrapDekWithRecovery(dek, code, BOARD_A);

    await expect(unwrapDekWithPrf(prfBlob, output, BOARD_B)).rejects.toThrow(
      "Unable to unwrap pond key",
    );
    await expect(unwrapDekWithRecovery(recoveryBlob, code, BOARD_B)).rejects.toThrow(
      "Unable to unwrap pond key",
    );
  });

  it("rejects tampered ciphertext and nonce", async () => {
    const dek = generatePondDek();
    const code = generateRecoveryCode();
    const blob = await wrapDekWithRecovery(dek, code, BOARD_A);

    const tamperedCiphertext: WrapBlob = { ...blob, wrappedKey: flipBase64Url(blob.wrappedKey) };
    const tamperedNonce: WrapBlob = { ...blob, nonce: flipBase64Url(blob.nonce) };
    const truncatedCiphertext: WrapBlob = { ...blob, wrappedKey: blob.wrappedKey.slice(0, -1) };

    await expect(unwrapDekWithRecovery(tamperedCiphertext, code, BOARD_A)).rejects.toThrow(
      "Unable to unwrap pond key",
    );
    await expect(unwrapDekWithRecovery(tamperedNonce, code, BOARD_A)).rejects.toThrow(
      "Unable to unwrap pond key",
    );
    await expect(unwrapDekWithRecovery(truncatedCiphertext, code, BOARD_A)).rejects.toThrow(
      "Invalid wrapped key",
    );
  });

  it("rejects tampered envelope metadata", async () => {
    const dek = generatePondDek();
    const output = prfOutput();
    const code = generateRecoveryCode();
    const prfBlob = await wrapDekWithPrf(dek, output, BOARD_A, {
      prfSalt: PRF_SALT,
      credentialId: CREDENTIAL_ID,
    });
    const recoveryBlob = await wrapDekWithRecovery(dek, code, BOARD_A);

    await expect(
      unwrapDekWithPrf({ ...prfBlob, kdfSalt: flipBase64Url(prfBlob.kdfSalt) }, output, BOARD_A),
    ).rejects.toThrow("Unable to unwrap pond key");
    await expect(
      unwrapDekWithPrf({ ...prfBlob, prfSalt: flipBase64Url(PRF_SALT) }, output, BOARD_A),
    ).rejects.toThrow("Unable to unwrap pond key");
    await expect(
      unwrapDekWithPrf({ ...prfBlob, credentialId: "b3RoZXItY3JlZGVudGlhbA" }, output, BOARD_A),
    ).rejects.toThrow("Unable to unwrap pond key");
    await expect(
      unwrapDekWithRecovery({ ...recoveryBlob, kdfSalt: flipBase64Url(recoveryBlob.kdfSalt) }, code, BOARD_A),
    ).rejects.toThrow("Unable to unwrap pond key");
  });

  it("rejects unsupported envelope versions and KDFs", async () => {
    const dek = generatePondDek();
    const code = generateRecoveryCode();
    const output = prfOutput();
    const recoveryBlob = await wrapDekWithRecovery(dek, code, BOARD_A);
    const prfBlob = await wrapDekWithPrf(dek, output, BOARD_A, { prfSalt: PRF_SALT, credentialId: CREDENTIAL_ID });

    await expect(
      unwrapDekWithRecovery({ ...recoveryBlob, version: 2 as unknown as 1 }, code, BOARD_A),
    ).rejects.toThrow("Unsupported wrapped key version");
    await expect(unwrapDekWithPrf(recoveryBlob, output, BOARD_A)).rejects.toThrow(
      "Unexpected key-wrapping method",
    );
    await expect(unwrapDekWithRecovery(prfBlob, code, BOARD_A)).rejects.toThrow(
      "Unexpected key-wrapping method",
    );
  });

  it("rejects invalid DEKs and recovery codes before wrapping", async () => {
    const code = generateRecoveryCode();
    await expect(wrapDekWithRecovery("AAAA", code, BOARD_A)).rejects.toThrow(
      "Pond key must be 32 bytes",
    );
    await expect(
      wrapDekWithRecovery(generatePondDek(), "not a recovery code", BOARD_A),
    ).rejects.toThrow("Recovery code is malformed");
    await expect(
      wrapDekWithRecovery(generatePondDek(), "not-a-recovery-code-1", BOARD_A),
    ).rejects.toThrow("Recovery code contains invalid characters");
  });

  it("generates canonical grouped recovery codes with 160 bits of entropy", () => {
    const code = generateRecoveryCode();
    const compact = code.replace(/-/g, "");

    // 20 bytes = 160 bits; base32 carries 5 bits per character (32 chars).
    expect(compact).toHaveLength(32);
    expect(code).toMatch(/^[A-Z2-7]{4}(?:-[A-Z2-7]{4}){7}$/);
    expect(decodeBase32ForTest(compact)).toHaveLength(20);
    expect(normalizeRecoveryCode(code)).toBe(code);
    expect(normalizeRecoveryCode(` ${code.toLowerCase()} `)).toBe(code);

    const generated = new Set(Array.from({ length: 32 }, () => generateRecoveryCode()));
    expect(generated.size).toBe(32);
  });

  it("rejects malformed recovery codes", () => {
    expect(() => normalizeRecoveryCode("")).toThrow("Recovery code is required");
    expect(() => normalizeRecoveryCode("   ")).toThrow("Recovery code is required");
    expect(() => normalizeRecoveryCode("AAAA0AAA")).toThrow(
      "Recovery code contains invalid characters",
    );
    expect(() => normalizeRecoveryCode("AAAA-AAAA")).toThrow("Recovery code is malformed");
    expect(() => normalizeRecoveryCode("A".repeat(31))).toThrow("Recovery code is malformed");
    expect(() => normalizeRecoveryCode("A".repeat(33))).toThrow("Recovery code is malformed");
  });
});

// Decode the base32 alphabet here to keep the test independent of internals.
const decodeBase32ForTest = (value: string): Uint8Array => {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let buffer = 0;
  let bits = 0;
  const bytes: number[] = [];
  for (const character of value.replace(/-/g, "")) {
    buffer = (buffer << 5) | alphabet.indexOf(character);
    bits += 5;
    if (bits >= 8) {
      bytes.push((buffer >>> (bits - 8)) & 0xff);
      bits -= 8;
      buffer &= (1 << bits) - 1;
    }
  }
  return Uint8Array.from(bytes);
};
