import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readAdmin } from "@/lib/auth";
import { getServiceClient } from "@/lib/supabase";
import { loadRealSections, isInScope, sectionsInScope } from "@/lib/sections";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/admin/enrollment { target, open } — admin only, SCOPED, reversible
// (plan §3.1b/E3). Flips sections.enrollment_open, the single switch between the
// self-signup (Phase 1) and roster-authoritative (Phase 2) enrollment phases.
//   target = a single section_id  -> allowed iff in scope, else 403
//   target = the wildcard 'in_scope' -> every section in the caller's scope
//            (a scoped instructor: her sections ∪ shared NULL bucket; the
//             super-admin: EVERY section across both instructors), flipped
//             element-wise. NOT 'all' (that is the super-admin scope value).
export async function POST(req: NextRequest) {
  return guard(async () => {
    const admin = readAdmin(req);
    if (!admin) return errorJson("unauthorized", 401);

    const body = (await req.json().catch(() => null)) as
      | { target?: unknown; open?: unknown }
      | null;
    const target = typeof body?.target === "string" ? body.target : "";
    if (!target || typeof body?.open !== "boolean") return errorJson("bad_request", 400);
    const open = body.open;

    const sections = await loadRealSections();
    let targets;
    if (target === "in_scope") {
      targets = sectionsInScope(admin.scope, sections);
    } else {
      const s = sections.find((x) => x.id === target);
      if (!s) return errorJson("bad_section", 400);
      if (!isInScope(admin.scope, s)) return errorJson("forbidden", 403);
      targets = [s];
    }

    const ids = targets.map((t) => t.id);
    if (ids.length > 0) {
      const db = getServiceClient();
      const { error } = await db
        .from("sections")
        .update({ enrollment_open: open, updated_at: new Date().toISOString() })
        .in("id", ids);
      if (error) throw error;
    }
    return json({ ok: true, open, updated: ids });
  });
}
