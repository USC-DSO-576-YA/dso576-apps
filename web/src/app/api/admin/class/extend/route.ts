import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/session";
import { canActOnSection } from "@/lib/core/sections";
import { extendSession } from "@/lib/class/sessions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MINUTES_MIN = 1;
const MINUTES_MAX = 60;

// POST /api/admin/class/extend { section_id, minutes } — add minutes to the
// section's LIVE session. 404 if nothing is live. requireAdmin first; the
// section must be in the caller's scope.
export async function POST(req: NextRequest) {
  return guard(async () => {
    const admin = requireAdmin(req);
    const body = (await req.json().catch(() => null)) as {
      section_id?: unknown;
      minutes?: unknown;
    } | null;

    const sectionId = typeof body?.section_id === "string" ? body.section_id : "";
    if (!sectionId) return errorJson("section_required", 400);
    if (!(await canActOnSection(admin.scope, sectionId))) return errorJson("forbidden", 403);

    const minutes = Number(body?.minutes);
    if (!Number.isFinite(minutes) || minutes < MINUTES_MIN || minutes > MINUTES_MAX) {
      return errorJson("bad_minutes", 400);
    }

    const updated = await extendSession(Math.round(minutes), Date.now(), sectionId);
    if (!updated) return errorJson("no_live_session", 404);
    return json({ ok: true, closes_at: updated.closes_at });
  });
}
