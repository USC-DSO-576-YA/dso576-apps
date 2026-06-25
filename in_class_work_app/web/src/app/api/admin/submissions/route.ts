import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readAdmin } from "@/lib/auth";
import { getSession, listSubmissions } from "@/lib/sessions";
import { effectiveSubmittedAt } from "@/lib/live";
import { rosterNames } from "@/lib/roster";
import { nameKey } from "@/lib/nameKey";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/submissions?session=<id> — live monitor.
// Returns each submission (text rendered plain by the client, never markdown)
// plus, when a roster exists, who hasn't submitted yet.
export async function GET(req: NextRequest) {
  return guard(async () => {
    if (!readAdmin(req)) return errorJson("unauthorized", 401);
    const sessionId = new URL(req.url).searchParams.get("session") ?? "";
    if (!sessionId) return errorJson("bad_request", 400);

    const session = await getSession(sessionId);
    if (!session) return errorJson("invalid_session", 404);

    const now = Date.now();
    const subs = await listSubmissions(sessionId);
    const submittedKeys = new Set(subs.map((s) => s.name_key));

    const roster = rosterNames();
    const missing = roster.filter((n) => !submittedKeys.has(nameKey(n)));

    return json({
      title: session.question_title,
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
      roster_size: roster.length,
      missing,
    });
  });
}
