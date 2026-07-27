import { NextRequest } from "next/server";
import { json, guard } from "@/lib/http";
import { requireAccount } from "@/lib/auth/session";
import { listAccountHistory } from "@/lib/class/sessions";
import { assertNoInstructorFields } from "@/lib/class/strip";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/class/history — the student's past in-class submissions (newest
// first), each joined to its session snapshot and rendered client-safe.
// Powers the /me history (plan §3/§4, built in phase 6).
export async function GET(req: NextRequest) {
  return guard(async () => {
    const identity = await requireAccount(req);
    const submissions = await listAccountHistory(identity.account_id, Date.now());
    const payload = { ok: true, submissions };
    assertNoInstructorFields(payload); // correct_choice never leaks, history included
    return json(payload);
  });
}
