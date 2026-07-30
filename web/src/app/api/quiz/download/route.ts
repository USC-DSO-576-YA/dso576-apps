import { NextRequest, NextResponse } from "next/server";
import { errorJson, guard } from "@/lib/http";
import { requireAccount } from "@/lib/auth/session";
import { loadQuizContext, getAttemptState } from "@/lib/quiz/attempt";
import { buildDownloadMarkdown, slugifyHandle } from "@/lib/quiz/download";
import { assertNoNeverClient, assertNoPreCommitLeaks } from "@/lib/quiz/strip";
import { todayPacificDate } from "@/lib/core/pacific";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/quiz/download — Markdown of every COMMITTED item: prompt, the
// student's answer, the correct/model answer + explanation, and the AI
// evaluation. Built from the same client-safe state (reveal), so the rubric
// can never leak.
export async function GET(req: NextRequest) {
  return guard(async () => {
    const identity = await requireAccount(req);

    const ctx = await loadQuizContext(identity);
    if (!ctx) return errorJson("no_active_quiz", 409);

    const state = await getAttemptState(ctx.attempt, ctx.module, identity);
    assertNoNeverClient(state);
    assertNoPreCommitLeaks(state.items); // uncommitted items carry no key material

    const md = buildDownloadMarkdown({
      handle: identity.handle,
      moduleSlug: ctx.module.slug,
      moduleLabel: ctx.module.label,
      quizNumber: ctx.module.quiz_number,
      dateISO: todayPacificDate(),
      items: state.items,
      sampleSize: state.module.sample_size,
    });

    const suffix = ctx.attempt.id.slice(0, 4);
    const filename = `${ctx.module.slug}-${slugifyHandle(identity.handle)}-${suffix}.md`;

    return new NextResponse(md, {
      status: 200,
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  });
}
