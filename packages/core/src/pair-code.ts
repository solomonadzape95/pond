import { base64UrlToBytes, bytesToBase64Url } from "./crypto";

const PREFIX = "pond-pair://";
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;
const CONNECT_CODE_RE = /^[A-Za-z0-9_-]+$/;
const DEK_RE = /^[A-Za-z0-9_-]{43}$/;
const DEK_BYTES = 32;

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

export type PairCodeParts = {
  webUrl: string;
  connectCode: string;
  dek: string;
};

const encodeOrigin = (origin: string): string => bytesToBase64Url(encoder.encode(origin));

const decodeOrigin = (value: string): string => {
  if (!BASE64URL_RE.test(value)) {
    throw new Error("Pair code has an invalid web origin");
  }
  let origin: string;
  try {
    origin = decoder.decode(base64UrlToBytes(value));
  } catch {
    throw new Error("Pair code has an invalid web origin");
  }
  // The origin segment must be canonical base64url of UTF-8 bytes.
  if (encodeOrigin(origin) !== value) {
    throw new Error("Pair code has an invalid web origin");
  }
  return origin;
};

/**
 * Validates an http(s) origin with no path, query, fragment, or credentials.
 * Returns the canonical `URL.origin` string.
 */
export const normalizePairOrigin = (value: string): string => {
  if (typeof value !== "string") throw new Error("Web URL is required");
  const trimmed = value.trim();
  if (!trimmed) throw new Error("Web URL is required");
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error("Web URL is invalid");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Web URL must use http or https");
  }
  if (url.username || url.password) {
    throw new Error("Web URL must not include credentials");
  }
  if (url.pathname !== "/" || url.search || url.hash) {
    throw new Error("Web URL must be an origin without a path");
  }
  return url.origin;
};

const assertConnectCode = (value: string): string => {
  if (typeof value !== "string") throw new Error("Connect code is required");
  const trimmed = value.trim();
  if (!trimmed) throw new Error("Connect code is required");
  if (!CONNECT_CODE_RE.test(trimmed)) {
    throw new Error("Connect code has invalid characters");
  }
  return trimmed;
};

const assertDek = (value: string): string => {
  if (typeof value !== "string") throw new Error("Pond key is required");
  const trimmed = value.trim();
  if (!trimmed) throw new Error("Pond key is required");
  if (!DEK_RE.test(trimmed)) throw new Error("Pond key must be a 32-byte base64url key");
  let bytes: Uint8Array;
  try {
    bytes = base64UrlToBytes(trimmed);
  } catch {
    throw new Error("Pond key must be a 32-byte base64url key");
  }
  if (bytes.length !== DEK_BYTES || bytesToBase64Url(bytes) !== trimmed) {
    throw new Error("Pond key must be a 32-byte base64url key");
  }
  return trimmed;
};

/**
 * Encodes a quick-pair code:
 * `pond-pair://<base64url(origin)>.<connectCode>.<dek>`.
 *
 * The DEK is included so another browser can connect and unlock in one paste;
 * callers must treat the resulting string as a secret.
 */
export const encodePairCode = (parts: PairCodeParts): string => {
  if (!parts || typeof parts !== "object") throw new Error("Pair code parts are required");
  const webUrl = normalizePairOrigin(parts.webUrl);
  const connectCode = assertConnectCode(parts.connectCode);
  const dek = assertDek(parts.dek);
  return `${PREFIX}${encodeOrigin(webUrl)}.${connectCode}.${dek}`;
};

/** Parses and strictly validates a `pond-pair://` quick-pair code. */
export const parsePairCode = (raw: string): PairCodeParts => {
  if (typeof raw !== "string") throw new Error("Pair code is required");
  const trimmed = raw.trim();
  if (!trimmed) throw new Error("Pair code is required");
  if (!trimmed.startsWith(PREFIX)) {
    throw new Error(`Pair code must start with ${PREFIX}`);
  }
  const payload = trimmed.slice(PREFIX.length);
  const fields = payload.split(".");
  if (fields.length !== 3) throw new Error("Pair code is malformed");
  const [encodedOrigin, connectCode, dek] = fields as [string, string, string];
  if (!encodedOrigin) throw new Error("Pair code is missing its web origin");
  if (!connectCode) throw new Error("Pair code is missing its connect code");
  if (!dek) throw new Error("Pair code is missing its pond key");

  let webUrl: string;
  try {
    webUrl = normalizePairOrigin(decodeOrigin(encodedOrigin));
  } catch {
    throw new Error("Pair code has an invalid web origin");
  }
  return {
    webUrl,
    connectCode: assertConnectCode(connectCode),
    dek: assertDek(dek),
  };
};
