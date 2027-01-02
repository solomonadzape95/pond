export const CORS_HEADERS = {
  "access-control-allow-origin": process.env.CORS_ORIGIN ?? "*",
  "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
  "access-control-allow-headers": "authorization,content-type,x-collection-token",
  "access-control-max-age": "86400",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
};

export const json = (body: unknown, init: ResponseInit = {}): Response =>
  Response.json(body, { ...init, headers: { ...CORS_HEADERS, ...init.headers } });

export const noContent = (): Response =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

export const unauthorized = (): Response =>
  json({ error: "unauthorized" }, { status: 401 });

export const forbidden = (message = "forbidden"): Response =>
  json({ error: message }, { status: 403 });

export const notFound = (message = "not found"): Response =>
  json({ error: message }, { status: 404 });

export const badRequest = (message: string): Response =>
  json({ error: message }, { status: 400 });

export const conflict = (message = "conflict"): Response =>
  json({ error: message }, { status: 409 });

export const insufficientStorage = (message = "quota exceeded"): Response =>
  json({ error: message }, { status: 507 });

export const tooManyRequests = (retryAfter: number): Response =>
  json(
    { error: "too many requests" },
    { status: 429, headers: { "retry-after": String(retryAfter) } },
  );

export const options = (): Response =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

/**
 * Shared error type for server helpers. Route handlers run their body through
 * `handle()` so a helper can fail with a safe status/message instead of
 * duplicating response plumbing at every call site.
 */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export const handle = async (run: () => Promise<Response>): Promise<Response> => {
  try {
    return await run();
  } catch (error) {
    if (error instanceof HttpError) {
      return json({ error: error.message }, { status: error.status });
    }
    console.error("[api]", error);
    return json({ error: "internal server error" }, { status: 500 });
  }
};
