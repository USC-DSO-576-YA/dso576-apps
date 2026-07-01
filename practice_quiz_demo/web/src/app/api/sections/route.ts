import { json, guard } from "@/lib/http";
import { loadSectionsForApi, loadInstructors } from "@/lib/sections";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/sections — the shared "core" section read (plan §1/§3.4). Served by the
// quiz app (owner of instructors/sections) with the service role; the in-class app
// and the setup site consume this over HTTP instead of copying the loader.
//
// Includes REAL sections PLUS the SHARED bucket (instructor_id IS NULL, e.g. debug)
// via loadSectionsForApi — so the in-class app's canActOnSection can resolve the
// shared section for any instructor. The setup picker filters by instructor_id, so
// the null-instructor section is naturally excluded from student self-enrollment.
//
// Response: { instructors: [{ id, name }], sections: RealSection[] }
//   RealSection = { id, label, instructor_id, instructor_name, github_org,
//                   meeting_days, meeting_time, enrollment_open }
export async function GET() {
  return guard(async () => {
    const [instructors, sections] = await Promise.all([
      loadInstructors(),
      loadSectionsForApi(),
    ]);
    return json({ instructors, sections });
  });
}
