import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/session";
import { revealCode } from "@/lib/core/roster";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/admin/roster/code/reveal { student_id } — fetch ONE student's raw
// access code on an explicit admin click (mints if somehow missing). The
// roster list itself only ever carries has_code; this is the reveal path
// (plan §3: "Admin can always reveal/re-mint"). requireAdmin FIRST; the
// student must be in the caller's scope (core/roster enforces → 403).

export async function POST(req: NextRequest) {
  return guard(async () => {
    const admin = requireAdmin(req);
    const body = (await req.json().catch(() => null)) as { student_id?: unknown } | null;
    const studentId = typeof body?.student_id === "string" ? body.student_id : "";
    if (!studentId) return errorJson("bad_request", 400);

    const code = await revealCode(admin.scope, studentId);
    return json({ ok: true, code });
  });
}
