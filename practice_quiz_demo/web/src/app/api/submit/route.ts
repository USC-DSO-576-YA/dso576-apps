import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readSession } from "@/lib/auth";
import { resolveSession, submitAttempt, isAfterDue, isBeforeOpen } from "@/lib/attempt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/submit — hard lock. Allowed only when all graded slots are answered.
export async function POST(req: NextRequest) {
  return guard(async () => {
    const session = readSession(req);
    if (!session) return errorJson("unauthorized", 401);

    const ctx = await resolveSession(session);
    if (!ctx) return errorJson("unauthorized", 401);

    if (isBeforeOpen(ctx.module)) return errorJson("not_open", 403);
    if (isAfterDue(ctx.module)) return errorJson("read_only", 403);

    const result = await submitAttempt(ctx.attempt, ctx.module);
    if (!result.ok) return errorJson(result.error ?? "bad_request", 400);

    return json({ ok: true, is_submitted: true });
  });
}
