import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readAdmin } from "@/lib/auth";
import { scopedSections } from "@/lib/adminScope";
import { sectionDisplayLabel } from "@/lib/sections";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/sections — the sections this admin may open/monitor (scoped to
// their instructor, or all for the super-admin). Drives the admin section
// picker. The section list itself is owned by the quiz app (fetched over HTTP);
// this route only applies the caller's scope.
export async function GET(req: NextRequest) {
  return guard(async () => {
    const admin = readAdmin(req);
    if (!admin) return errorJson("unauthorized", 401);
    const sections = await scopedSections(admin.scope);
    return json({
      scope: admin.scope,
      sections: sections.map((s) => ({
        id: s.id,
        label: sectionDisplayLabel(s),
        instructor_id: s.instructor_id,
        instructor_name: s.instructor_name,
      })),
    });
  });
}
