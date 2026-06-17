import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readSession } from "@/lib/auth";
import { resolveSession, getAttemptState, isAfterDue } from "@/lib/attempt";
import { assertNoInstructorFields } from "@/lib/strip";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/attempt — the student's persisted questions (no keys), saved answers,
// progress, submit + timing flags.
export async function GET(req: NextRequest) {
  return guard(async () => {
    const session = readSession(req);
    if (!session) return errorJson("unauthorized", 401);

    const ctx = await resolveSession(session);
    if (!ctx) return errorJson("unauthorized", 401);

    const state = await getAttemptState(ctx.attempt, ctx.module);
    const payload = { ...state, read_only: isAfterDue(ctx.module) };

    assertNoInstructorFields(payload); // belt-and-suspenders leak guard
    return json(payload);
  });
}
