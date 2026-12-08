import { base64UrlToBytes, bytesToBase64Url } from "./crypto";

/**
 * Pure key-wrapping helpers for synced ponds.
 *
 * The pond DEK is always 32 random bytes. A passkey PRF output or a recovery
 * code is treated as key material (IKM) and run through HKDF-SHA-256 before it
 * is used as an AES-GCM key. The board id is mixed into the HKDF salt and the
 * AEAD additional data, so a wrap cannot be replayed onto another pond.
 *
 * Nothing in this module logs or persists the DEK, recovery code, or PRF
 * output. Callers must keep those values in memory only.
 *
 * PRF salt is per credential: the WebAuthn ceremony generates 32 random bytes,
 * passes them to the PRF extension, and stores them in the wrap. A pond may
 * have one PRF wrap per credential; clients select a wrap by credentialId
 * (for example with evalByCredential) and use the recovery wrap as fallback.
 */

const encoder = new TextEncoder();

const DEK_BYTES = 32;
const KDF_SALT_BYTES = 32;
const NONCE_BYTES = 12;
const AES_GCM_TAG_BYTES = 16;
const WRAPPED_KEY_BYTES = DEK_BYTES + AES_GCM_TAG_BYTES;
const PRF_MIN_BYTES = 32;
// 20 random bytes (160 bits) base32-encode to 32 characters, shown as 8
// groups of 4. 160 bits is ample for an offline recovery secret.
const RECOVERY_BYTES = 20;
const RECOVERY_GROUP_SIZE = 4;

const PRF_DOMAIN = "pond-key-wrap-v1";
const RECOVERY_DOMAIN = "pond-recovery-v1";
const AAD_DOMAIN = "pond-key-wrap-aad-v1";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const BASE32_INDEX = new Map<string, number>(
  [...BASE32_ALPHABET].map((character, index) => [character, index]),
);

export type WrapKdf = "prf-hkdf-sha256" | "recovery-hkdf-sha256";

type WrapBlobBase = {
  version: 1;
  /** Base64url HKDF salt. Unique per wrap and bound to the board id. */
  kdfSalt: string;
  /** Base64url AES-GCM nonce. */
  nonce: string;
  /** Base64url AES-GCM ciphertext (DEK plus authentication tag). */
  wrappedKey: string;
};

/** Internal, pre-discrimination envelope used while sealing. */
type WrapEnvelope = WrapBlobBase & {
  kdf: WrapKdf;
  prfSalt?: string;
  credentialId?: string;
};

/**
 * A PRF wrap belongs to exactly one WebAuthn credential. A pond may have
 * several PRF wraps; clients select one by credentialId and may pass that id
 * via evalByCredential. Recovery is the fallback when no PRF wrap works.
 */
export type PrfWrapBlob = WrapBlobBase & {
  kdf: "prf-hkdf-sha256";
  /** Base64url PRF evaluation salt. 32 random bytes, generated per credential. */
  prfSalt: string;
  /** Base64url WebAuthn credential id. Required so a wrapper can be selected. */
  credentialId: string;
};

/** Recovery wraps never carry PRF or credential metadata. */
export type RecoveryWrapBlob = WrapBlobBase & {
  kdf: "recovery-hkdf-sha256";
  prfSalt?: never;
  credentialId?: never;
};

export type WrapBlob = PrfWrapBlob | RecoveryWrapBlob;

export type PrfWrapOptions = {
  /**
   * Base64url salt passed to the WebAuthn PRF extension. Generate 32 random
   * bytes client-side per credential and reuse this exact value for assertions.
   */
  prfSalt: string;
  /** Base64url WebAuthn credential id. Required for a PRF wrap. */
  credentialId: string;
};

/** WebAuthn PRF outputs are ArrayBuffers; typed-array views are accepted too. */
export type PrfOutput = ArrayBuffer | ArrayBufferView;

const randomBytes = (length: number): Uint8Array => {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  return bytes;
};

const isBase64Url = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && /^[A-Za-z0-9_-]+$/.test(value);

