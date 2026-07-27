import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/session";
import { remintCode } from "@/lib/core/accounts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/admin/accounts/code/remint { account_id } — replace a student's
// access code with a fresh one. The old code AND any session cookie carrying
// its id die immediately (the cookie's access_code_id no longer resolves).
// This is the leaked-code / phase-2 lockout recovery. requireAdmin FIRST;
// per-student scope enforced in core/accounts (→ 403).

export async function POST(req: NextRequest) {
  return guard(async () => {
    const admin = requireAdmin(req);
    const body = (await req.json().catch(() => null)) as { account_id?: unknown } | null;
    const accountId = typeof body?.account_id === "string" ? body.account_id : "";
    if (!accountId) return errorJson("bad_request", 400);

    const code = await remintCode(admin.scope, accountId);
    return json({ ok: true, code });
  });
}
