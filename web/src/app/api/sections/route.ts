import { json, guard } from "@/lib/http";
import { loadSectionsForApi, loadInstructors } from "@/lib/core/sections";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/sections — the section list for the signup form (and admin pickers).
// Includes REAL sections PLUS the SHARED bucket (instructor_id IS NULL, e.g.
// debug); the signup form filters to instructor-owned sections, so the
// null-instructor bucket is naturally excluded from student self-enrollment.
//
// Response: { ok: true, instructors: [{ id, name }], sections: RealSection[] }
export async function GET() {
  return guard(async () => {
    const [instructors, sections] = await Promise.all([
      loadInstructors(),
      loadSectionsForApi(),
    ]);
    return json({ ok: true, instructors, sections });
  });
}
