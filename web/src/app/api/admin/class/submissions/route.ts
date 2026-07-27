import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/session";
import { canActOnSection } from "@/lib/core/sections";
import {
  getSession,
  listSubmissionsWithAccounts,
  listSectionAccounts,
} from "@/lib/class/sessions";
import { effectiveSubmittedAt } from "@/lib/class/live";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/class/submissions?session=<id> — the live monitor: fields
// (admin-only view, incl. correct_choice for the tally), per-student responses,
// and NON-SUBMITTERS (the session's section roster minus submitters — students
// are real roster rows now, unlike the old anonymous-code app). Ownership is
// enforced against the session's section.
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

    const now = Date.now();
    const [subs, roster] = await Promise.all([
      listSubmissionsWithAccounts(sessionId),
      listSectionAccounts(session.section_id),
    ]);
    const submitterIds = new Set(subs.map((s) => s.account_id));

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
      // (listSectionAccounts already excludes preview students).
      submissions: subs.map((s) => ({
        account_id: s.account_id,
        student_name: s.student_name,
        email: s.email,
        is_preview: s.is_preview,
        responses: s.responses,
        submitted: effectiveSubmittedAt(s, session, now) != null,
        updated_at: s.updated_at,
      })),
      submitted_count: subs.filter((s) => !s.is_preview).length,
      non_submitters: roster
        .filter((r) => !submitterIds.has(r.id))
        .map((r) => ({ account_id: r.id, name: r.name, email: r.email })),
      roster_count: roster.length,
    });
  });
}