const decodeBase64Url = (value: unknown, label: string): Uint8Array => {
  if (!isBase64Url(value)) throw new Error(`Invalid ${label}`);
  try {
    return base64UrlToBytes(value);
  } catch {
    throw new Error(`Invalid ${label}`);
  }
};

const decodeDek = (dek: string): Uint8Array => {
  const bytes = decodeBase64Url(dek, "pond key");
  if (bytes.length !== DEK_BYTES) throw new Error("Pond key must be 32 bytes");
  return bytes;
};

const toPrfBytes = (output: PrfOutput): Uint8Array => {
  if (ArrayBuffer.isView(output)) {
    if (output.byteLength < PRF_MIN_BYTES) throw new Error("PRF output is too short");
    return new Uint8Array(output.buffer, output.byteOffset, output.byteLength);
  }
  if (output instanceof ArrayBuffer) {
    if (output.byteLength < PRF_MIN_BYTES) throw new Error("PRF output is too short");
    return new Uint8Array(output);
  }
  throw new Error("PRF output is too short");
};

const encodeBase32 = (bytes: Uint8Array): string => {
  let buffer = 0;
  let bits = 0;
  let output = "";
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(buffer >>> (bits - 5)) & 31];
      bits -= 5;
    }
    buffer &= (1 << bits) - 1;
  }
  if (bits > 0) output += BASE32_ALPHABET[(buffer << (5 - bits)) & 31];
  return output;
};

const decodeBase32 = (value: string): Uint8Array => {
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const character of value) {
    const index = BASE32_INDEX.get(character);
    if (index === undefined) throw new Error("Recovery code contains invalid characters");
    buffer = (buffer << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((buffer >>> (bits - 8)) & 0xff);
      bits -= 8;
      buffer &= (1 << bits) - 1;
    }
  }
  // Base32 padding bits must be zero; otherwise the code is non-canonical.
  if (bits >= 5 || buffer !== 0) throw new Error("Recovery code is malformed");
  return Uint8Array.from(bytes);
};

const formatRecoveryCode = (compact: string): string => {
  const groups: string[] = [];
  for (let index = 0; index < compact.length; index += RECOVERY_GROUP_SIZE) {
    groups.push(compact.slice(index, index + RECOVERY_GROUP_SIZE));
  }
  return groups.join("-");
};

/**
 * Normalize a recovery code to canonical uppercase, hyphen-grouped form.
 * Whitespace and hyphens are stripped; input is case-insensitive. Throws when
 * the code is not a canonical 20-byte base32 value.
 */
export const normalizeRecoveryCode = (input: string): string => {
  if (typeof input !== "string") throw new Error("Recovery code is required");
  const compact = input.toUpperCase().replace(/[\s-]+/g, "");
  if (!compact) throw new Error("Recovery code is required");
  if (!/^[A-Z2-7]+$/.test(compact)) {
    throw new Error("Recovery code contains invalid characters");
  }
  const bytes = decodeBase32(compact);
  if (bytes.length !== RECOVERY_BYTES) throw new Error("Recovery code is malformed");
  return formatRecoveryCode(compact);
};

/** Generate a 32-byte pond DEK and encode it as base64url. */
export const generatePondDek = (): string =>
  bytesToBase64Url(randomBytes(DEK_BYTES));

/** Generate a 160-bit recovery code as 8 groups of 4 base32 characters. */
export const generateRecoveryCode = (): string =>
  formatRecoveryCode(encodeBase32(randomBytes(RECOVERY_BYTES)));

const recoveryCodeBytes = (recoveryCode: string): Uint8Array =>
  decodeBase32(normalizeRecoveryCode(recoveryCode).replace(/-/g, ""));

const aadFor = (blob: WrapEnvelope, boardId: string): Uint8Array =>
  encoder.encode(
    JSON.stringify([
      AAD_DOMAIN,
      blob.version,
      blob.kdf,
      boardId,
      blob.kdfSalt,
      blob.prfSalt ?? null,
      blob.credentialId ?? null,
    ]),
  );

