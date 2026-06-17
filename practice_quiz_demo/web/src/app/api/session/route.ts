import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { setSessionCookie } from "@/lib/auth";
import {
  getModuleBySlug,
  validateCode,
  ensureAttempt,
  isBeforeOpen,
} from "@/lib/attempt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/session  { module, code }
// Validates the code for the module (identified by its slug), creates/resumes
// the attempt (persisting the stratified selection on first creation), and sets
// the signed pq_session cookie.
export async function POST(req: NextRequest) {
  return guard(async () => {
    const body = (await req.json().catch(() => null)) as
      | { module?: unknown; code?: unknown }
      | null;
    if (!body) return errorJson("bad_request", 400);

    const slug = typeof body.module === "string" ? body.module.trim() : "";
    const code = typeof body.code === "string" ? body.code : "";
    if (!slug) return errorJson("invalid_module", 400);

    const mod = await getModuleBySlug(slug);
    if (!mod) return errorJson("invalid_module", 404);

    if (isBeforeOpen(mod)) return errorJson("not_open", 403);

    const v = await validateCode(mod.id, code);
    if (!v.ok || !v.access_code_id) {
      return errorJson(v.reason ?? "invalid_code", 401);
    }

    const attempt = await ensureAttempt(v.access_code_id, mod);

    const res = json({
      ok: true,
      is_submitted: attempt.is_submitted,
      module: mod.slug,
    });
    const expires = mod.due_at
      ? new Date(mod.due_at)
      : new Date(Date.now() + 1000 * 60 * 60 * 24 * 30);
    setSessionCookie(
      res,
      { access_code_id: v.access_code_id, module_id: mod.id },
      expires
    );
    return res;
  });
}
