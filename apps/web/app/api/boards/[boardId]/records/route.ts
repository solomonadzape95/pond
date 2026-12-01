import {
  boardIdSchema,
  pullChanges,
  pushChanges,
  pushSchema,
  verifyBoardToken,
} from "@/lib/server/db";
import { badRequest, json, options, tooManyRequests, unauthorized } from "@/lib/server/http";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";

export const runtime = "nodejs";

const getToken = (request: Request): string | null => {
  const header = request.headers.get("authorization");
  if (!header?.startsWith("Bearer ")) return null;
  return header.slice("Bearer ".length).trim() || null;
};

export const GET = async (
  request: Request,
  { params }: { params: Promise<{ boardId: string }> },
) => {
  const { boardId } = await params;
  if (!boardIdSchema.safeParse(boardId).success) return badRequest("invalid board id");

  const limit = rateLimit(`records:${boardId}:${clientIp(request)}`, 240, 60 * 1000);
  if (!limit.ok) return tooManyRequests(limit.retryAfter);

  const token = getToken(request);
  if (!token || !verifyBoardToken(boardId, token)) return unauthorized();

  const sinceSeq = Number(new URL(request.url).searchParams.get("sinceSeq") ?? 0);
  if (!Number.isFinite(sinceSeq) || sinceSeq < 0) return badRequest("invalid sinceSeq");

  const result = pullChanges(boardId, sinceSeq);
  return json({
    seq: result.seq,
    records: result.records.map((record) => ({
      id: record.record_id,
      updatedAt: record.updated_at,
      deleted: Boolean(record.deleted),
      nonce: record.nonce,
      ciphertext: record.ciphertext,
    })),
  });
};

export const POST = async (
  request: Request,
  { params }: { params: Promise<{ boardId: string }> },
) => {
  const { boardId } = await params;
  if (!boardIdSchema.safeParse(boardId).success) return badRequest("invalid board id");

  const limit = rateLimit(`records:${boardId}:${clientIp(request)}`, 240, 60 * 1000);
  if (!limit.ok) return tooManyRequests(limit.retryAfter);

  const token = getToken(request);
  if (!token || !verifyBoardToken(boardId, token)) return unauthorized();

  const length = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(length) && length > 2_000_000) return badRequest("payload too large");
  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return badRequest("invalid body");
  }
  if (raw.length > 2_000_000) return badRequest("payload too large");
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return badRequest("invalid json");
  }
  const parsed = pushSchema.safeParse(body);
  if (!parsed.success) return badRequest("invalid records");

  const accepted = pushChanges(boardId, parsed.data.records);
  return json({ accepted });
};

export const OPTIONS = () => options();
