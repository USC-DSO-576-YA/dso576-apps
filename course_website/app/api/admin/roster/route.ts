import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readAdmin } from "@/lib/auth";
import { listRoster } from "@/lib/adminRoster";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/roster — the full scoped roster + participation summary (JSON).
export async function GET(req: NextRequest) {
  return guard(async () => {
    const admin = readAdmin(req);
    if (!admin) return errorJson("unauthorized", 401);
    const rows = await listRoster(admin.scope);
    return json({ ok: true, scope: admin.scope, rows });
  });
}
