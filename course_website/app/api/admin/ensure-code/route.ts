import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readAdmin } from "@/lib/auth";
import { ensureCodeForStudent } from "@/lib/adminRoster";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/admin/ensure-code { id } — mint (or fetch) the student's access code.
export async function POST(req: NextRequest) {
  return guard(async () => {
    const admin = readAdmin(req);
    if (!admin) return errorJson("unauthorized", 401);

    const body = (await req.json().catch(() => null)) as { id?: unknown } | null;
    if (!body || typeof body.id !== "string") return errorJson("bad_request", 400);

    const code = await ensureCodeForStudent(admin.scope, body.id);
    if (!code) return errorJson("not_found_or_out_of_scope", 404);
    return json({ ok: true, code });
  });
}
