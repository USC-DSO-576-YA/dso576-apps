import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireAccount } from "@/lib/auth/session";
import { addCheckin, listCheckins } from "@/lib/me/checkins";
import { allow } from "@/lib/core/ratelimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET/POST /api/me/checkin (plan §4.3) — the /me check-in card's read + write.
//
//   GET  → the student's recent check-in history (newest first, by bigserial
//          id). This is /me's one check-in read + the /hw nudge's staleness
//          signal (checkins[0].created_on). The in-app profile survey is gone (it is
//          now the out-of-app Pre-Course Survey), so there is no
//          /api/me/profile anymore.
//   POST → record one check-in. Light rate limit keyed on the STUDENT (not IP —
//          they're already authenticated) so a stuck client can't flood the
//          history.
export async function GET(req: NextRequest) {
  return guard(async () => {
    const identity = await requireAccount(req);
    const checkins = await listCheckins(identity.account_id, 20);
    return json({ ok: true, checkins });
  });
}

export async function POST(req: NextRequest) {
  return guard(async () => {
    const identity = await requireAccount(req);
    if (!allow(`checkin:${identity.account_id}`)) return errorJson("rate_limited", 429);

    const body = (await req.json().catch(() => null)) as {
      status?: unknown;
      message?: unknown;
    } | null;
    if (!body || typeof body !== "object") return errorJson("bad_body", 400);

    const checkin = await addCheckin(identity.account_id, body.status, body.message);
    const checkins = await listCheckins(identity.account_id, 20);
    return json({ ok: true, checkin, checkins });
  });
}
