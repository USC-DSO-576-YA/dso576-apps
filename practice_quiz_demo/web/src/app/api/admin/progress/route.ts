import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readAdmin } from "@/lib/auth";
import { getQuizProgress } from "@/lib/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/progress?quiz=<n>&section=<id?> — admin only, SCOPED.
export async function GET(req: NextRequest) {
  return guard(async () => {
    const admin = readAdmin(req);
    if (!admin) return errorJson("unauthorized", 401);

    const quiz = Number(req.nextUrl.searchParams.get("quiz"));
    if (!Number.isInteger(quiz) || quiz < 1 || quiz > 13) {
      return errorJson("invalid_quiz", 400);
    }
    const section = req.nextUrl.searchParams.get("section") || undefined;
    const rows = await getQuizProgress(quiz, section, admin.scope);
    return json({ ok: true, quiz, rows });
  });
}
