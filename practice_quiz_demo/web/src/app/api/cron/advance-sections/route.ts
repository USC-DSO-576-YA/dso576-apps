import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { advanceSectionsBySchedule } from "@/lib/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/cron/advance-sections — Vercel Cron target (see vercel.json). Advances
// each real section to the quiz it should be on now (per src/data/schedule.ts),
// forward-only. Idempotent: a no-op when nothing is behind. Guarded by CRON_SECRET
// (Vercel sends `Authorization: Bearer $CRON_SECRET`).
export async function GET(req: NextRequest) {
  return guard(async () => {
    const secret = process.env.CRON_SECRET;
    if (secret) {
      const auth = req.headers.get("authorization") ?? "";
      if (auth !== `Bearer ${secret}`) return errorJson("unauthorized", 401);
    }
    const changed = await advanceSectionsBySchedule();
    return json({ ok: true, changed });
  });
}
