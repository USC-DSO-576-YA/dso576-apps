import { NextRequest } from "next/server";
import { errorJson } from "@/lib/http";
import { readAdmin } from "@/lib/auth";
import { canActOnSection } from "@/lib/adminScope";
import { getSession, listSubmissions } from "@/lib/sessions";
import { buildSessionCsv } from "@/lib/csv";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function safeName(s: string): string {
  return s.replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase() || "session";
}

// GET /api/admin/export?session=<id> — CSV download for participation grading.
export async function GET(req: NextRequest) {
  try {
    const admin = readAdmin(req);
    if (!admin) return errorJson("unauthorized", 401);
    const sessionId = new URL(req.url).searchParams.get("session") ?? "";
    if (!sessionId) return errorJson("bad_request", 400);

    const session = await getSession(sessionId);
    if (!session) return errorJson("invalid_session", 404);
    // Ownership: reject (403) unless the session's section is in the caller's
    // scope (or the caller is the super-admin). Without this, an instructor
    // could export another instructor's submissions by guessing a session id.
    if (!(await canActOnSection(admin.scope, session.section_id))) return errorJson("forbidden_section", 403);

    const subs = await listSubmissions(sessionId);
    const csv = buildSessionCsv(session, subs, Date.now());
    // Prefer the instructor's run label (it's chosen to be unique + readable);
    // fall back to date + question slug/title.
    const datePart = session.opened_at.slice(0, 10);
    const filename = session.label
      ? `${safeName(session.label)}.csv`
      : `${datePart}-${safeName(session.question_slug ?? session.question_title)}.csv`;

    return new Response(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (e) {
    console.error("[api] export error:", e);
    return errorJson("server_error", 500);
  }
}
