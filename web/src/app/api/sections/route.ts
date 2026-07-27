import { NextRequest } from "next/server";
import { json, guard } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/session";
import { loadSectionsForApi, loadInstructors } from "@/lib/core/sections";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/sections — the section list for admin pickers (the PreviewBar is the
// only consumer). Includes REAL sections PLUS the SHARED bucket (instructor_id
// IS NULL, e.g. debug) AND instructor NAMES, so it is admin-only: requireAdmin
// is the FIRST line — staff names must never be reachable anonymously.
//
// Response: { ok: true, instructors: [{ id, name }], sections: RealSection[] }
export async function GET(req: NextRequest) {
  return guard(async () => {
    requireAdmin(req);
    const [instructors, sections] = await Promise.all([
      loadInstructors(),
      loadSectionsForApi(),
    ]);
    return json({ ok: true, instructors, sections });
  });
}
