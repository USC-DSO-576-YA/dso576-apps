import { NextRequest } from "next/server";
import { errorJson, guard } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/session";
import { canActOnSection } from "@/lib/core/sections";
import { toCsv } from "@/lib/core/accounts";
import { atRiskSignals, isAtRisk } from "@/components/admin/accounts/helpers";
import { assembleRoster, type RosterApiRow } from "../assemble";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/accounts/export[?section=X] — the AT-RISK CSV (plan §2.4).
// One-click weekly-triage artifact: the accounts showing ANY concerning signal
// (Never signed in / Low participation / Struggling), most-signals-first, with
// the reasons + latest check-in + both participation numbers + the note-set
// flag (so weekly outreach doesn't double-nudge). HANDLE-keyed — NO names or
// emails; join against the instructor's own delivery record (kept outside this
// repo) for Outlook outreach.
// Response CONTENT from quizzes / in-class never appears — signals only.
// requireAdmin FIRST; an explicit ?section is scope-checked.

const COLUMNS: { header: string; get: (r: RosterApiRow) => unknown }[] = [
  { header: "handle", get: (r) => r.handle },
  { header: "section", get: (r) => r.section_label ?? r.section_id },
  { header: "reasons", get: (r) => atRiskSignals(r).join("; ") },
  { header: "never_signed_in", get: (r) => (r.first_login_on === null ? "yes" : "") },
  { header: "checkin_status", get: (r) => r.checkin?.status ?? "" },
  { header: "checkin_date", get: (r) => r.checkin?.created_on ?? "" },
  { header: "inclass_submitted", get: (r) => r.in_class.submitted },
  { header: "inclass_sessions_held", get: (r) => r.in_class.held },
  {
    header: "inclass_rate",
    get: (r) => (r.in_class.rate === null ? "" : r.in_class.rate.toFixed(3)),
  },
  { header: "current_quiz", get: (r) => r.quiz.quiz_number ?? "" },
  { header: "quiz_committed", get: (r) => r.quiz.committed },
  { header: "note_set", get: (r) => ((r.instructor_note ?? "").trim() ? "yes" : "") },
];

export async function GET(req: NextRequest) {
  return guard(async () => {
    const admin = requireAdmin(req);
    const sectionId = req.nextUrl.searchParams.get("section");
    if (sectionId && !(await canActOnSection(admin.scope, sectionId))) {
      return errorJson("forbidden", 403);
    }

    const { rows } = await assembleRoster(admin.scope);
    const visible = sectionId ? rows.filter((r) => r.section_id === sectionId) : rows;
    // At-risk union filter, most-signals-first (the triage order).
    const atRisk = visible
      .filter(isAtRisk)
      .sort((a, b) => atRiskSignals(b).length - atRiskSignals(a).length);

    const csv = toCsv(COLUMNS, atRisk);
    const stamp = new Date().toISOString().slice(0, 10);
    const filename = sectionId ? `at-risk-${sectionId}-${stamp}.csv` : `at-risk-${stamp}.csv`;
    return new Response(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  });
}
