import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/session";
import { canActOnSection } from "@/lib/core/sections";
import {
  getSession,
  listSubmissionsWithStudents,
  listSubmissionIndex,
  listSectionStudents,
  type SubmissionWithStudent,
} from "@/lib/class/sessions";
import { effectiveSubmittedAt } from "@/lib/class/live";
import type { SessionRow } from "@/lib/class/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/class/submissions?session=<id>[&since=<iso>] — the live
// monitor: fields (admin-only view, incl. correct_choice for the tally),
// per-student responses, and NON-SUBMITTERS (the session's section roster
// minus submitters — students are real roster rows now, unlike the old
// anonymous-code app). Ownership is enforced against the session's section.
//
// `since` (an ISO cursor = the max updated_at the client has seen) makes the
// poll INCREMENTAL (2026-07 load reduction — the old monitor re-pulled every
// student's full responses every 4s, ~300MB/wk of Supabase egress at 350
// students): `submissions` then carries only rows with updated_at >= since
// (boundary re-sent; the client merge is idempotent), while the counts,
// non-submitters, `cursor` and `total` stay authoritative via a lean ids-only
// index. `total` lets the client detect a reset (its merged map must match)
// and fall back to a full fetch. Without `since` the response is the full
// list, exactly as before, plus the same cursor/total fields.

/** The client-facing submission shape (shared by the full and incremental paths). */
function toClientSubmission(s: SubmissionWithStudent, session: SessionRow, now: number) {
  return {
    student_id: s.student_id,
    student_name: s.student_name,
    email: s.email,
    is_preview: s.is_preview,
    responses: s.responses,
    submitted: effectiveSubmittedAt(s, session, now) != null,
    updated_at: s.updated_at,
  };
}

export async function GET(req: NextRequest) {
  return guard(async () => {
    const admin = requireAdmin(req);
    const sessionId = req.nextUrl.searchParams.get("session") ?? "";
    if (!sessionId) return errorJson("bad_request", 400);

    const session = await getSession(sessionId);
    if (!session) return errorJson("invalid_session", 404);
    if (!(await canActOnSection(admin.scope, session.section_id))) {
      return errorJson("forbidden", 403);
    }

    const sinceRaw = req.nextUrl.searchParams.get("since");
    // An unparseable cursor falls back to the full fetch (never a 4xx — the
    // client's next merge simply starts over).
    const since = sinceRaw && !Number.isNaN(Date.parse(sinceRaw)) ? sinceRaw : null;

    const now = Date.now();
    const [subs, index, roster] = await Promise.all([
      // Incremental: only rows at/after the cursor carry their (heavy)
      // responses jsonb; the lean index below answers everything else.
      listSubmissionsWithStudents(sessionId, since ?? undefined),
      listSubmissionIndex(sessionId),
      listSectionStudents(session.section_id),
    ]);
    const submitterIds = new Set(index.map((s) => s.student_id));
    let cursor: string | null = null;
    for (const s of index) if (cursor === null || s.updated_at > cursor) cursor = s.updated_at;

    return json({
      ok: true,
      title: session.question_title,
      section_id: session.section_id,
      opened_at: session.opened_at,
      closes_at: session.closes_at,
      closed_at: session.closed_at,
      // Admin-only endpoint: MCQ choices + the correct answer power the live
      // tally here (never exposed on student routes).
      fields: session.fields.map((f) => ({
        id: f.id,
        label: f.label,
        type: f.type,
        choices:
          f.type === "mcq" ? (f.choices ?? []).map((c) => ({ id: c.id, text: c.text })) : null,
        correct_choice: f.type === "mcq" ? (f.correct_choice ?? null) : null,
      })),
      // Preview submissions are SHOWN (marked is_preview → "(preview)" pill in
      // the monitor) but excluded from every count: submitted_count, the MCQ
      // tally (client filters on the flag), and the roster/non-submitter math
      // (listSectionStudents already excludes preview students).
      incremental: since !== null,
      cursor,
      total: index.length,
      submissions: subs.map((s) => toClientSubmission(s, session, now)),
      submitted_count: index.filter((s) => !s.is_preview).length,
      non_submitters: roster
        .filter((r) => !submitterIds.has(r.id))
        .map((r) => ({ student_id: r.id, name: r.name, email: r.email })),
      roster_count: roster.length,
    });
  });
}
