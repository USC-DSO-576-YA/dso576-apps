import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/session";
import { canActOnSection } from "@/lib/core/sections";
import { setSectionQuiz } from "@/lib/quiz/advance";
import { QUIZ_COUNT } from "@/lib/quiz/quizzes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/admin/quiz/set { section_id, quiz_number } — manual override /
// "Set to scheduled". Flows through setSectionQuiz (THE choke point), which
// writes a quiz_change_log row on a real change (trigger "manual", actor =
// the caller's scope). The homework week follows automatically — /hw keys off
// the same current_module_id. requireAdmin first; section must be in scope.
export async function POST(req: NextRequest) {
  return guard(async () => {
    const admin = requireAdmin(req);
    const body = (await req.json().catch(() => null)) as {
      section_id?: unknown;
      quiz_number?: unknown;
    } | null;

    const sectionId = typeof body?.section_id === "string" ? body.section_id : "";
    const quizNumber = Number(body?.quiz_number);
    if (!sectionId || !Number.isInteger(quizNumber) || quizNumber < 1 || quizNumber > QUIZ_COUNT) {
      return errorJson("bad_request", 400);
    }
    if (!(await canActOnSection(admin.scope, sectionId))) return errorJson("forbidden", 403);

    const r = await setSectionQuiz(sectionId, quizNumber, {
      trigger: "manual",
      actor: admin.scope,
    });
    if (!r.ok) return errorJson(r.error ?? "set_failed", 400);
    return json({ ok: true, section_id: sectionId, from: r.from ?? null, to: r.to });
  });
}
