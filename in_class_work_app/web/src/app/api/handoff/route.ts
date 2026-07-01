import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readSession } from "@/lib/auth";
import { signHandoff } from "@/lib/cookies";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/handoff — mint a fresh (~60s) cross-app hand-off token for the
// logged-in student, so CourseNav can append ?sso=<token> to a cross-app link
// and sign the student into the other app (§3.4). 401 when not logged in (the
// nav then falls back to a plain link).
export async function GET(req: NextRequest) {
  return guard(async () => {
    const s = readSession(req);
    if (!s) return errorJson("unauthorized", 401);
    return json({ token: signHandoff({ access_code_id: s.access_code_id }) });
  });
}
