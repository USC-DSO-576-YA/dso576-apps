import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readAdmin } from "@/lib/auth";
import { getWeekProgress } from "@/lib/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/progress?week=N — admin only.
export async function GET(req: NextRequest) {
  return guard(async () => {
    if (!readAdmin(req)) return errorJson("unauthorized", 401);

    const week = Number(req.nextUrl.searchParams.get("week"));
    if (!Number.isInteger(week)) return errorJson("invalid_week", 400);

    const rows = await getWeekProgress(week);
    return json({ ok: true, week, rows });
  });
}
