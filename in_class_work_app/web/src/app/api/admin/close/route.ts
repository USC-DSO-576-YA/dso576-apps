import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readAdmin } from "@/lib/auth";
import { closeOpenSession } from "@/lib/sessions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/admin/close — close the open session now and auto-finalize drafts.
export async function POST(req: NextRequest) {
  return guard(async () => {
    if (!readAdmin(req)) return errorJson("unauthorized", 401);
    const session = await closeOpenSession(Date.now());
    if (!session) return errorJson("not_live", 409);
    return json({ ok: true, session_id: session.id });
  });
}
