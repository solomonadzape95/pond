import type { BoardIdentity, Pin, RemoteRecord } from "./types";
import { canonicalizeUrl, domainOf, isHttpUrl } from "./canonical";
import { encodeSyncCode, parseSyncCode } from "./sync-code";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const bytesToBase64Url = (bytes: Uint8Array): string => {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
};

export const base64UrlToBytes = (value: string): Uint8Array => {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
};

const randomBytes = (length: number): Uint8Array => {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
};

const sha256 = async (value: string): Promise<Uint8Array> => {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return new Uint8Array(digest);
};

export const hashAuthToken = async (token: string): Promise<string> =>
  bytesToBase64Url(await sha256(`pinboard-auth:${token}`));

export const deriveAuthToken = async (syncSecret: string): Promise<string> =>
  bytesToBase64Url(await sha256(`pinboard-auth-secret:${syncSecret}`));

export const deriveEncryptionKey = async (
  syncSecret: string,
  boardId: string,
): Promise<CryptoKey> => {
  const baseKey = await crypto.subtle.importKey(
    "raw",
    encoder.encode(syncSecret),
    "HKDF",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: encoder.encode(boardId),
      info: encoder.encode("pinboard-encryption-v1"),
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
};

export const encryptJson = async (
  value: unknown,
  key: CryptoKey,
  aad: string,
): Promise<{ nonce: string; ciphertext: string }> => {
  const nonce = randomBytes(12);
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: nonce as unknown as BufferSource, additionalData: encoder.encode(aad) },
    key,
    encoder.encode(JSON.stringify(value)),
  );
  return {
    nonce: bytesToBase64Url(nonce),
    ciphertext: bytesToBase64Url(new Uint8Array(encrypted)),
  };
};

export const decryptJson = async <T>(
  nonce: string,
  ciphertext: string,
  key: CryptoKey,
  aad: string,
): Promise<T> => {
  const decrypted = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: base64UrlToBytes(nonce) as unknown as BufferSource,
      additionalData: encoder.encode(aad),
    },
    key,
    base64UrlToBytes(ciphertext) as unknown as BufferSource,
  );
  return JSON.parse(decoder.decode(decrypted)) as T;
};

export const encryptPin = async (
  pin: Pin,
  key: CryptoKey,
): Promise<RemoteRecord> => {
  const payload: Record<string, unknown> = pin.deleted
    ? { id: pin.id, updatedAt: pin.updatedAt, deleted: true }
    : { ...pin };
  delete payload.dirty;
  const encrypted = await encryptJson(payload, key, `${pin.id}:${pin.updatedAt}:${pin.deleted ? 1 : 0}`);
  return {
    id: pin.id,
    updatedAt: pin.updatedAt,
    deleted: Boolean(pin.deleted),
    nonce: encrypted.nonce,
    ciphertext: encrypted.ciphertext,
  };
};

const text = (value: unknown, max: number): string =>
  typeof value === "string" ? value.slice(0, max) : "";

const normalizePin = (value: unknown, record: RemoteRecord): Pin => {
  if (!value || typeof value !== "object") throw new Error("Invalid pin payload");
  const raw = value as Record<string, unknown>;
  const deleted = Boolean(record.deleted || raw.deleted);
  const url = text(raw.url, 2000);
  if (!deleted && !isHttpUrl(url)) throw new Error("Invalid pin URL");
  const canonical = isHttpUrl(url) ? canonicalizeUrl(url) : "";
  const embedding = Array.isArray(raw.embedding)
    ? raw.embedding.filter((item): item is number => typeof item === "number").slice(0, 1024)
    : undefined;
  const tags = Array.isArray(raw.tags)
    ? raw.tags.filter((item): item is string => typeof item === "string").slice(0, 12).map((tag) => tag.slice(0, 60))
    : [];
  const safeUrl = (input: unknown): string | undefined => {
    const candidate = text(input, 2000);
    return isHttpUrl(candidate) ? candidate : undefined;
  };
  const createdAt = typeof raw.createdAt === "number" && raw.createdAt > 0 ? raw.createdAt : record.updatedAt;
  const status = raw.status === "pending" || raw.status === "failed" || raw.status === "ready" ? raw.status : "ready";
  return {
    id: record.id,
    url: deleted ? "" : url,
    urlCanonical: canonical,
    domain: deleted ? "" : domainOf(url),
    title: text(raw.title, 300) || (deleted ? "Deleted pin" : "Untitled pin"),
    description: text(raw.description, 2000),
    summary: text(raw.summary, 2000),
    tags,
    favicon: safeUrl(raw.favicon),
    image: safeUrl(raw.image),
    note: text(raw.note, 1000) || undefined,
    selection: text(raw.selection, 4000) || undefined,
    embedding: embedding?.length ? embedding : undefined,
    embeddingModel: text(raw.embeddingModel, 80) || undefined,
    status,
    createdAt,
    updatedAt: record.updatedAt,
    deleted,
    dirty: 0,
  };
};

export const decryptPin = async (
  record: RemoteRecord,
  key: CryptoKey,
): Promise<Pin> => {
  const raw = await decryptJson<unknown>(
    record.nonce,
    record.ciphertext,
    key,
    `${record.id}:${record.updatedAt}:${record.deleted ? 1 : 0}`,
  );
  return normalizePin(raw, record);
};

export const createBoardIdentity = async (): Promise<BoardIdentity> => {
  const boardId = bytesToBase64Url(randomBytes(12));
  const syncSecret = bytesToBase64Url(randomBytes(32));
  const authToken = await deriveAuthToken(syncSecret);
  const encryptionKey = await deriveEncryptionKey(syncSecret, boardId);
  return {
    boardId,
    syncSecret,
    authToken,
    encryptionKey,
    syncCode: encodeSyncCode({ boardId, syncSecret }),
  };
};

export const restoreBoardIdentity = async (
  syncCode: string,
): Promise<BoardIdentity> => {
  const { boardId, syncSecret } = parseSyncCode(syncCode);
  const authToken = await deriveAuthToken(syncSecret);
  const encryptionKey = await deriveEncryptionKey(syncSecret, boardId);
  return { boardId, syncSecret, authToken, encryptionKey, syncCode: encodeSyncCode({ boardId, syncSecret }) };
};
