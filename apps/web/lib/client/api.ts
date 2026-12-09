import type { DeviceTokenSummary, WrapBlob } from "@pinboard/core";

/**
 * Client for the app's own JSON routes. Every request is same-origin so the
 * Better Auth session cookie is sent and no CORS/preflight path is involved.
 */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const STATUS_CODES: Record<number, string> = {
  400: "bad_request",
  401: "unauthorized",
  403: "forbidden",
  404: "not_found",
  409: "conflict",
  429: "rate_limited",
  507: "quota_exceeded",
};

type ErrorPayload = {
  code?: unknown;
  error?: unknown;
  message?: unknown;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isAbortError = (error: unknown): boolean =>
  isRecord(error) && error.name === "AbortError";

const parseBody = (text: string): unknown => {
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

const errorMessage = (payload: unknown, status: number, statusText: string): string => {
  if (typeof payload === "string" && payload.trim()) return payload;
  if (isRecord(payload)) {
    const body = payload as ErrorPayload;
    if (typeof body.error === "string" && body.error) return body.error;
    if (typeof body.message === "string" && body.message) return body.message;
  }
  return statusText || `Request failed with status ${status}`;
};

const errorCode = (payload: unknown, status: number): string => {
  if (isRecord(payload) && typeof payload.code === "string" && payload.code) {
    return payload.code;
  }
  return STATUS_CODES[status] ?? "http_error";
};

/**
 * Fetches a same-origin app route and decodes JSON. Non-2xx responses become a
 * typed `ApiError`; transport failures use status `0` and code `network`.
 */
export const apiFetch = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
  const headers = new Headers(init.headers);
  const hasBody = init.body !== undefined && init.body !== null;
  if (hasBody && typeof init.body === "string" && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers,
      credentials: init.credentials ?? "same-origin",
    });
  } catch (cause) {
    if (isAbortError(cause)) throw cause;
    throw new ApiError(
      0,
      "network",
      cause instanceof Error ? cause.message : "Network request failed",
    );
  }

  const text = response.status === 204 ? "" : await response.text();
  const payload = parseBody(text);

  if (!response.ok) {
    throw new ApiError(
      response.status,
      errorCode(payload, response.status),
      errorMessage(payload, response.status, response.statusText),
    );
  }

  return payload as T;
};

const jsonBody = (method: "POST" | "PUT", body: unknown): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

// ---------------------------------------------------------------------------
// Ponds and wrapped keys
// ---------------------------------------------------------------------------

/** Server row summary. This is not a device-side `Pond`; `Pond.id` is local. */
export type AccountPond = {
  id: string;
  name: string | null;
  state: "synced" | "detached" | "deleting";
  keyVersion: number;
  bytesUsed: number;
  claimedAt: number | null;
  createdAt: number;
};

/** A stored wrap. Only `WrapBlob` fields are ever accepted back by the server. */
export type PondKey = {
  id: string;
  version: number;
  kdf: WrapBlob["kdf"];
  kdfSalt: string;
  wrapAlg: string;
  nonce: string;
  wrappedKey: string;
  prfSalt: string | null;
  credentialId: string | null;
  createdAt: number;
  revokedAt: number | null;
};

export type PondKeysResponse = {
  boardId: string;
  keyVersion: number;
  keys: PondKey[];
};

export const getAccountPond = async (): Promise<AccountPond | null> => {
  const response = await apiFetch<{ pond: AccountPond | null }>("/api/ponds");
  return response.pond;
};

export const createPond = async (name?: string): Promise<AccountPond> => {
  const body = name === undefined ? {} : { name };
  const response = await apiFetch<{ pond: AccountPond }>("/api/ponds", jsonBody("POST", body));
  return response.pond;
};

/**
 * Claims an unowned legacy board for the signed-in account. `authHash` proves
 * the caller holds the sync code. After a claim, the legacy bearer stops
 * working for every device that still uses the code.
 */
export const claimLegacyBoard = async (boardId: string, authHash: string): Promise<void> => {
  await apiFetch<void>(
    `/api/boards/${encodeURIComponent(boardId)}`,
    jsonBody("PUT", { authHash }),
  );
};

export const listPondKeys = (): Promise<PondKeysResponse> =>
  apiFetch<PondKeysResponse>("/api/ponds/keys");

export const putPondKeys = (wraps: WrapBlob[]): Promise<PondKeysResponse> =>
  apiFetch<PondKeysResponse>("/api/ponds/keys", jsonBody("PUT", { wraps }));

