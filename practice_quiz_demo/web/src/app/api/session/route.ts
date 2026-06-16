import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { setSessionCookie } from "@/lib/auth";
import {
  getWeekByNumber,
  validateCode,
  ensureAttempt,
  isBeforeOpen,
} from "@/lib/attempt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/session  { week, code }
// Validates the code for the week, creates/resumes the attempt (persisting the
// stratified selection on first creation), and sets the signed pq_session cookie.
export async function POST(req: NextRequest) {
  return guard(async () => {
    const body = (await req.json().catch(() => null)) as
      | { week?: unknown; code?: unknown }
      | null;
    if (!body) return errorJson("bad_request", 400);

    const weekNumber = Number(body.week);
    const code = typeof body.code === "string" ? body.code : "";
    if (!Number.isInteger(weekNumber)) return errorJson("invalid_week", 400);

    const week = await getWeekByNumber(weekNumber);
    if (!week) return errorJson("invalid_week", 404);

    if (isBeforeOpen(week)) return errorJson("not_open", 403);

    const v = await validateCode(week.id, code);
    if (!v.ok || !v.access_code_id) {
      return errorJson(v.reason ?? "invalid_code", 401);
    }

    const attempt = await ensureAttempt(v.access_code_id, week);

    const res = json({
      ok: true,
      is_submitted: attempt.is_submitted,
      week_number: week.week_number,
    });
    const expires = week.due_at
      ? new Date(week.due_at)
      : new Date(Date.now() + 1000 * 60 * 60 * 24 * 30);
    setSessionCookie(
      res,
      { access_code_id: v.access_code_id, week_id: week.id },
      expires
    );
    return res;
  });
}
