import { revokeDeviceToken } from "@/lib/server/devices";
import { badRequest, handle, noContent, notFound, options, tooManyRequests } from "@/lib/server/http";
import { requireUser } from "@/lib/server/principal";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";

export const runtime = "nodejs";

const idSchema = /^[A-Za-z0-9_-]{8,64}$/;

export const DELETE = (request: Request, { params }: { params: Promise<{ id: string }> }) =>
  handle(async () => {
    const userId = await requireUser(request);

    const limit = rateLimit(`device-revoke:${userId}`, 120, 60 * 60 * 1000);
    if (!limit.ok) return tooManyRequests(limit.retryAfter);

    const { id } = await params;
    if (!idSchema.test(id)) return badRequest("invalid device id");

    if (!revokeDeviceToken(userId, id, { ip: clientIp(request) })) {
      return notFound("device not found");
    }
    return noContent();
  });

export const OPTIONS = () => options();
