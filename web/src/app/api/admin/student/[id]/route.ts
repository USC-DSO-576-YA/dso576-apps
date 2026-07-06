import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/session";
import { canActOnSection } from "@/lib/core/sections";
import { getProvisionableStudent, listReposForStudent } from "@/lib/core/github";
import { getProfile, listCheckins } from "@/lib/me/profile";
import { listPastAttempts } from "@/lib/quiz/attempt";
import { assertNoNeverClient } from "@/lib/quiz/strip";
import { listStudentHistory } from "@/lib/class/sessions";
import { pickLatestAttempt } from "./dossier";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/student/:id — the office-hours DOSSIER (plan §4/§6).
//
// THIS ROUTE is where the dossier is assembled, on purpose: it needs lib/me
// (profile + check-ins) AND lib/quiz (past attempts) AND lib/class (in-class
// responses, which naturally include the end-of-session reflections) AND
// core/github (repos). Feature areas must never import each other (the layer
// guard), so the cross-area composition lives here in the route layer and
// lib/me stays pure.
//
// requireAdmin is the FIRST line; the student's section is scope-checked
// (ps/ya see their own sections; a sectionless/off-roster student is treated
// like the shared bucket — visible to any instructor). The quiz items come
// from listPastAttempts, whose reveal columns never include the rubric —
// assertNoNeverClient re-checks the whole payload before it leaves.

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  return guard(async () => {
    const admin = requireAdmin(req);
    const { id } = await ctx.params;

    const student = await getProvisionableStudent(id);
    if (!student) return errorJson("not_found", 404);

    // Scope: the student's section must be actionable by this admin. A NULL
    // section (off-roster/debug-created) is shared — any instructor may view.
    if (student.section_id && !(await canActOnSection(admin.scope, student.section_id))) {
      return errorJson("forbidden", 403);
    }

    const now = Date.now();
    const [profile, checkins, attempts, classHistory, repos] = await Promise.all([
      getProfile(student.id),
      listCheckins(student.id, 100),
      listPastAttempts(student.id),
      listStudentHistory(student.id, now),
      listReposForStudent(student.id),
    ]);

    const latest = pickLatestAttempt(attempts);
    const payload = {
      ok: true,
      student: {
        id: student.id,
        name: student.name,
        email: student.email,
        section_id: student.section_id,
        github_username: student.github_username,
      },
      profile,
      checkins,
      quiz: {
        // Per-attempt summary for the whole term + the latest attempt in full
        // (committed answers + AI feedback; the rubric never leaves the server).
        attempts: attempts.map((a) => ({
          quiz_number: a.module.quiz_number,
          label: a.module.label,
          required_count: a.module.required_count,
          homework_committed: a.homework_committed,
          pool_committed: a.pool_committed,
          pool_size: a.pool_size,
          last_committed_at: a.last_committed_at,
        })),
        latest,
      },
      class_history: classHistory,
      repos: repos.map((r) => ({
        kind: r.kind,
        repo_full_name: r.repo_full_name,
        repo_url: r.repo_url,
        github_username: r.github_username,
        status: r.status,
        error: r.error,
      })),
      // Cheap numbers derivable from what's already loaded. The real
      // whole-term participation columns (in-class rate = submissions ÷
      // sessions held; current-quiz committed) land with phase 7's Roster tab.
      participation: {
        quiz_attempts: attempts.length,
        quiz_items_committed: attempts.reduce((n, a) => n + a.pool_committed, 0),
        class_submissions: classHistory.length,
        note: "Whole-term participation rates arrive with the phase-7 Roster columns.",
      },
    };

    assertNoNeverClient(payload); // rubric must never reach even an admin page
    return json(payload);
  });
}
