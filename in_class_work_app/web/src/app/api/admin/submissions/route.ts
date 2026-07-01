import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readAdmin } from "@/lib/auth";
import { canActOnSection } from "@/lib/adminScope";
import { getSession, listSubmissions } from "@/lib/sessions";
import { effectiveSubmittedAt } from "@/lib/live";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/submissions?session=<id> — live monitor. Students are now
// identified by their access code (student_id / cohort), so there is no typed-
// name roster and no "who hasn't submitted yet" list (the section roster lives
// in the quiz app, not here). Ownership is enforced against the session's
// section.
export async function GET(req: NextRequest) {
  return guard(async () => {
    const admin = readAdmin(req);
    if (!admin) return errorJson("unauthorized", 401);
    const sessionId = new URL(req.url).searchParams.get("session") ?? "";
    if (!sessionId) return errorJson("bad_request", 400);

    const session = await getSession(sessionId);
    if (!session) return errorJson("invalid_session", 404);
    if (!(await canActOnSection(admin.scope, session.section_id))) return errorJson("forbidden_section", 403);

    const now = Date.now();
    const subs = await listSubmissions(sessionId);

    return json({
      title: session.question_title,
      section_id: session.section_id,
      opened_at: session.opened_at,
      closes_at: session.closes_at,
      closed_at: session.closed_at,
      // Admin-only endpoint, so MCQ choices + the correct answer are included
      // here to power the live result tally (never exposed on student routes).
      fields: session.fields.map((f) => ({
        id: f.id,
        label: f.label,
        type: f.type,
        choices: f.type === "mcq" ? (f.choices ?? []).map((c) => ({ id: c.id, text: c.text })) : null,
        correct_choice: f.type === "mcq" ? f.correct_choice ?? null : null,
      })),
      submissions: subs.map((s) => ({
        student_name: s.student_name,
        student_id: s.student_id,
        cohort: s.cohort,
        responses: s.responses,
        submitted: effectiveSubmittedAt(s, session, now) != null,
        updated_at: s.updated_at,
      })),
      submitted_count: subs.length,
    });
  });
}
