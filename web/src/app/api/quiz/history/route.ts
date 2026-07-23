import { NextRequest } from "next/server";
import { json, guard } from "@/lib/http";
import { requireStudent } from "@/lib/auth/session";
import { listPastAttempts } from "@/lib/quiz/attempt";
import { assertNoNeverClient, assertNoPreCommitLeaks } from "@/lib/quiz/strip";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/quiz/history — every past attempt (attempts are never deleted, one
// per module), each with its committed items rendered client-safe. Powers the
// /me history (plan §4). Content joins the LIVE questions rows, so later
// question revisions change how old history renders (accepted).
export async function GET(req: NextRequest) {
  return guard(async () => {
    const identity = await requireStudent(req);
    const attempts = await listPastAttempts(identity.student_id);
    const payload = { ok: true, attempts };
    assertNoNeverClient(payload); // rubric never leaks, history included
    for (const a of attempts) assertNoPreCommitLeaks(a.items); // (all committed — belt-and-suspenders)
    return json(payload);
  });
}
