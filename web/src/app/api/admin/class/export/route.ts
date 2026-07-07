import { NextRequest } from "next/server";
import { errorJson } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/session";
import { canActOnSection } from "@/lib/core/sections";
import { getSession, exportSessionCsv } from "@/lib/class/sessions";
import { HttpError } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function safeName(s: string): string {
  return s.replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase() || "session";
}

// GET /api/admin/class/export?session=<id> — per-session CSV download
// (participation grading). requireAdmin first; ownership is enforced against
// the session's section — without it an instructor could export another
// instructor's submissions by guessing a session id.
export async function GET(req: NextRequest) {
  try {
    const admin = requireAdmin(req);
    const sessionId = req.nextUrl.searchParams.get("session") ?? "";
    if (!sessionId) return errorJson("bad_request", 400);

    const session = await getSession(sessionId);
    if (!session) return errorJson("invalid_session", 404);
    if (!(await canActOnSection(admin.scope, session.section_id))) {
      return errorJson("forbidden", 403);
    }

    const csv = await exportSessionCsv(session, Date.now());
    // Prefer the instructor's run label (chosen to be unique + readable);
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
    if (e instanceof HttpError) return errorJson(e.code, e.status);
    console.error("[api] class export error:", e);
    return errorJson("server_error", 500);
  }
}
