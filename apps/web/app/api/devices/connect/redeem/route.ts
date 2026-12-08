import { z } from "zod";
import { redeemConnectCode } from "@/lib/server/devices";
import {
  badRequest,
  handle,
  json,
  options,
  tooManyRequests,
  unauthorized,
} from "@/lib/server/http";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";

export const runtime = "nodejs";

const redeemSchema = z.strictObject({
  code: z.string().trim().min(16).max(128),
  label: z.string().trim().min(1).max(80).optional(),
});

export const POST = (request: Request) =>
  handle(async () => {
    const ip = clientIp(request);
    const limit = rateLimit(`device-connect-redeem:${ip}`, 10, 10 * 60 * 1000);
    if (!limit.ok) return tooManyRequests(limit.retryAfter);

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return badRequest("invalid json");
    }

    const parsed = redeemSchema.safeParse(body);
    if (!parsed.success) return badRequest("invalid connect code");

    const issued = redeemConnectCode(parsed.data.code, { label: parsed.data.label, ip });
    if (!issued) return unauthorized();

    return json({ ...issued, boardId: issued.device.boardId }, { status: 201 });
  });

export const OPTIONS = () => options();
