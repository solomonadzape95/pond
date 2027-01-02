import {
  deleteSharedCollection,
  getSharedCollection,
  MAX_COLLECTION_PAYLOAD_BYTES,
  resolveOptionalSessionUserId,
  updateSharedCollection,
} from "@/lib/server/collections";
import {
  badRequest,
  handle,
  HttpError,
  json,
  noContent,
  notFound,
  options,
  tooManyRequests,
} from "@/lib/server/http";
import { assertSameOrigin } from "@/lib/server/principal";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";

export const runtime = "nodejs";

type CollectionRouteContext = {
  params: Promise<{ id: string }>;
};

const readBody = async (request: Request): Promise<{ ok: true; body: unknown } | { ok: false; response: Response }> => {
  const raw = await request.text();
  if (Buffer.byteLength(raw, "utf8") > MAX_COLLECTION_PAYLOAD_BYTES) {
    throw new HttpError(413, "payload too large");
  }
  if (!raw.trim()) return { ok: true, body: undefined };
  try {
    return { ok: true, body: JSON.parse(raw) };
  } catch {
    return { ok: false, response: badRequest("invalid json") };
  }
};

export const GET = (_request: Request, context: CollectionRouteContext) =>
  handle(async () => {
    const { id } = await context.params;
    const collection = getSharedCollection(id);
    if (!collection) return notFound("collection not found");
    return json({ collection });
  });

export const PATCH = (request: Request, context: CollectionRouteContext) =>
  handle(async () => {
    const { id } = await context.params;
    assertSameOrigin(request);

    const limit = rateLimit(`collection-update:${clientIp(request)}`, 60, 60 * 60 * 1000);
    if (!limit.ok) return tooManyRequests(limit.retryAfter);

    const parsedBody = await readBody(request);
    if (!parsedBody.ok) return parsedBody.response;

    const userId = await resolveOptionalSessionUserId(request);
    const collection = updateSharedCollection(id, parsedBody.body, {
      manageToken: request.headers.get("x-collection-token"),
      userId,
    });
    return json({ collection });
  });

export const DELETE = (request: Request, context: CollectionRouteContext) =>
  handle(async () => {
    const { id } = await context.params;
    assertSameOrigin(request);

    const limit = rateLimit(`collection-delete:${clientIp(request)}`, 60, 60 * 60 * 1000);
    if (!limit.ok) return tooManyRequests(limit.retryAfter);

    const userId = await resolveOptionalSessionUserId(request);
    deleteSharedCollection(id, {
      manageToken: request.headers.get("x-collection-token"),
      userId,
    });
    return noContent();
  });

export const OPTIONS = () => options();
