import { decryptPin, encryptPin, hashAuthToken } from "./crypto";
import type {
  BoardIdentity,
  Pin,
  PullResult,
  RemoteRecord,
  SyncError,
  SyncErrorCode,
  SyncResult,
} from "./types";
import { syncLocalStore, type LocalPin, type PinStore } from "./store";

const jsonHeaders = { "content-type": "application/json" };
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_BATCH_BYTES = 400_000;
const MAX_BATCH_RECORDS = 500;
const CRYPTO_CHUNK_SIZE = 32;

/**
 * Explicit transport auth for account sync. `legacy` is the sync-code board
 * credential; `session` uses the browser session cookie; `device` is the
 * extension's board-scoped device token.
 */
export type SyncAuth =
  | { mode: "legacy"; boardId: string; authToken: string; authHash: string }
  | { mode: "session"; boardId: string }
  | { mode: "device"; boardId: string; deviceToken: string };

type ResolvedSyncAuth =
  | { mode: "legacy"; boardId: string; authToken: string; authHash?: string }
  | { mode: "session"; boardId: string }
  | { mode: "device"; boardId: string; deviceToken: string };

export type SyncClientErrorOptions = {
  status?: number;
  /** Seconds from `Retry-After`; absent when the server did not send one. */
  retryAfter?: number;
  retryable?: boolean;
  /** 507 responses are quota failures but `SyncErrorCode` has no quota code. */
  quotaExceeded?: boolean;
  /** Server cursor reported with a `min-seq` failure, when present. */
  minSeq?: number;
  /** Human-readable server text, kept separate from the legacy message shape. */
  detail?: string;
  cause?: unknown;
};

/**
 * Typed sync failure. It extends `Error` so existing consumers that only check
 * `instanceof Error` or read `.message` keep working.
 */
export class SyncClientError extends Error implements SyncError {
  readonly code: SyncErrorCode;
  readonly status?: number;
  readonly retryAfter?: number;
  readonly retryable: boolean;
  readonly quotaExceeded: boolean;
  readonly minSeq?: number;
  readonly detail?: string;

  constructor(code: SyncErrorCode, message: string, options: SyncClientErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = "SyncClientError";
    this.code = code;
    this.status = options.status;
    this.retryAfter = options.retryAfter;
    this.retryable = options.retryable ?? false;
    this.quotaExceeded = options.quotaExceeded ?? false;
    this.minSeq = options.minSeq;
    this.detail = options.detail;
  }
}

export const isSyncClientError = (value: unknown): value is SyncClientError =>
  value instanceof SyncClientError;

const signal = () => AbortSignal.timeout(REQUEST_TIMEOUT_MS);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isSyncAuth = (value: BoardIdentity | SyncAuth): value is SyncAuth =>
  "mode" in value &&
  (value.mode === "legacy" || value.mode === "session" || value.mode === "device");

const resolveAuth = (input: BoardIdentity | SyncAuth): ResolvedSyncAuth => {
  if (!isSyncAuth(input)) {
    return { mode: "legacy", boardId: input.boardId, authToken: input.authToken };
  }
  switch (input.mode) {
    case "legacy":
      return {
        mode: "legacy",
        boardId: input.boardId,
        authToken: input.authToken,
        authHash: input.authHash,
      };
    case "session":
      return { mode: "session", boardId: input.boardId };
    case "device":
      return { mode: "device", boardId: input.boardId, deviceToken: input.deviceToken };
  }
};

const retryAfterSeconds = (value: string | null): number | undefined => {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, Math.ceil(seconds));
  const date = Date.parse(value);
  if (Number.isFinite(date)) return Math.max(0, Math.ceil((date - Date.now()) / 1000));
  return undefined;
};

const readErrorBody = async (
  response: Response,
): Promise<{ text: string; body?: Record<string, unknown> }> => {
  let text = "";
  try {
    text = await response.text();
  } catch {
    // A body read failure must not hide the status-based classification.
  }
  if (!text) return { text };
  try {
    const parsed: unknown = JSON.parse(text);
    return { text, body: isRecord(parsed) ? parsed : undefined };
  } catch {
    return { text };
  }
};

const detailOf = (body: Record<string, unknown> | undefined, text: string): string | undefined => {
  if (body) {
    for (const key of ["error", "message", "detail"]) {
      const value = body[key];
      if (typeof value === "string" && value.trim()) return value.trim();
    }
  }
  const trimmed = text.trim();
  if (!trimmed || trimmed.startsWith("{") || trimmed.startsWith("[")) return undefined;
  return trimmed.slice(0, 500);
};

