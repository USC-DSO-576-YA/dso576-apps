import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readSession } from "@/lib/auth";
import { resolveSession, addPracticeQuestion, isAfterDue, isBeforeOpen } from "@/lib/attempt";
import { assertNoInstructorFields } from "@/lib/strip";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/practice-more — requires a submitted attempt and an open module.
// Adds one practice question (no keys) and returns it.
export async function POST(req: NextRequest) {
  return guard(async () => {
    const session = readSession(req);
    if (!session) return errorJson("unauthorized", 401);

    const ctx = await resolveSession(session);
    if (!ctx) return errorJson("unauthorized", 401);

    if (!ctx.attempt.is_submitted) return errorJson("not_submitted", 403);
    if (isBeforeOpen(ctx.module)) return errorJson("not_open", 403);
    if (isAfterDue(ctx.module)) return errorJson("read_only", 403);

    const q = await addPracticeQuestion(ctx.attempt, ctx.module);
    if (!q) return json({ ok: true, question: null, exhausted: true });

    assertNoInstructorFields(q);
    return json({ ok: true, question: q, exhausted: false });
  });
}
