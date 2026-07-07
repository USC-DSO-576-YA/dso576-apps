import { NextRequest } from "next/server";
import { errorJson, HttpError } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/session";
import { canActOnSection } from "@/lib/core/sections";
import { codesByStudent, toCsv } from "@/lib/core/roster";
import { assembleRoster, type RosterApiRow } from "../assemble";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/roster/export[?section=X] — roster CSV download (plan §6).
// Same composed rows as the Roster tab (participation columns included) PLUS
// the raw access codes — this is the "email codes at lock time" artifact
// (export_students.py's sibling in the app). Response CONTENT from quizzes /
// in-class never appears — counts only. requireAdmin FIRST; an explicit
// ?section is scope-checked, otherwise the caller's whole scope exports.

const COLUMNS: { header: string; get: (r: RosterRowWithCode) => unknown }[] = [
  { header: "name", get: (r) => r.name },
  { header: "email", get: (r) => r.email },
  { header: "section", get: (r) => r.section_label ?? r.section_id },
  { header: "instructor", get: (r) => r.instructor_name },
  { header: "access_code", get: (r) => r.code },
  { header: "github_username", get: (r) => r.github_username },
  { header: "repo_status", get: (r) => r.repo_status },
  { header: "repo_url", get: (r) => r.repo_url },
  { header: "on_roster", get: (r) => r.on_roster },
  { header: "checkin_status", get: (r) => r.checkin?.status ?? "" },
  { header: "checkin_at", get: (r) => r.checkin?.created_at ?? "" },
  { header: "inclass_submitted", get: (r) => r.in_class.submitted },
  { header: "inclass_sessions_held", get: (r) => r.in_class.held },
  {
    header: "inclass_rate",
    get: (r) => (r.in_class.rate === null ? "" : r.in_class.rate.toFixed(3)),
  },
  { header: "current_quiz", get: (r) => r.quiz.quiz_number },
  { header: "quiz_committed", get: (r) => r.quiz.committed },
  { header: "quiz_required", get: (r) => r.quiz.required },
  { header: "created_at", get: (r) => r.created_at },
];

type RosterRowWithCode = RosterApiRow & { code: string | null };

export async function GET(req: NextRequest) {
  try {
    const admin = requireAdmin(req);
    const sectionId = req.nextUrl.searchParams.get("section");
    if (sectionId && !(await canActOnSection(admin.scope, sectionId))) {
      return errorJson("forbidden", 403);
    }

    const { rows } = await assembleRoster(admin.scope);
    const visible = sectionId ? rows.filter((r) => r.section_id === sectionId) : rows;
    const codes = await codesByStudent(visible.map((r) => r.id));
    const withCodes: RosterRowWithCode[] = visible.map((r) => ({
      ...r,
      code: codes.get(r.id) ?? null,
    }));

    const csv = toCsv(COLUMNS, withCodes);
    const stamp = new Date().toISOString().slice(0, 10);
    const filename = sectionId ? `roster-${sectionId}-${stamp}.csv` : `roster-${stamp}.csv`;
    return new Response(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (e) {
    if (e instanceof HttpError) return errorJson(e.code, e.status);
    console.error("[api] roster export error:", e);
    return errorJson("server_error", 500);
  }
}
