import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/session";
import { canActOnSection } from "@/lib/core/sections";
import { getProvisionableStudent, listReposForStudent } from "@/lib/core/github";
import { getProfile, listCheckins } from "@/lib/me/profile";
import { listPastAttempts } from "@/lib/quiz/attempt";
import { assertNoNeverClient } from "@/lib/quiz/strip";
import { committedByAccountModule, currentModuleBySection } from "@/lib/quiz/participation";
import { listAccountHistory } from "@/lib/class/sessions";
import { inClassRate, loadClassParticipation } from "@/lib/class/participation";
import { pickLatestAttempt } from "./dossier";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/account/:id — the office-hours DOSSIER (plan §4/§6).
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
    const [profile, checkins, attempts, classHistory, repos, classPart, committed, moduleBySection] =
      await Promise.all([
        getProfile(student.id),
        listCheckins(student.id, 100),
        listPastAttempts(student.id),
        listAccountHistory(student.id, now),
        listReposForStudent(student.id),
        loadClassParticipation([student.id]),
        committedByAccountModule([student.id]),
        currentModuleBySection(),
      ]);

    // The SAME whole-term participation numbers as the Roster tab (route-layer
    // composition — the quiz/class areas never import each other).
    const held = student.section_id
      ? classPart.held_by_section.get(student.section_id) ?? 0
      : 0;
    const submitted = student.section_id
      ? classPart.submitted_by_account.get(student.id)?.get(student.section_id) ?? 0
      : 0;
    const currentQuiz = student.section_id
      ? moduleBySection.get(student.section_id) ?? null
      : null;
    const currentQuizCommitted = currentQuiz
      ? committed.get(student.id)?.get(currentQuiz.module_id) ?? 0
      : 0;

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
      participation: {
        quiz_attempts: attempts.length,
        quiz_items_committed: attempts.reduce((n, a) => n + a.pool_committed, 0),
        class_submissions: classHistory.length,
        // Whole-term Roster-tab numbers: in-class rate = submissions ÷ sessions
        // held for the student's section; quiz = committed items on the
        // section's CURRENT quiz. null rate/current_quiz = no sessions held yet
        // / no section / no active quiz (the UI shows "—").
        in_class: { submitted, held, rate: inClassRate(submitted, held) },
        current_quiz: currentQuiz
          ? {
              quiz_number: currentQuiz.quiz_number,
              committed: currentQuizCommitted,
              required: currentQuiz.required_count,
            }
          : null,
        note: "In-class and current-quiz numbers match the Roster tab columns.",
      },
    };

    assertNoNeverClient(payload); // rubric must never reach even an admin page
    return json(payload);
  });
}
