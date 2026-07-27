import { NextRequest } from "next/server";
import { json, guard } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/session";
import { assembleRoster } from "./assemble";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/accounts — the Roster tab's one read (plan §4/§6): the
// scope-filtered roster with the two participation columns (in-class rate,
// current-quiz committed), latest check-in per student, code PRESENCE (never
// the raw code — reveal is an explicit POST), repo + GitHub state, plus the
// section list (labels, enrollment lock state, current quiz) for the pickers.
// requireAdmin FIRST; ps/ya see only their sections ∪ the shared bucket.

export async function GET(req: NextRequest) {
  return guard(async () => {
    const admin = requireAdmin(req);
    const { sections, rows } = await assembleRoster(admin.scope);
    return json({ ok: true, scope: admin.scope, sections, rows });
  });
}
