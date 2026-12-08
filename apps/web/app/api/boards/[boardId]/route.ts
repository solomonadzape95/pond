import { z } from "zod";
import { authHashSchema, boardIdSchema, getBoard, registerBoard } from "@/lib/server/db";
import {
  badRequest,
  conflict,
  forbidden,
  handle,
  noContent,
  options,
  tooManyRequests,
  unauthorized,
} from "@/lib/server/http";
import { claimLegacyBoard } from "@/lib/server/ponds";
import { assertSameOrigin, resolvePrincipal } from "@/lib/server/principal";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";

export const runtime = "nodejs";

const bodySchema = z.strictObject({ authHash: authHashSchema.optional() });

/**
 * Legacy registration/claim endpoint.
 *
 * - Missing board: creates a legacy unowned board with `authHash` (current
 *   sync-code clients keep working).
 * - Unowned board: verifies the legacy hash; a signed-in browser may claim it
 *   one time. Claiming clears the hash so the old bearer stops working.
 * - Owned board: requires the owning session or a device token scoped to this
 *   board. The legacy hash is never sufficient after claim.
 */
export const PUT = (request: Request, { params }: { params: Promise<{ boardId: string }> }) =>
  handle(async () => {
    const { boardId } = await params;
    if (!boardIdSchema.safeParse(boardId).success) return badRequest("invalid board id");

    const ip = clientIp(request);
    const requestLimit = rateLimit(`board-put:${ip}`, 1_200, 60 * 60 * 1000);
    if (!requestLimit.ok) return tooManyRequests(requestLimit.retryAfter);

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return badRequest("invalid json");
    }
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) return badRequest("invalid auth hash");
    const authHash = parsed.data.authHash;

    const board = getBoard(boardId);

    if (!board) {
      const createLimit = rateLimit(`board-create:${ip}`, 20, 60 * 60 * 1000);
      if (!createLimit.ok) return tooManyRequests(createLimit.retryAfter);
      if (!authHash) return badRequest("invalid auth hash");

      const principal = await resolvePrincipal(request);
      if (principal?.kind === "device") return forbidden("device tokens cannot create ponds");
      if (principal?.kind === "session") assertSameOrigin(request);

      const result = registerBoard(boardId, authHash);
      if (result === "unauthorized") return unauthorized();
      return noContent();
    }

    if (board.deleted_at !== null || board.state === "deleting") {
      return forbidden("board is being deleted");
    }

    const principal = await resolvePrincipal(request);

    if (board.owner_user_id !== null) {
      if (!principal) return unauthorized();
      if (principal.kind === "device" && principal.boardId !== boardId) {
        return forbidden("device token is scoped to another board");
      }
      if (principal.userId !== board.owner_user_id) return forbidden();
      if (principal.kind === "session") assertSameOrigin(request);
      return noContent();
    }

    if (!authHash) return unauthorized();
    const registered = registerBoard(boardId, authHash);
    if (registered === "unauthorized") return unauthorized();

    if (principal?.kind === "device") {
      return forbidden("legacy boards cannot be claimed by a device token");
    }

    if (principal?.kind === "session") {
      assertSameOrigin(request);
      const result = claimLegacyBoard(principal.userId, boardId, authHash, { ip });
      if (result === "claimed" || result === "already-owned") return noContent();
      if (result === "conflict") return conflict("account already has a pond");
      return unauthorized();
    }

    return noContent();
  });

export const OPTIONS = () => options();
