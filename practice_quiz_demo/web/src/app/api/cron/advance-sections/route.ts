import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { advanceSectionsBySchedule, recordCronHealth } from "@/lib/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/cron/advance-sections — Vercel Cron target (see vercel.json). Advances
// each real section to the quiz it should be on now (per the DB quiz_schedule),
// forward-only. Idempotent: a no-op when nothing is behind. Every-day fires are
// harmless (forward-only + DST-safe wall-clock compare). Guarded by CRON_SECRET
// (Vercel sends `Authorization: Bearer $CRON_SECRET`). Records a cron_health
// heartbeat at the end of a successful run (plan §5).
export async function GET(req: NextRequest) {
  return guard(async () => {
    const secret = process.env.CRON_SECRET;
    if (secret) {
      const auth = req.headers.get("authorization") ?? "";
      if (auth !== `Bearer ${secret}`) return errorJson("unauthorized", 401);
    }
    const changed = await advanceSectionsBySchedule();
    await recordCronHealth("advance-sections", "ok", `changed=${changed.length}`);
    return json({ ok: true, changed });
  });
}
