import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { setAdminCookie } from "@/lib/auth";
import { safeEqual } from "@/lib/cookies";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/admin/login { password } — constant-time compare, sets icw_admin.
export async function POST(req: NextRequest) {
  return guard(async () => {
    const expected = process.env.ADMIN_PASSWORD;
    if (!expected) return errorJson("admin_not_configured", 500);

    const body = (await req.json().catch(() => null)) as { password?: unknown } | null;
    const password = typeof body?.password === "string" ? body.password : "";

    if (!safeEqual(password, expected)) return errorJson("invalid_password", 401);

    const res = json({ ok: true });
    setAdminCookie(res);
    return res;
  });
}
