import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readSession } from "@/lib/auth";
import { loadSession, getAttemptState } from "@/lib/attempt";
import { assertNoNeverClient } from "@/lib/strip";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/attempt — the student's persisted items (questions + draft answers +
// per-item reveal for committed items) for their CURRENT active quiz.
export async function GET(req: NextRequest) {
  return guard(async () => {
    const session = readSession(req);
    if (!session) return errorJson("unauthorized", 401);

    const ctx = await loadSession(session.access_code_id);
    if (!ctx) return errorJson("no_active_quiz", 409);

    const state = await getAttemptState(ctx.attempt, ctx.module, ctx.login);
    assertNoNeverClient(state); // belt-and-suspenders: rubric never leaks
    return json(state);
  });
}
