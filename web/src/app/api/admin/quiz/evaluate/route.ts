import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/session";
import { canActOnSection } from "@/lib/core/sections";
import { getProvisionableStudent } from "@/lib/core/github";
import { forceReevaluate } from "@/lib/quiz/attempt";
import { assertNoNeverClient } from "@/lib/quiz/strip";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// The re-grade runs synchronously with a 30s upstream timeout (llm-config.ts);
// give the function headroom so the platform default can't kill it mid-grade.
export const maxDuration = 60;

// POST /api/admin/quiz/evaluate { account_id, question_id } — FORCE re-run of
// one short answer's AI feedback (the dossier "Re-evaluate" button). Deletes
// the eval_cache row for (question, answer) so the re-run really hits the
// model, clears the item's stored eval, and re-grades synchronously.
// requireAdmin is the FIRST line; the student's section must be in scope (a
// NULL section is shared — same rule as the dossier route). Returns only the
// fresh eval state + feedback; failure internals (message/attempts) stay
// server-side.
export async function POST(req: NextRequest) {
  return guard(async () => {
    const admin = requireAdmin(req);
    const body = (await req.json().catch(() => null)) as {
      account_id?: unknown;
      question_id?: unknown;
    } | null;
    const accountId = typeof body?.account_id === "string" ? body.account_id : "";
    const questionId = typeof body?.question_id === "string" ? body.question_id : "";
    if (!accountId || !questionId) return errorJson("bad_request", 400);

    const student = await getProvisionableStudent(accountId);
    if (!student) return errorJson("not_found", 404);
    if (student.section_id && !(await canActOnSection(admin.scope, student.section_id))) {
      return errorJson("forbidden", 403);
    }

    const r = await forceReevaluate(student.id, questionId);
    if (!r.ok) return errorJson(r.error, r.error === "not_found" ? 404 : 400);

    const payload = {
      ok: true,
      eval_status: r.eval_status,
      feedback_markdown: r.feedback_markdown,
    };
    assertNoNeverClient(payload);
    return json(payload);
  });
}
