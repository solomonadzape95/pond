type Bucket = {
  count: number;
  resetAt: number;
};

export type RateLimitResult =
  | { ok: true; remaining: number }
  | { ok: false; retryAfter: number };

const buckets = new Map<string, Bucket>();
const MAX_BUCKETS = 20_000;

const prune = (now: number) => {
  if (buckets.size < MAX_BUCKETS) return;

  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }

  // A flood of unique keys should not grow memory without bound.
  if (buckets.size < MAX_BUCKETS) return;
  let removed = 0;
  for (const key of buckets.keys()) {
    buckets.delete(key);
    removed += 1;
    if (removed >= 2_000) break;
  }
};

export const rateLimit = (
  key: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
): RateLimitResult => {
  const existing = buckets.get(key);

  if (!existing || existing.resetAt <= now) {
    prune(now);
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true, remaining: Math.max(0, limit - 1) };
  }

  existing.count += 1;

  if (existing.count > limit) {
    return {
      ok: false,
      retryAfter: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }

  return { ok: true, remaining: Math.max(0, limit - existing.count) };
};

export const clearRateLimit = (key: string) => {
  buckets.delete(key);
};

export const clientIpFromHeaders = (headers: Headers): string => {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded;

  return headers.get("cf-connecting-ip")?.trim() || headers.get("x-real-ip")?.trim() || "local";
};

export const clientIp = (request: Request): string => clientIpFromHeaders(request.headers);
