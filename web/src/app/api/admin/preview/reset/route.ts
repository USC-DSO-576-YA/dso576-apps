import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/session";
import { resetPreviewAttempt } from "@/lib/core/preview";
import { getModuleByQuizNumber } from "@/lib/quiz/attempt";
import { QUIZ_COUNT } from "@/lib/quiz/quizzes";
import { resolvePreviewOwner } from "../owner";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/admin/preview/reset { quiz_number, as? } — delete the caller's
// preview student's attempt for that quiz (the FK cascade cleans its
// attempt_items) so a revised quiz can be previewed fresh. Same owner scoping
// as /api/admin/preview: ps/ya reset only their own preview row; 'all' picks
// via `as`. requireAdmin FIRST.
export async function POST(req: NextRequest) {
  return guard(async () => {
    const admin = requireAdmin(req);
    const body = (await req.json().catch(() => null)) as {
      quiz_number?: unknown;
      as?: unknown;
    } | null;
    if (!body) return errorJson("bad_body", 400);
    const owner = resolvePreviewOwner(admin, body.as);

    const n = Number(body.quiz_number);
    if (!Number.isInteger(n) || n < 1 || n > QUIZ_COUNT) {
      return errorJson("bad_quiz_number", 400);
    }
    const mod = await getModuleByQuizNumber(n, owner);
    if (!mod) return errorJson("unknown_quiz", 400);

    await resetPreviewAttempt(owner, mod.id);
    return json({ ok: true, owner, quiz_number: n });
  });
}
