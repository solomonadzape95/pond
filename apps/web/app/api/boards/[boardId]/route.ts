import { z } from "zod";
import { authHashSchema, boardExists, boardIdSchema, registerBoard } from "@/lib/server/db";
import { badRequest, noContent, options, tooManyRequests, unauthorized } from "@/lib/server/http";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";

export const runtime = "nodejs";

const bodySchema = z.object({ authHash: authHashSchema });

export const PUT = async (
  request: Request,
  { params }: { params: Promise<{ boardId: string }> },
) => {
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

  if (!boardExists(boardId)) {
    const createLimit = rateLimit(`board-create:${ip}`, 20, 60 * 60 * 1000);
    if (!createLimit.ok) return tooManyRequests(createLimit.retryAfter);
  }

  const result = registerBoard(boardId, parsed.data.authHash);
  if (result === "unauthorized") return unauthorized();
  return noContent();
};

export const OPTIONS = () => options();
