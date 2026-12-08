import { z } from "zod";
import {
  badRequest,
  handle,
  HttpError,
  json,
  options,
  tooManyRequests,
} from "@/lib/server/http";
import { keyView, listPondKeys, putPondKeys } from "@/lib/server/keys";
import { getAccountPond } from "@/lib/server/ponds";
import {
  DEVICE_TOKEN_PREFIX,
  getBearerToken,
  requireUser,
  resolvePrincipal,
} from "@/lib/server/principal";
import { rateLimit } from "@/lib/server/rate-limit";

export const runtime = "nodejs";

const putSchema = z.strictObject({
  wraps: z.array(z.unknown()).min(1).max(20),
});

const accountPond = (userId: string) => {
  const board = getAccountPond(userId);
  if (!board) throw new HttpError(404, "pond not found");
  if (board.deleted_at !== null || board.state === "deleting") {
    throw new HttpError(409, "pond is being deleted");
  }
  return board;
};

/**
 * Reads the wrapped keys for the account pond. A board-scoped device token may
 * read (never write) the wraps of its own board, so a connected extension can
 * unwrap the DEK locally with the recovery code. Wraps are opaque ciphertext.
 */
export const GET = (request: Request) =>
  handle(async () => {
    const token = getBearerToken(request);
    let board: ReturnType<typeof accountPond>;
    if (token?.startsWith(DEVICE_TOKEN_PREFIX)) {
      const principal = await resolvePrincipal(request);
      if (!principal || principal.kind !== "device") throw new HttpError(401, "unauthorized");
      board = accountPond(principal.userId);
      if (board.id !== principal.boardId) {
        throw new HttpError(403, "device token is scoped to another board");
      }
    } else {
      board = accountPond(await requireUser(request));
    }
    const keys = listPondKeys(board.id);
    return json({ boardId: board.id, keyVersion: board.key_version, keys: keys.map(keyView) });
  });

export const PUT = (request: Request) =>
  handle(async () => {
    const userId = await requireUser(request);

    const limit = rateLimit(`pond-keys:${userId}`, 60, 60 * 60 * 1000);
    if (!limit.ok) return tooManyRequests(limit.retryAfter);

    const board = accountPond(userId);

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return badRequest("invalid json");
    }

    const parsed = putSchema.safeParse(body);
    if (!parsed.success) return badRequest("invalid wrapped keys");

    const keys = putPondKeys(board.id, parsed.data.wraps);
    const updated = getAccountPond(userId);
    return json({
      boardId: board.id,
      keyVersion: updated?.key_version ?? 0,
      keys: keys.map(keyView),
    });
  });

export const OPTIONS = () => options();
