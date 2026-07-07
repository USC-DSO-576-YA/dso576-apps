import { NextRequest } from "next/server";
import { json, guard } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/session";
import { loadQuizStatus } from "@/lib/quiz/adminStatus";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/quiz/status — the Quizzes tab's data: per-section Current
// quiz vs Schedule-says (with the ⚠ divergence flag) for the caller's in-scope
// sections, plus the read-only advance schedule (per section, advance_at
// composed as quiz_date @ meeting_time). requireAdmin is the first line;
// loadQuizStatus scope-filters everything it returns.
export async function GET(req: NextRequest) {
  return guard(async () => {
    const admin = requireAdmin(req);
    const status = await loadQuizStatus(admin.scope);
    return json({ ok: true, scope: admin.scope, ...status });
  });
}
