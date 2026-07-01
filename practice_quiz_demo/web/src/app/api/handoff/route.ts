import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readSession } from "@/lib/auth";
import { signHandoff } from "@/lib/cookies";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/handoff — for the logged-in student, mint a fresh ~60s cross-app SSO
// hand-off token (plan §3.4). Minted at click-time by CourseNav so it is never
// near-expired; the secret never reaches the client.
//
// Response: { ok: true, token }   (401 if not logged in)
export async function GET(req: NextRequest) {
  return guard(async () => {
    const session = readSession(req);
    if (!session) return errorJson("unauthorized", 401);
    const token = signHandoff({ access_code_id: session.access_code_id });
    return json({ ok: true, token });
  });
}
