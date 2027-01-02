import {
  createSharedCollection,
  MAX_COLLECTION_PAYLOAD_BYTES,
  resolveOptionalSessionUserId,
} from "@/lib/server/collections";
import { badRequest, handle, HttpError, json, options, tooManyRequests } from "@/lib/server/http";
import { assertSameOrigin } from "@/lib/server/principal";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";

export const runtime = "nodejs";

export const POST = (request: Request) =>
  handle(async () => {
    assertSameOrigin(request);

    const limit = rateLimit(`collection-create:${clientIp(request)}`, 20, 60 * 60 * 1000);
    if (!limit.ok) return tooManyRequests(limit.retryAfter);

    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > MAX_COLLECTION_PAYLOAD_BYTES) {
      throw new HttpError(413, "payload too large");
    }

    let body: unknown;
    try {
      body = raw.trim() ? JSON.parse(raw) : undefined;
    } catch {
      return badRequest("invalid json");
    }

    const ownerUserId = await resolveOptionalSessionUserId(request);
    const { collection, manageToken } = createSharedCollection(body, { ownerUserId });
    return json(
      { collection, sharePath: `/c/${collection.id}`, manageToken },
      { status: 201 },
    );
  });

export const OPTIONS = () => options();
