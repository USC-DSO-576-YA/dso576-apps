import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/session";
import {
  listQuestions,
  createQuestion,
  updateQuestion,
  archiveQuestion,
  validateQuestionImport,
  QuestionValidationError,
} from "@/lib/class/questions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The in-class question bank (admin Questions tab, plan §6). The bank is
// COURSE CONTENT shared by all instructors — admin-gated but not
// section-scoped (there is no section to scope to). requireAdmin is the first
// line of every verb.

// GET /api/admin/class/questions — full bank (incl. archived).
export async function GET(req: NextRequest) {
  return guard(async () => {
    requireAdmin(req);
    return json({ ok: true, questions: await listQuestions(true) });
  });
}

// POST /api/admin/class/questions — create a question from the editor.
export async function POST(req: NextRequest) {
  return guard(async () => {
    requireAdmin(req);
    const body = await req.json().catch(() => null);
    try {
      const input = validateQuestionImport(body);
      const created = await createQuestion(input);
      return json({ ok: true, question: created });
    } catch (e) {
      if (e instanceof QuestionValidationError) return errorJson(e.message, 400);
      if (e instanceof Error && /duplicate key|unique/i.test(e.message)) {
        return errorJson("slug_taken", 409);
      }
      throw e;
    }
  });
}

// PATCH /api/admin/class/questions — edit a question, or reorder/restore.
//   body: { id, ...full validated question }  OR  { id, sort_order } / { id, archived }
export async function PATCH(req: NextRequest) {
  return guard(async () => {
    requireAdmin(req);
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const id = typeof body?.id === "string" ? body.id : "";
    if (!id) return errorJson("bad_request", 400);

    // Lightweight ops (reorder / restore) skip full validation.
    if ("sort_order" in body! && Object.keys(body!).length <= 2) {
      const updated = await updateQuestion(id, { sort_order: Number(body!.sort_order) });
      return json({ ok: true, question: updated });
    }
    if ("archived" in body! && Object.keys(body!).length <= 2) {
      const updated = await updateQuestion(id, { archived: body!.archived === true });
      return json({ ok: true, question: updated });
    }

    try {
      const input = validateQuestionImport(body);
      const updated = await updateQuestion(id, { ...input, archived: false });
      return json({ ok: true, question: updated });
    } catch (e) {
      if (e instanceof QuestionValidationError) return errorJson(e.message, 400);
      throw e;
    }
  });
}

// DELETE /api/admin/class/questions?id=<id> — soft archive (never hard delete,
// so old session snapshots are never orphaned).
export async function DELETE(req: NextRequest) {
  return guard(async () => {
    requireAdmin(req);
    const id = req.nextUrl.searchParams.get("id") ?? "";
    if (!id) return errorJson("bad_request", 400);
    await archiveQuestion(id);
    return json({ ok: true });
  });
}
