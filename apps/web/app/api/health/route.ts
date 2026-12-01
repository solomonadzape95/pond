import { getDb } from "@/lib/server/db";
import { json, options } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = () => {
  try {
    getDb().prepare("SELECT 1").get();
    return json({ ok: true });
  } catch {
    return json({ ok: false }, { status: 503 });
  }
};

export const OPTIONS = () => options();
