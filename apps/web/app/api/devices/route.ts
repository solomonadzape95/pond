import { z } from "zod";
import { issueDeviceToken, listDeviceTokens } from "@/lib/server/devices";
import {
  badRequest,
  handle,
  HttpError,
  json,
  options,
  tooManyRequests,
} from "@/lib/server/http";
import { getAccountPond } from "@/lib/server/ponds";
import { requireUser } from "@/lib/server/principal";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";

export const runtime = "nodejs";

const issueSchema = z
  .strictObject({
    label: z.string().trim().min(1).max(80).optional(),
    boardId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/).optional(),
  })
  .optional();

const requirePond = (userId: string) => {
  const board = getAccountPond(userId);
  if (!board) throw new HttpError(409, "create a pond before connecting a device");
  if (board.deleted_at !== null || board.state === "deleting") {
    throw new HttpError(409, "pond is being deleted");
  }
  return board;
};

export const GET = (request: Request) =>
  handle(async () => {
    const userId = await requireUser(request);
    return json({ devices: listDeviceTokens(userId) });
  });

export const POST = (request: Request) =>
  handle(async () => {
    const userId = await requireUser(request);

    const limit = rateLimit(`device-issue:${userId}`, 30, 60 * 60 * 1000);
    if (!limit.ok) return tooManyRequests(limit.retryAfter);

    let body: unknown = {};
    try {
      const raw = await request.text();
      if (raw.trim()) body = JSON.parse(raw);
    } catch {
      return badRequest("invalid json");
    }

    const parsed = issueSchema.safeParse(body);
    if (!parsed.success) return badRequest("invalid device");

    const board = requirePond(userId);
    if (parsed.data?.boardId && parsed.data.boardId !== board.id) {
      throw new HttpError(403, "device token must be scoped to the account pond");
    }

    const issued = issueDeviceToken(userId, board.id, {
      label: parsed.data?.label,
      ip: clientIp(request),
    });
    return json(issued, { status: 201 });
  });

export const OPTIONS = () => options();
