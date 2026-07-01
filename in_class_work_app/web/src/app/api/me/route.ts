import { NextRequest } from "next/server";
import { json, guard } from "@/lib/http";
import { readSession } from "@/lib/auth";
import { getSectionInfo } from "@/lib/quizClient";
import { sectionDisplayLabel } from "@/lib/sections";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/me — the student's login state + section, so StudentLive can render
// the code gate vs. the answering UI and show which section they're in.
export async function GET(req: NextRequest) {
  return guard(async () => {
    const s = readSession(req);
    if (!s) return json({ authed: false });
    if (!s.section_id) return json({ authed: true, section_id: null, section_label: null });
    const info = await getSectionInfo(s.section_id);
    return json({
      authed: true,
      section_id: s.section_id,
      // R5: never surface the raw opaque section_id to a student; use a neutral
      // label when the section lookup misses.
      section_label: info ? sectionDisplayLabel(info) : "Your section",
    });
  });
}
