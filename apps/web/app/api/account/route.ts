import { deleteAccountData } from "@/lib/server/ponds";
import { handle, json, notFound, options, tooManyRequests } from "@/lib/server/http";
import { requireUser } from "@/lib/server/principal";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";

export const runtime = "nodejs";

export const DELETE = (request: Request) =>
  handle(async () => {
    const userId = await requireUser(request);

    const limit = rateLimit(`account-delete:${userId}`, 3, 60 * 60 * 1000);
    if (!limit.ok) return tooManyRequests(limit.retryAfter);

    if (!deleteAccountData(userId, { ip: clientIp(request) })) {
      return notFound("account not found");
    }
    return json({ deleted: true });
  });

export const OPTIONS = () => options();
