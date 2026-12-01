export const CORS_HEADERS = {
  "access-control-allow-origin": process.env.CORS_ORIGIN ?? "*",
  "access-control-allow-methods": "GET,POST,PUT,OPTIONS",
  "access-control-allow-headers": "authorization,content-type",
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

export const badRequest = (message: string): Response =>
  json({ error: message }, { status: 400 });

export const tooManyRequests = (retryAfter: number): Response =>
  json(
    { error: "too many requests" },
    { status: 429, headers: { "retry-after": String(retryAfter) } },
  );

export const options = (): Response =>
  new Response(null, { status: 204, headers: CORS_HEADERS });
