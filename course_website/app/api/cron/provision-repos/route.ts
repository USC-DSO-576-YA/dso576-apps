import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { supabaseConfigured } from "@/lib/supabase";
import { githubConfigured } from "@/lib/github";
import { listUnprovisioned } from "@/lib/students";
import { provisionOnboardingRepo } from "@/lib/provision";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/cron/provision-repos — daily Vercel Cron target (see vercel.json).
// Provisions onboarding repos for every student who linked a github username
// but doesn't have one yet, so repos are ready before class. Idempotent: a
// no-op once everyone is provisioned. Guarded by CRON_SECRET when set (Vercel
// sends `Authorization: Bearer $CRON_SECRET`).
export async function GET(req: NextRequest) {
  return guard(async () => {
    const secret = process.env.CRON_SECRET;
    if (secret) {
      const auth = req.headers.get("authorization") ?? "";
      if (auth !== `Bearer ${secret}`) return errorJson("unauthorized", 401);
    }
    if (!supabaseConfigured() || !githubConfigured()) return errorJson("not_configured", 503);

    const pending = await listUnprovisioned();
    let invited = 0;
    let failed = 0;
    for (const student of pending) {
      const r = await provisionOnboardingRepo(student);
      r.status === "invited" ? invited++ : failed++;
    }
    return json({ ok: true, considered: pending.length, invited, failed });
  });
}
