import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/session";
import { copyHomeworkWeek } from "@/lib/hw/homework";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/admin/hw/copy { from_section, to_sections, quiz_number } — the
// "Copy to my other sections" button (plan §6). requireAdmin first; scope is
// enforced on the source AND every target inside copyHomeworkWeek.
export async function POST(req: NextRequest) {
  return guard(async () => {
    const admin = requireAdmin(req);
    const body = (await req.json().catch(() => null)) as {
      from_section?: unknown;
      to_sections?: unknown;
      quiz_number?: unknown;
    } | null;
    const fromSection = typeof body?.from_section === "string" ? body.from_section : "";
    const toSections = Array.isArray(body?.to_sections)
      ? body.to_sections.filter((s): s is string => typeof s === "string")
      : [];
    const quizNumber = Number(body?.quiz_number);
    if (!fromSection || toSections.length === 0 || !Number.isInteger(quizNumber)) {
      return errorJson("bad_request", 400);
    }

    await copyHomeworkWeek(admin.scope, fromSection, toSections, quizNumber);
    return json({ ok: true, copied_to: toSections });
  });
}
