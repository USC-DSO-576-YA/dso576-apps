import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireStudent } from "@/lib/auth/session";
import { addCheckin, listCheckins } from "@/lib/me/profile";
import { allow } from "@/lib/core/ratelimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/me/checkin (plan §4) — record one check-in: status is one of
// going_well / getting_by / struggling, message is optional (≤ 2000 chars;
// both validated in lib/me). Light rate limit keyed on the STUDENT (not IP —
// they're already authenticated) so a stuck client can't flood the history.
export async function POST(req: NextRequest) {
  return guard(async () => {
    const identity = await requireStudent(req);
    if (!allow(`checkin:${identity.student_id}`)) return errorJson("rate_limited", 429);

    const body = (await req.json().catch(() => null)) as {
      status?: unknown;
      message?: unknown;
    } | null;
    if (!body || typeof body !== "object") return errorJson("bad_body", 400);

    const checkin = await addCheckin(identity.student_id, body.status, body.message);
    const checkins = await listCheckins(identity.student_id, 20);
    return json({ ok: true, checkin, checkins });
  });
}