const bodyCode = (body: Record<string, unknown> | undefined): string | undefined =>
  body && typeof body.code === "string" ? body.code.toLowerCase() : undefined;

const minSeqOf = (
  body: Record<string, unknown> | undefined,
  headers: Headers,
): number | undefined => {
  if (body) {
    for (const key of ["minSeq", "min_seq", "serverSeq"]) {
      const value = body[key];
      if (typeof value === "number" && Number.isFinite(value)) return value;
    }
  }
  const header = headers.get("x-min-seq");
  if (!header) return undefined;
  const parsed = Number(header);
  return Number.isFinite(parsed) ? parsed : undefined;
};

const isRevokedResponse = (
  body: Record<string, unknown> | undefined,
  text: string,
  response: Response,
): boolean => {
  const code = bodyCode(body);
  const deviceStatus = response.headers.get("x-device-status")?.toLowerCase();
  return code === "revoked" || deviceStatus === "revoked" || /\brevoked\b/i.test(text);
};

const isMinSeqResponse = (
  body: Record<string, unknown> | undefined,
  text: string,
  response: Response,
): boolean => {
  const code = bodyCode(body);
  return (
    code === "min-seq" ||
    code === "min_seq" ||
    response.headers.has("x-min-seq") ||
    /\bmin[-_ ]?seq\b/i.test(text)
  );
};

const errorFromResponse = async (
  response: Response,
  action: string,
): Promise<SyncClientError> => {
  const { text, body } = await readErrorBody(response);
  const status = response.status;
  const detail = detailOf(body, text);
  const message = `${action} (${status})${detail ? `: ${detail}` : ""}`;
  const retryAfter = retryAfterSeconds(response.headers.get("retry-after"));
  const minSeq = minSeqOf(body, response.headers);

  if (isRevokedResponse(body, text, response)) {
    return new SyncClientError("revoked", message, { status, detail });
  }
  if (status === 401) {
    return new SyncClientError("unauthorized", message, { status, detail });
  }
  if (status === 403) {
    return new SyncClientError("forbidden", message, { status, detail });
  }
  if (status === 409 || isMinSeqResponse(body, text, response)) {
    return new SyncClientError("min-seq", message, { status, detail, minSeq });
  }
  if (status === 429) {
    return new SyncClientError("unknown", message, {
      status,
      detail,
      retryable: true,
      retryAfter,
    });
  }
  if (status === 507) {
    return new SyncClientError("unknown", message, {
      status,
      detail,
      quotaExceeded: true,
    });
  }
  return new SyncClientError("unknown", message, {
    status,
    detail,
    retryAfter,
    retryable: status === 408 || status >= 500,
  });
};

const networkError = (action: string, cause: unknown): SyncClientError =>
  new SyncClientError("network", `${action}: network error`, {
    retryable: true,
    detail: cause instanceof Error ? cause.message : undefined,
    cause,
  });

export class SyncClient {
  private readonly auth: ResolvedSyncAuth;
  private readonly encryptionKey?: CryptoKey;
  private registered = false;

  /**
   * `identity` keeps the legacy constructor and key source. A `SyncAuth`
   * requires `encryptionKey` to decrypt pulled records and encrypt pushed pins;
   * it may be omitted for calls that never touch record ciphertext.
   */
  constructor(
    identityOrAuth: BoardIdentity | SyncAuth,
    private readonly apiBase: string,
    encryptionKey?: CryptoKey,
  ) {
    this.auth = resolveAuth(identityOrAuth);
    this.encryptionKey = isSyncAuth(identityOrAuth)
      ? encryptionKey
      : identityOrAuth.encryptionKey;
  }

  private url(path: string): string {
    return `${this.apiBase.replace(/\/+$/, "")}${path}`;
  }

  private requireEncryptionKey(): CryptoKey {
    if (!this.encryptionKey) {
      throw new SyncClientError(
        "unknown",
        "An encryption key is required to sync encrypted records",
      );
    }
    return this.encryptionKey;
  }

  private requestHeaders(): Record<string, string> {
    if (this.auth.mode === "session") return { ...jsonHeaders };
    const token = this.auth.mode === "legacy" ? this.auth.authToken : this.auth.deviceToken;
    return { ...jsonHeaders, authorization: `Bearer ${token}` };
  }

