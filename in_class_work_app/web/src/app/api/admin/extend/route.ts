import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readAdmin } from "@/lib/auth";
import { extendSession } from "@/lib/sessions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/admin/extend { minutes } — add minutes to the live session's timer.
export async function POST(req: NextRequest) {
  return guard(async () => {
    if (!readAdmin(req)) return errorJson("unauthorized", 401);
    const body = (await req.json().catch(() => null)) as { minutes?: unknown } | null;
    const minutes = Number(body?.minutes);
    if (!Number.isFinite(minutes) || minutes < 1 || minutes > 180) {
      return errorJson("bad_minutes", 400);
    }
    const session = await extendSession(Math.round(minutes), Date.now());
    if (!session) return errorJson("not_live", 409);
    return json({ ok: true, closes_at: session.closes_at });
  });
}
