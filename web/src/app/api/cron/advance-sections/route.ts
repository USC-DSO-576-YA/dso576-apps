import { timingSafeEqual } from "node:crypto";
import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { advanceSectionsBySchedule, recordCronHealth } from "@/lib/quiz/advance";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Local constant-time bearer compare. Deliberately NOT auth/cookies safeEqual:
 * that one HMACs with SESSION_SECRET (and throws when it's unset), which would
 * 500 a CRON_SECRET-valid request on an unrelated missing env var. The length
 * equality guard may short-circuit — fine for a high-entropy bearer token
 * (length isn't a secret).
 */
function tokenEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

// GET /api/cron/advance-sections — Vercel Cron target (see web/vercel.json).
// The ONLY cron (plan §4/§6a — the old provision cron is deleted by design).
// Advances each real section to the quiz it should be on now (per the DB
// quiz_schedule), forward-only. Idempotent: a no-op when nothing is behind.
// Fires every 5 minutes on weekdays across the teaching window (web/vercel.json);
// harmless at any frequency (forward-only + DST-safe wall-clock compare) and a
// no-op unless a section is actually behind. It is only a BACKSTOP: every
// student-facing read (/api/auth/me, /api/hw, /api/quiz/attempt) self-heals at
// request time, so a student opening a page AT the class start gets the new set
// from that very request, whether or not the cron has run.
// Guarded by CRON_SECRET (Vercel sends `Authorization: Bearer $CRON_SECRET`).
// Records a cron_health heartbeat: "ok" after a successful run, "error" (with
// the message) when the advance throws — so last_status never reads a stale
// "ok" through a string of failing runs.
export async function GET(req: NextRequest) {
  return guard(async () => {
    // Fail closed. Vercel Cron sends `Authorization: Bearer $CRON_SECRET`, so a
    // set secret keeps working; but an UNSET secret in production must NOT
    // leave this endpoint publicly triggerable — reject it (401) instead.
    const secret = process.env.CRON_SECRET;
    const isProd =
      process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production";
    if (secret) {
      const auth = req.headers.get("authorization") ?? "";
      // Constant-time compare — no timing oracle on the bearer token.
      if (!tokenEqual(auth, `Bearer ${secret}`)) return errorJson("unauthorized", 401);
    } else if (isProd) {
      return errorJson("unauthorized", 401);
    }
    try {
      const changed = await advanceSectionsBySchedule();
      await recordCronHealth("advance-sections", "ok", `changed=${changed.length}`);
      return json({ ok: true, changed });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await recordCronHealth("advance-sections", "error", msg.slice(0, 500));
      throw e; // guard() → 500 (Vercel Cron logs the failed invocation)
    }
  });
}