  private requestInit(method?: string): RequestInit {
    const init: RequestInit = { headers: this.requestHeaders(), signal: signal() };
    if (method) init.method = method;
    // Session mode relies on the HTTP-only cookie and must never use a bearer
    // header. Device mode is cross-origin and deliberately does not opt into
    // cookie credentials.
    // Legacy and device requests omit cookies entirely, so a signed-in browser
    // can never turn a legacy request into an implicit account claim.
    init.credentials = this.auth.mode === "session" ? "same-origin" : "omit";
    return init;
  }

  private async request(path: string, init: RequestInit, action: string): Promise<Response> {
    let response: Response;
    try {
      response = await fetch(this.url(path), init);
    } catch (cause) {
      throw networkError(action, cause);
    }
    if (!response.ok) throw await errorFromResponse(response, action);
    return response;
  }

  /**
   * Legacy boards register with `authHash`. Account boards already exist, so
   * session/device modes intentionally perform no registration request.
   */
  async register(): Promise<void> {
    if (this.registered) return;
    if (this.auth.mode !== "legacy") {
      this.registered = true;
      return;
    }

    const authHash = this.auth.authHash ?? (await hashAuthToken(this.auth.authToken));
    let response: Response;
    try {
      response = await fetch(this.url(`/api/boards/${this.auth.boardId}`), {
        method: "PUT",
        headers: jsonHeaders,
        body: JSON.stringify({ authHash }),
        // Claiming a legacy board is an explicit account action, never a
        // side effect of syncing while signed in.
        credentials: "omit",
        signal: signal(),
      });
    } catch (cause) {
      throw networkError("Could not register board", cause);
    }
    if (!response.ok) throw await errorFromResponse(response, "Could not register board");
    this.registered = true;
  }

  async pull(sinceSeq: number): Promise<PullResult> {
    const response = await this.request(
      `/api/boards/${this.auth.boardId}/records?sinceSeq=${encodeURIComponent(sinceSeq)}`,
      this.requestInit(),
      "Could not pull records",
    );
    const payload = (await response.json()) as { records: RemoteRecord[]; seq: number };
    if (!payload.records.length) return { pins: [], seq: payload.seq };

    const encryptionKey = this.requireEncryptionKey();
    const pins: Pin[] = [];
    for (let start = 0; start < payload.records.length; start += CRYPTO_CHUNK_SIZE) {
      const chunk = payload.records.slice(start, start + CRYPTO_CHUNK_SIZE);
      const decrypted = await Promise.all(
        chunk.map(async (record) => {
          try {
            return await decryptPin(record, encryptionKey);
          } catch {
            // Malformed records are skipped rather than crashing the whole board.
            return undefined;
          }
        }),
      );
      for (const pin of decrypted) if (pin) pins.push(pin);
    }
    return { pins, seq: payload.seq };
  }

  async push(pins: LocalPin[]): Promise<void> {
    if (!pins.length) return;
    const encryptionKey = this.requireEncryptionKey();
    const records: RemoteRecord[] = [];
    for (let start = 0; start < pins.length; start += CRYPTO_CHUNK_SIZE) {
      const chunk = pins.slice(start, start + CRYPTO_CHUNK_SIZE);
      records.push(...(await Promise.all(chunk.map((pin) => encryptPin(pin, encryptionKey)))));
    }

    let batch: RemoteRecord[] = [];
    let bytes = 0;
    const flush = async () => {
      if (!batch.length) return;
      await this.request(
        `/api/boards/${this.auth.boardId}/records`,
        {
          ...this.requestInit("POST"),
          body: JSON.stringify({ records: batch }),
        },
        "Could not push records",
      );
      batch = [];
      bytes = 0;
    };

    for (const record of records) {
      const size = record.nonce.length + record.ciphertext.length + 160;
      if (batch.length && (batch.length >= MAX_BATCH_RECORDS || bytes + size > MAX_BATCH_BYTES)) {
        await flush();
      }
      batch.push(record);
      bytes += size;
    }
    await flush();
  }
}

/**
 * Sync one store using either a legacy `BoardIdentity` or explicit `SyncAuth`.
 * The legacy path still registers first; session/device auth skips registration
 * inside the client.
 */
export const syncStore = async (
  store: PinStore,
  identityOrAuth: BoardIdentity | SyncAuth,
  apiBase: string,
  encryptionKey?: CryptoKey,
): Promise<SyncResult> => {
  const client = new SyncClient(identityOrAuth, apiBase, encryptionKey);
  await client.register();
  return syncLocalStore(store, identityOrAuth.boardId, {
    pull: (sinceSeq) => client.pull(sinceSeq),
    push: (pins) => client.push(pins),
  });
};

/** Explicit-auth alias for call sites that never handled a `BoardIdentity`. */
export const syncStoreWithAuth = syncStore;