// ---------------------------------------------------------------------------
// Device tokens and extension connect codes
// ---------------------------------------------------------------------------

/** Normalized core summary plus the server fields the settings UI needs. */
export type ApiDeviceToken = DeviceTokenSummary & {
  boardId: string;
  createdAt: number;
};

type DeviceTokenPayload = {
  id: string;
  boardId: string;
  label: string;
  createdAt: number;
  lastSeenAt: number | null;
  expiresAt: number | null;
  revokedAt: number | null;
};

export type IssuedDeviceToken = {
  token: string;
  device: ApiDeviceToken;
  boardId: string;
};

export type IssuedConnectCode = {
  code: string;
  boardId: string;
  expiresAt: number;
};

const toDeviceToken = (device: DeviceTokenPayload): ApiDeviceToken => ({
  id: device.id,
  boardId: device.boardId,
  label: device.label,
  createdAt: device.createdAt,
  lastSeenAt: device.lastSeenAt ?? undefined,
  expiresAt: device.expiresAt ?? undefined,
  revokedAt: device.revokedAt ?? undefined,
});

export const listDeviceTokens = async (): Promise<ApiDeviceToken[]> => {
  const response = await apiFetch<{ devices: DeviceTokenPayload[] }>("/api/devices");
  return response.devices.map(toDeviceToken);
};

export const issueDeviceToken = async (options: {
  label?: string;
  boardId?: string;
} = {}): Promise<IssuedDeviceToken> => {
  const response = await apiFetch<{ token: string; device: DeviceTokenPayload }>("/api/devices", {
    ...jsonBody("POST", options),
  });
  return {
    token: response.token,
    device: toDeviceToken(response.device),
    boardId: response.device.boardId,
  };
};

export const revokeDeviceToken = async (id: string): Promise<void> => {
  await apiFetch<void>(`/api/devices/${encodeURIComponent(id)}`, { method: "DELETE" });
};

export const issueConnectCode = async (options: { boardId?: string } = {}): Promise<
  IssuedConnectCode
> => {
  return apiFetch<IssuedConnectCode>("/api/devices/connect", jsonBody("POST", options));
};

export const redeemConnectCode = async (code: string, label?: string): Promise<IssuedDeviceToken> => {
  const body = label === undefined ? { code } : { code, label };
  const response = await apiFetch<{
    token: string;
    device: DeviceTokenPayload;
    boardId: string;
  }>("/api/devices/connect/redeem", jsonBody("POST", body));
  return {
    token: response.token,
    device: toDeviceToken(response.device),
    boardId: response.boardId,
  };
};

// ---------------------------------------------------------------------------
// Account lifecycle
// ---------------------------------------------------------------------------

export type AccountExport = {
  format: "pond-export-v1";
  exportedAt: number;
  user: {
    id: string;
    name: string;
    email: string;
    emailVerified: number;
    image: string | null;
    createdAt: string;
    updatedAt: string;
  };
  boards: Array<{
    id: string;
    name: string | null;
    state: AccountPond["state"];
    keyVersion: number;
    bytesUsed: number;
    createdAt: number;
    claimedAt: number | null;
    deletedAt: number | null;
    records: Array<{
      id: string;
      updatedAt: number;
      deleted: boolean;
      nonce: string;
      ciphertext: string;
      sizeBytes: number;
    }>;
    changes: Array<{
      seq: number;
      recordId: string;
      updatedAt: number;
      deleted: boolean;
      nonce: string;
      ciphertext: string;
      createdAt: number;
    }>;
    keys: Array<{
      id: string;
      version: number;
      kdf: string;
      kdfSalt: string;
      wrapAlg: string;
      nonce: string;
      wrappedKey: string;
      prfSalt: string | null;
      credentialId: string | null;
      createdAt: number;
      revokedAt: number | null;
    }>;
  }>;
  devices: Array<{
    id: string;
    boardId: string;
    label: string;
    createdAt: number;
    lastSeenAt: number | null;
    expiresAt: number | null;
    revokedAt: number | null;
  }>;
};

export const deleteAccount = async (): Promise<{ deleted: boolean }> =>
  apiFetch<{ deleted: boolean }>("/api/account", { method: "DELETE" });

export const exportAccount = (): Promise<AccountExport> =>
  apiFetch<AccountExport>("/api/account/export");
