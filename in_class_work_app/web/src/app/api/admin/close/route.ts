import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readAdmin } from "@/lib/auth";
import { canActOnSection } from "@/lib/adminScope";
import { closeOpenSession } from "@/lib/sessions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/admin/close { section_id } — close THAT section's open session now
// and auto-finalize its drafts.
export async function POST(req: NextRequest) {
  return guard(async () => {
    const admin = readAdmin(req);
    if (!admin) return errorJson("unauthorized", 401);
    const body = (await req.json().catch(() => null)) as { section_id?: unknown } | null;
    const sectionId = typeof body?.section_id === "string" ? body.section_id : "";
    if (!sectionId) return errorJson("section_required", 400);
    if (!(await canActOnSection(admin.scope, sectionId))) return errorJson("forbidden_section", 403);

    const session = await closeOpenSession(Date.now(), sectionId);
    if (!session) return errorJson("not_live", 409);
    return json({ ok: true, session_id: session.id });
  });
}
