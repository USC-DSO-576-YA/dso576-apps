import { NextRequest } from "next/server";
import { json, guard } from "@/lib/http";
import { requireAccount } from "@/lib/auth/session";
import { getSectionLabel } from "@/lib/core/sections";
import { getCalendarForSection } from "@/lib/hw/calendar";
import { syllabusUrlForSection } from "@/content/site";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/calendar — the signed-in student's OWN section's calendar, ordered
// by sort_order. rows = [] is the §5d empty state ("No calendar for this
// section." — e.g. the debug section).
export async function GET(req: NextRequest) {
  return guard(async () => {
    const identity = await requireAccount(req);
    const [rows, section_label] = identity.section_id
      ? await Promise.all([
          getCalendarForSection(identity.section_id),
          getSectionLabel(identity.section_id),
        ])
      : [[], null];
    return json({
      ok: true,
      section_id: identity.section_id,
      section_label,
      syllabus_url: syllabusUrlForSection(identity.section_id),
      rows,
    });
  });
}
