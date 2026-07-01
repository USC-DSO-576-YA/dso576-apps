import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readAdmin } from "@/lib/auth";
import { canActOnSection } from "@/lib/adminScope";
import { extendSession } from "@/lib/sessions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/admin/extend { section_id, minutes } — add minutes to that section's
// live session timer.
export async function POST(req: NextRequest) {
  return guard(async () => {
    const admin = readAdmin(req);
    if (!admin) return errorJson("unauthorized", 401);
    const body = (await req.json().catch(() => null)) as { section_id?: unknown; minutes?: unknown } | null;
    const sectionId = typeof body?.section_id === "string" ? body.section_id : "";
    if (!sectionId) return errorJson("section_required", 400);
    if (!(await canActOnSection(admin.scope, sectionId))) return errorJson("forbidden_section", 403);

    const minutes = Number(body?.minutes);
    if (!Number.isFinite(minutes) || minutes < 1 || minutes > 180) {
      return errorJson("bad_minutes", 400);
    }
    const session = await extendSession(Math.round(minutes), Date.now(), sectionId);
    if (!session) return errorJson("not_live", 409);
    return json({ ok: true, closes_at: session.closes_at });
  });
}
