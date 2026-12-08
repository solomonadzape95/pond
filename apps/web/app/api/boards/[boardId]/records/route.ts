import { boardIdSchema, pullChanges, pushChanges, pushSchema } from "@/lib/server/db";
import {
  badRequest,
  handle,
  insufficientStorage,
  json,
  options,
  tooManyRequests,
} from "@/lib/server/http";
import { requireBoardAccess } from "@/lib/server/principal";
import { QuotaExceededError } from "@/lib/server/quotas";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";

export const runtime = "nodejs";

export const GET = (request: Request, { params }: { params: Promise<{ boardId: string }> }) =>
  handle(async () => {
    const { boardId } = await params;
    if (!boardIdSchema.safeParse(boardId).success) return badRequest("invalid board id");

    const limit = rateLimit(`records:${boardId}:${clientIp(request)}`, 240, 60 * 1000);
    if (!limit.ok) return tooManyRequests(limit.retryAfter);

    // Legacy unowned boards keep the old bearer path until they are claimed.
    // Owned boards require a session or a device token scoped to this board.
    await requireBoardAccess(request, boardId, { allowLegacy: true, missingStatus: 401 });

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
  });

export const POST = (request: Request, { params }: { params: Promise<{ boardId: string }> }) =>
  handle(async () => {
    const { boardId } = await params;
    if (!boardIdSchema.safeParse(boardId).success) return badRequest("invalid board id");

    const limit = rateLimit(`records:${boardId}:${clientIp(request)}`, 240, 60 * 1000);
    if (!limit.ok) return tooManyRequests(limit.retryAfter);

    await requireBoardAccess(request, boardId, { allowLegacy: true, missingStatus: 401 });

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

    try {
      const accepted = pushChanges(boardId, parsed.data.records);
      return json({ accepted });
    } catch (error) {
      if (error instanceof QuotaExceededError) return insufficientStorage(error.message);
      throw error;
    }
  });

export const OPTIONS = () => options();
