import { z } from "zod";
import { badRequest, handle, json, options, tooManyRequests } from "@/lib/server/http";
import { createAccountPond, getAccountPond, pondSummary } from "@/lib/server/ponds";
import { requireUser } from "@/lib/server/principal";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";

export const runtime = "nodejs";

const createSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(120).optional(),
  })
  .optional();

export const GET = (request: Request) =>
  handle(async () => {
    const userId = await requireUser(request);
    const board = getAccountPond(userId);
    return json({ pond: board ? pondSummary(board) : null });
  });

export const POST = (request: Request) =>
  handle(async () => {
    const userId = await requireUser(request);

    const limit = rateLimit(`pond-create:${userId}`, 10, 60 * 60 * 1000);
    if (!limit.ok) return tooManyRequests(limit.retryAfter);

    let body: unknown = {};
    try {
      const raw = await request.text();
      if (raw.trim()) body = JSON.parse(raw);
    } catch {
      return badRequest("invalid json");
    }

    const parsed = createSchema.safeParse(body);
    if (!parsed.success) return badRequest("invalid pond");

    const pond = createAccountPond(userId, parsed.data?.name, { ip: clientIp(request) });
    return json({ pond }, { status: 201 });
  });

export const OPTIONS = () => options();
