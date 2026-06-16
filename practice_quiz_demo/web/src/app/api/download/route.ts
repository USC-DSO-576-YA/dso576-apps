import { NextRequest, NextResponse } from "next/server";
import { errorJson, guard } from "@/lib/http";
import { readSession } from "@/lib/auth";
import { resolveSession, getAttemptState, getStudentForCode } from "@/lib/attempt";
import { buildDownloadMarkdown, slugifyName } from "@/lib/download";
import { assertNoInstructorFields } from "@/lib/strip";
import type { ClientResponse } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/download — Markdown of the student's questions + their own answers.
// NO correct answers anywhere (PRD §10).
export async function GET(req: NextRequest) {
  return guard(async () => {
    const session = readSession(req);
    if (!session) return errorJson("unauthorized", 401);

    const ctx = await resolveSession(session);
    if (!ctx) return errorJson("unauthorized", 401);

    const state = await getAttemptState(ctx.attempt, ctx.week);
    assertNoInstructorFields(state.questions);

    const student = await getStudentForCode(session.access_code_id);
    const name = student?.name ?? "Student";

    const respByQ = new Map<string, ClientResponse>(
      state.responses.map((r) => [r.question_id, r])
    );

    const md = buildDownloadMarkdown({
      studentName: name,
      weekNumber: ctx.week.week_number,
      weekLabel: ctx.week.label,
      dateISO: new Date().toISOString().slice(0, 10),
      questions: state.questions,
      responsesByQuestion: respByQ,
    });

    // Short suffix from the attempt id avoids same-name filename collisions.
    const suffix = ctx.attempt.id.slice(0, 4);
    const filename = `week${ctx.week.week_number}-${slugifyName(name)}-${suffix}.md`;

    return new NextResponse(md, {
      status: 200,
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  });
}
