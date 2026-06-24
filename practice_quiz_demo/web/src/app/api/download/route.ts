import { NextRequest, NextResponse } from "next/server";
import { errorJson, guard } from "@/lib/http";
import { readSession } from "@/lib/auth";
import { loadSession, getAttemptState } from "@/lib/attempt";
import { buildDownloadMarkdown, slugifyName } from "@/lib/download";
import { assertNoNeverClient } from "@/lib/strip";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/download — Markdown of every COMMITTED item: prompt, the student's
// answer, the correct/model answer + explanation, and the AI evaluation. Built
// from the same client-safe state (reveal), so the rubric can never leak.
export async function GET(req: NextRequest) {
  return guard(async () => {
    const session = readSession(req);
    if (!session) return errorJson("unauthorized", 401);

    const ctx = await loadSession(session.access_code_id);
    if (!ctx) return errorJson("no_active_quiz", 409);

    const state = await getAttemptState(ctx.attempt, ctx.module, ctx.login);
    assertNoNeverClient(state);

    const md = buildDownloadMarkdown({
      studentName: ctx.login.name,
      moduleSlug: ctx.module.slug,
      moduleLabel: ctx.module.label,
      quizNumber: ctx.module.quiz_number,
      dateISO: new Date().toISOString().slice(0, 10),
      items: state.items,
    });

    const suffix = ctx.attempt.id.slice(0, 4);
    const filename = `${ctx.module.slug}-${slugifyName(ctx.login.name)}-${suffix}.md`;

    return new NextResponse(md, {
      status: 200,
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  });
}