const deriveWrappingKey = async (
  ikm: Uint8Array,
  boardId: string,
  kdfSalt: Uint8Array,
  domain: string,
): Promise<CryptoKey> => {
  const boardSalt = encoder.encode(boardId);
  const salt = new Uint8Array(boardSalt.length + 1 + kdfSalt.length);
  salt.set(boardSalt, 0);
  // A zero separator keeps (boardId, kdfSalt) unambiguous even though board
  // ids and salts have different alphabets and lengths.
  salt[boardSalt.length] = 0;
  salt.set(kdfSalt, boardSalt.length + 1);

  const baseKey = await globalThis.crypto.subtle.importKey(
    "raw",
    ikm as unknown as BufferSource,
    "HKDF",
    false,
    ["deriveKey"],
  );
  return globalThis.crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: salt as unknown as BufferSource,
      info: encoder.encode(domain) as unknown as BufferSource,
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
};

const assertBlob = (blob: WrapBlob, expected: WrapKdf): void => {
  if (!blob || typeof blob !== "object") throw new Error("Invalid wrapped key");
  if (blob.version !== 1) throw new Error("Unsupported wrapped key version");
  if (blob.kdf !== expected) throw new Error("Unexpected key-wrapping method");
  if (decodeBase64Url(blob.kdfSalt, "wrapped key").length !== KDF_SALT_BYTES) {
    throw new Error("Invalid wrapped key");
  }
  if (decodeBase64Url(blob.nonce, "wrapped key").length !== NONCE_BYTES) {
    throw new Error("Invalid wrapped key");
  }
  if (decodeBase64Url(blob.wrappedKey, "wrapped key").length !== WRAPPED_KEY_BYTES) {
    throw new Error("Invalid wrapped key");
  }
  if (expected === "prf-hkdf-sha256") {
    if (!isBase64Url(blob.prfSalt) || !isBase64Url(blob.credentialId)) {
      throw new Error("Invalid wrapped key");
    }
    return;
  }
  if (blob.prfSalt !== undefined || blob.credentialId !== undefined) {
    throw new Error("Invalid wrapped key");
  }
};

const wrapDek = async (
  dek: string,
  ikm: Uint8Array,
  boardId: string,
  kdf: WrapKdf,
  domain: string,
  metadata: { kdfSalt: string; prfSalt?: string; credentialId?: string },
): Promise<WrapEnvelope> => {
  if (!boardId) throw new Error("Board id is required");
  const dekBytes = decodeDek(dek);
  const kdfSalt = decodeBase64Url(metadata.kdfSalt, "salt");
  if (kdfSalt.length !== KDF_SALT_BYTES) throw new Error("Invalid salt");

  const wrappingKey = await deriveWrappingKey(ikm, boardId, kdfSalt, domain);
  const nonce = randomBytes(NONCE_BYTES);
  const envelope: WrapEnvelope = {
    version: 1,
    kdf,
    kdfSalt: metadata.kdfSalt,
    nonce: bytesToBase64Url(nonce),
    wrappedKey: "",
    ...(metadata.prfSalt === undefined ? {} : { prfSalt: metadata.prfSalt }),
    ...(metadata.credentialId === undefined ? {} : { credentialId: metadata.credentialId }),
  };
  const encrypted = await globalThis.crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv: nonce as unknown as BufferSource,
      additionalData: aadFor(envelope, boardId) as unknown as BufferSource,
    },
    wrappingKey,
    dekBytes as unknown as BufferSource,
  );
  return { ...envelope, wrappedKey: bytesToBase64Url(new Uint8Array(encrypted)) };
};

