import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/session";
import { canActOnSection } from "@/lib/core/sections";
import { getAccountForAdmin, setInstructorNote } from "@/lib/core/accounts";
import { listCheckins, accountForCheckin, redactCheckin } from "@/lib/me/checkins";
import { listPastAttempts, clearOpenAnswers } from "@/lib/quiz/attempt";
import { assertNoNeverClient } from "@/lib/quiz/strip";
import { committedByAccountModule, currentModuleBySection } from "@/lib/quiz/participation";
import {
  listAccountHistory,
  accountForSubmission,
  redactSubmission,
} from "@/lib/class/sessions";
import { countHeldForAccount, inClassRate, loadClassParticipation } from "@/lib/class/participation";
import { pickLatestAttempt } from "./dossier";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/account/:id — the office-hours DOSSIER (plan §4.5).
//
// THIS ROUTE is where the dossier is assembled, on purpose: it needs lib/me
// (check-ins) AND lib/quiz (past attempts) AND lib/class (in-class responses,
// which include the end-of-session reflections). Feature areas must never
// import each other (the layer guard), so the cross-area composition lives here.
//
// The app is pseudonymous — the dossier is keyed and titled by the account's
// public HANDLE (no name/email/github). requireAdmin is the FIRST line; the
// account's section is scope-checked (a sectionless account is shared — visible
// to any instructor). Quiz reveal columns never include the rubric —
// assertNoNeverClient re-checks the whole payload before it leaves.

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  return guard(async () => {
    const admin = requireAdmin(req);
    const { id } = await ctx.params;

    const account = await getAccountForAdmin(id);
    // An out-of-scope account (exists, but not in this instructor's sections)
    // returns the SAME 404 not_found as a nonexistent one — a 403 would confirm
    // the id exists (an enumeration oracle across instructors). Plan §4.5.
    if (!account) return errorJson("not_found", 404);
    if (account.section_id && !(await canActOnSection(admin.scope, account.section_id))) {
      return errorJson("not_found", 404);
    }

    const now = Date.now();
    const [checkins, attempts, classHistory, classPart, committed, moduleBySection] =
      await Promise.all([
        listCheckins(account.id, 100),
        listPastAttempts(account.id),
        listAccountHistory(account.id, now),
        loadClassParticipation([account.id]),
        committedByAccountModule([account.id]),
        currentModuleBySection(),
      ]);

    // The SAME whole-term participation numbers as the Accounts tab (route-layer
    // composition — the quiz/class areas never import each other). In-class held
    // is late-enrollee-fair (non-warmup sessions on/after created_on).
    const held = countHeldForAccount(classPart.sessions, account.section_id, account.created_on);
    const submitted = account.section_id
      ? classPart.submitted_by_account.get(account.id)?.get(account.section_id) ?? 0
      : 0;
    const currentQuiz = account.section_id
      ? moduleBySection.get(account.section_id) ?? null
      : null;
    const currentQuizCommitted = currentQuiz
      ? committed.get(account.id)?.get(currentQuiz.module_id) ?? 0
      : 0;

    const latest = pickLatestAttempt(attempts);
    const payload = {
      ok: true,
      account: {
        id: account.id,
        handle: account.handle,
        section_id: account.section_id,
        created_on: account.created_on,
        first_login_on: account.first_login_on,
        instructor_note: account.instructor_note,
      },
      checkins,
      quiz: {
        attempts: attempts.map((a) => ({
          quiz_number: a.module.quiz_number,
          label: a.module.label,
          // Per-attempt R (min(S × E, pool) against the attempt's OWN pool) —
          // flows straight from listPastAttempts (lib/quiz/samples.ts).
          required_total: a.module.required_total,
          homework_committed: a.homework_committed,
          pool_committed: a.pool_committed,
          pool_size: a.pool_size,
          last_committed_on: a.last_committed_on,
        })),
        latest,
      },
      class_history: classHistory,
      participation: {
        quiz_attempts: attempts.length,
        quiz_items_committed: attempts.reduce((n, a) => n + a.pool_committed, 0),
        class_submissions: classHistory.length,
        in_class: { submitted, held, rate: inClassRate(submitted, held) },
        current_quiz: currentQuiz
          ? {
              quiz_number: currentQuiz.quiz_number,
              committed: currentQuizCommitted,
              required: currentQuiz.required_total,
            }
          : null,
        note: "In-class and current-quiz numbers match the Accounts tab columns.",
      },
    };

    assertNoNeverClient(payload); // rubric must never reach even an admin page
    return json(payload);
  });
}

// POST /api/admin/account/:id — dossier mutations (plan §2.4 / §4.5), keyed by
// `action`. requireAdmin FIRST; the account's section is scope-checked before
// any write. All redactions are content-clears that KEEP the row + its
// participation flags (never row-delete).
//   { action: "note", note }              — save/clear the instructor note
//   { action: "redact_checkin", checkin_id }      — blank a check-in message
//   { action: "redact_submission", submission_id } — blank a submission's responses
//   { action: "clear_answer", question_id }        — clear open-part answers + AI feedback
export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  return guard(async () => {
    const admin = requireAdmin(req);
    const { id } = await ctx.params;
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const action = typeof body?.action === "string" ? body.action : "";

    const account = await getAccountForAdmin(id);
    // Out-of-scope == nonexistent (same 404) so a mutation attempt cannot
    // confirm another instructor's account id exists. Plan §4.5.
    if (!account) return errorJson("not_found", 404);
    if (account.section_id && !(await canActOnSection(admin.scope, account.section_id))) {
      return errorJson("not_found", 404);
    }

    switch (action) {
      case "note": {
        const note = await setInstructorNote(admin.scope, id, body?.note ?? null);
        return json({ ok: true, instructor_note: note });
      }
      case "redact_checkin": {
        const checkinId = body?.checkin_id;
        if (checkinId === undefined || checkinId === null) return errorJson("bad_request", 400);
        // The check-in must belong to THIS (in-scope) account.
        if ((await accountForCheckin(checkinId as string | number)) !== id) {
          return errorJson("not_found", 404);
        }
        await redactCheckin(checkinId as string | number);
        return json({ ok: true });
      }
      case "redact_submission": {
        const subId = typeof body?.submission_id === "string" ? body.submission_id : "";
        if (!subId) return errorJson("bad_request", 400);
        if ((await accountForSubmission(subId)) !== id) return errorJson("not_found", 404);
        await redactSubmission(subId);
        return json({ ok: true });
      }
      case "clear_answer": {
        const questionId = typeof body?.question_id === "string" ? body.question_id : "";
        if (!questionId) return errorJson("bad_request", 400);
        const r = await clearOpenAnswers(id, questionId);
        if (!r.ok) return errorJson(r.error, r.error === "not_found" ? 404 : 400);
        return json({ ok: true });
      }
      default:
        return errorJson("bad_action", 400);
    }
  });
}
