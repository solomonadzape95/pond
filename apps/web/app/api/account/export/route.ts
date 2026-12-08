import { exportAccountData } from "@/lib/server/ponds";
import { handle, json, notFound, options, tooManyRequests } from "@/lib/server/http";
import { requireUser } from "@/lib/server/principal";
import { rateLimit } from "@/lib/server/rate-limit";

export const runtime = "nodejs";

export const GET = (request: Request) =>
  handle(async () => {
    const userId = await requireUser(request);

    const limit = rateLimit(`account-export:${userId}`, 20, 60 * 60 * 1000);
    if (!limit.ok) return tooManyRequests(limit.retryAfter);

    const exported = exportAccountData(userId);
    if (!exported) return notFound("account not found");

    return json(exported, {
      headers: { "content-disposition": 'attachment; filename="pond-export.json"' },
    });
  });

export const OPTIONS = () => options();