const unwrapDek = async (
  blob: WrapBlob,
  ikm: Uint8Array,
  boardId: string,
  kdf: WrapKdf,
  domain: string,
): Promise<string> => {
  if (!boardId) throw new Error("Board id is required");
  assertBlob(blob, kdf);
  const kdfSalt = decodeBase64Url(blob.kdfSalt, "wrapped key");
  const nonce = decodeBase64Url(blob.nonce, "wrapped key");
  const wrappedKey = decodeBase64Url(blob.wrappedKey, "wrapped key");
  const wrappingKey = await deriveWrappingKey(ikm, boardId, kdfSalt, domain);

  let decrypted: ArrayBuffer;
  try {
    decrypted = await globalThis.crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: nonce as unknown as BufferSource,
        additionalData: aadFor(blob, boardId) as unknown as BufferSource,
      },
      wrappingKey,
      wrappedKey as unknown as BufferSource,
    );
  } catch {
    // Wrong code/PRF, wrong board, or tampered envelope. Do not leak details.
    throw new Error("Unable to unwrap pond key");
  }

  const dekBytes = new Uint8Array(decrypted);
  if (dekBytes.length !== DEK_BYTES) throw new Error("Invalid wrapped pond key");
  return bytesToBase64Url(dekBytes);
};

const wrapWithFreshSalt = (
  dek: string,
  ikm: Uint8Array,
  boardId: string,
  kdf: WrapKdf,
  domain: string,
  metadata: { prfSalt?: string; credentialId?: string },
): Promise<WrapEnvelope> =>
  wrapDek(dek, ikm, boardId, kdf, domain, {
    kdfSalt: bytesToBase64Url(randomBytes(KDF_SALT_BYTES)),
    ...metadata,
  });

/**
 * Wrap a pond DEK with a passkey PRF output.
 *
 * `prfOutput` is high-entropy IKM; it is never used directly as an AES key.
 * `opts.prfSalt` must be the same salt used for the WebAuthn PRF evaluation so
 * the stored blob can reproduce the assertion later. `opts.credentialId`
 * records which passkey owns the wrap and is required.
 */
export const wrapDekWithPrf = async (
  dek: string,
  prfOutput: PrfOutput,
  boardId: string,
  opts: PrfWrapOptions,
): Promise<PrfWrapBlob> => {
  if (!opts || !isBase64Url(opts.prfSalt)) throw new Error("PRF salt is required");
  if (typeof opts.credentialId !== "string" || opts.credentialId.length === 0) {
    throw new Error("Credential id is required");
  }
  if (!isBase64Url(opts.credentialId)) throw new Error("Invalid credential id");

  const envelope = await wrapWithFreshSalt(
    dek,
    toPrfBytes(prfOutput),
    boardId,
    "prf-hkdf-sha256",
    PRF_DOMAIN,
    { prfSalt: opts.prfSalt, credentialId: opts.credentialId },
  );
  return {
    version: envelope.version,
    kdf: "prf-hkdf-sha256",
    kdfSalt: envelope.kdfSalt,
    nonce: envelope.nonce,
    wrappedKey: envelope.wrappedKey,
    prfSalt: opts.prfSalt,
    credentialId: opts.credentialId,
  };
};

export const unwrapDekWithPrf = async (
  blob: WrapBlob,
  prfOutput: PrfOutput,
  boardId: string,
): Promise<string> =>
  unwrapDek(blob, toPrfBytes(prfOutput), boardId, "prf-hkdf-sha256", PRF_DOMAIN);

/** Wrap a pond DEK with a recovery code. The code is normalized first. */
export const wrapDekWithRecovery = async (
  dek: string,
  recoveryCode: string,
  boardId: string,
): Promise<RecoveryWrapBlob> => {
  const envelope = await wrapWithFreshSalt(
    dek,
    recoveryCodeBytes(recoveryCode),
    boardId,
    "recovery-hkdf-sha256",
    RECOVERY_DOMAIN,
    {},
  );
  return {
    version: envelope.version,
    kdf: "recovery-hkdf-sha256",
    kdfSalt: envelope.kdfSalt,
    nonce: envelope.nonce,
    wrappedKey: envelope.wrappedKey,
  };
};

export const unwrapDekWithRecovery = async (
  blob: WrapBlob,
  recoveryCode: string,
  boardId: string,
): Promise<string> =>
  unwrapDek(
    blob,
    recoveryCodeBytes(recoveryCode),
    boardId,
    "recovery-hkdf-sha256",
    RECOVERY_DOMAIN,
  );
