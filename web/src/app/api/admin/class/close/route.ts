import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/session";
import { canActOnSection } from "@/lib/core/sections";
import { closeOpenSession } from "@/lib/class/sessions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/admin/class/close { section_id } — close the section's open
// session now (drafts auto-finalize). Idempotent-ish: 404 if nothing is open.
// requireAdmin first; the section must be in the caller's scope.
export async function POST(req: NextRequest) {
  return guard(async () => {
    const admin = requireAdmin(req);
    const body = (await req.json().catch(() => null)) as { section_id?: unknown } | null;

    const sectionId = typeof body?.section_id === "string" ? body.section_id : "";
    if (!sectionId) return errorJson("section_required", 400);
    if (!(await canActOnSection(admin.scope, sectionId))) return errorJson("forbidden", 403);

    const closed = await closeOpenSession(Date.now(), sectionId);
    if (!closed) return errorJson("no_open_session", 404);
    return json({ ok: true, session_id: closed.id, closed_at: closed.closed_at });
  });
}
