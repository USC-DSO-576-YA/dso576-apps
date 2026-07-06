import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/session";
import { provisionSectionWeek } from "@/lib/hw/homework";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/admin/hw/provision { section_id, quiz_number } — the §6a
// "Provision week NN" button (the normal path; provision_week.py is the power
// path writing the SAME cw_repos rows). requireAdmin first; scope enforced
// inside provisionSectionWeek; per-student report incl. skipped comes back.
export async function POST(req: NextRequest) {
  return guard(async () => {
    const admin = requireAdmin(req);
    const body = (await req.json().catch(() => null)) as {
      section_id?: unknown;
      quiz_number?: unknown;
    } | null;
    const sectionId = typeof body?.section_id === "string" ? body.section_id : "";
    const quizNumber = Number(body?.quiz_number);
    if (!sectionId || !Number.isInteger(quizNumber)) return errorJson("bad_request", 400);

    const result = await provisionSectionWeek(admin.scope, sectionId, quizNumber);
    return json({ ok: true, ...result });
  });
}
