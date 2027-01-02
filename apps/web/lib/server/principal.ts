import { createHash } from "node:crypto";
import { getBoard, getDb, verifyBoardToken, type BoardRow } from "./db";
import { HttpError } from "./http";

export const DEVICE_TOKEN_PREFIX = "pond_dev_";
const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const LAST_SEEN_REFRESH_MS = 60_000;

let authModule: Promise<typeof import("./auth")> | undefined;
const getAuth = () => {
  authModule ??= import("./auth").catch((error: unknown) => {
    // Do not cache a transient import/DB failure forever.
    authModule = undefined;
    throw error;
  });
  return authModule;
};

export type Principal =
  | { kind: "session"; userId: string }
  | { kind: "device"; userId: string; boardId: string; tokenId: string };

export type LegacyPrincipal = { kind: "legacy" };

export type BoardAccess = {
  board: BoardRow;
  principal: Principal | LegacyPrincipal;
};

export type DeviceTokenAuth =
  | { kind: "device"; userId: string; boardId: string; tokenId: string }
  | { kind: "invalid"; reason: "unknown" | "revoked" | "expired" };

/** Device tokens are stored only as this domain-separated hash. */
export const hashDeviceToken = (token: string): string =>
  createHash("sha256").update(`pond-device:${token}`).digest("base64url");

export const getBearerToken = (request: Request): string | null => {
  const header = request.headers.get("authorization");
  if (!header?.startsWith("Bearer ")) return null;
  return header.slice("Bearer ".length).trim() || null;
};

const normalizeOrigin = (value: string): string => {
  const trimmed = value.trim().replace(/\/+$/, "");
  try {
    const url = new URL(trimmed);
    // `chrome-extension://` and other non-special schemes report "null", so
    // keep the raw value for those.
    if (url.protocol === "http:" || url.protocol === "https:") return url.origin;
  } catch {
    // Fall through to the raw configured value.
  }
  return trimmed;
};

const configuredOrigins = (): string[] => {
  const raw = [
    process.env.BETTER_AUTH_URL,
    process.env.NEXT_PUBLIC_APP_URL,
    process.env.WEBAUTHN_ORIGIN,
    process.env.CORS_ORIGIN,
  ]
    .flatMap((value) => value?.split(",") ?? [])
    .map(normalizeOrigin)
    .filter((value) => value.length > 0 && value !== "*" && value !== "null");

  return [...new Set(raw)];
};

/**
 * Cookie-authenticated mutations must come from a trusted web origin. Device
 * token requests are not cookie based and intentionally skip this check.
 */
export const assertSameOrigin = (request: Request): void => {
  if (!MUTATING_METHODS.has(request.method.toUpperCase())) return;

  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");

  if (origin) {
    const allowed = new Set(configuredOrigins());
    try {
      allowed.add(new URL(request.url).origin);
    } catch {
      // The request URL is normally absolute; a malformed one simply gets no
      // extra allowance.
    }
    const host =
      request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
      request.headers.get("host")?.trim();
    if (host) {
      const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
      const proto =
        forwardedProto === "https" || forwardedProto === "http"
          ? forwardedProto
          : request.url.startsWith("https:")
            ? "https"
            : "http";
      allowed.add(normalizeOrigin(`${proto}://${host}`));
    }
    if (!allowed.has(normalizeOrigin(origin))) {
      throw new HttpError(403, "cross-origin request rejected");
    }
    return;
  }

  if (fetchSite && !["same-origin", "same-site", "none"].includes(fetchSite)) {
    throw new HttpError(403, "cross-origin request rejected");
  }
};

export const authenticateDeviceToken = (token: string): DeviceTokenAuth => {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT id, user_id, board_id, expires_at, revoked_at, last_seen_at
       FROM device_tokens WHERE token_hash = ?`,
    )
    .get(hashDeviceToken(token)) as
    | {
        id: string;
        user_id: string;
        board_id: string;
        expires_at: number | null;
        revoked_at: number | null;
        last_seen_at: number | null;
      }
    | undefined;

  if (!row) return { kind: "invalid", reason: "unknown" };
  if (row.revoked_at !== null) return { kind: "invalid", reason: "revoked" };

  const now = Date.now();
  if (row.expires_at !== null && row.expires_at <= now) {
    return { kind: "invalid", reason: "expired" };
  }

  if (row.last_seen_at === null || row.last_seen_at < now - LAST_SEEN_REFRESH_MS) {
    db.prepare("UPDATE device_tokens SET last_seen_at = ? WHERE id = ?").run(now, row.id);
  }

  return { kind: "device", userId: row.user_id, boardId: row.board_id, tokenId: row.id };
};

/**
 * Resolve either the Better Auth session cookie or a board-scoped device token.
 * Legacy board bearer hashes are not principals; they are handled explicitly by
 * `requireBoardAccess({ allowLegacy: true })`.
 */
export const resolvePrincipal = async (request: Request): Promise<Principal | null> => {
  const token = getBearerToken(request);

  if (token?.startsWith(DEVICE_TOKEN_PREFIX)) {
    const device = authenticateDeviceToken(token);
    if (device.kind !== "device") return null;
    return {
      kind: "device",
      userId: device.userId,
      boardId: device.boardId,
      tokenId: device.tokenId,
    };
  }

  // Lazy so route modules can be imported at build time without opening the
  // database or evaluating the Better Auth provider configuration. Caching the
  // promise also keeps concurrent first requests on one auth instance.
  const { auth } = await getAuth();
  const result = await auth.api.getSession({ headers: request.headers });
  if (!result?.user?.id) return null;
  return { kind: "session", userId: result.user.id };
};

/** Session-only endpoints (ponds, keys, devices, account). */
export const requireUser = async (request: Request): Promise<string> => {
  const principal = await resolvePrincipal(request);
  if (!principal || principal.kind !== "session") {
    throw new HttpError(401, "unauthorized");
  }
  assertSameOrigin(request);
  return principal.userId;
};

/**
 * Authorize an owned board for sessions and device tokens. Unowned boards keep
 * their legacy bearer path only when `allowLegacy` is explicitly set.
 */
export const requireBoardAccess = async (
  request: Request,
  boardId: string,
  options: { allowLegacy?: boolean; missingStatus?: 401 | 404 } = {},
): Promise<BoardAccess> => {
  const board = getBoard(boardId);
  if (!board) {
    throw new HttpError(options.missingStatus ?? 404, options.missingStatus === 401 ? "unauthorized" : "not found");
  }
  if (board.deleted_at !== null || board.state === "deleting") {
    throw new HttpError(403, "board is being deleted");
  }

  if (board.owner_user_id === null) {
    if (!options.allowLegacy) {
      throw new HttpError(403, "board is not account-owned");
    }
    const token = getBearerToken(request);
    if (!token || !verifyBoardToken(boardId, token)) {
      throw new HttpError(401, "unauthorized");
    }
    return { board, principal: { kind: "legacy" } };
  }

  const principal = await resolvePrincipal(request);
  if (!principal) throw new HttpError(401, "unauthorized");

  if (principal.kind === "device" && principal.boardId !== boardId) {
    throw new HttpError(403, "device token is scoped to another board");
  }
  if (principal.userId !== board.owner_user_id) {
    throw new HttpError(403, "forbidden");
  }

  if (principal.kind === "session") assertSameOrigin(request);
  return { board, principal };
};
