import { NextRequest } from "next/server";
import { json, guard } from "@/lib/http";
import { readSession } from "@/lib/auth";
import { getCodeById } from "@/lib/attempt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/my-code — the signed-in student's OWN access code, so the top nav can
// show it (masked, reveal-on-click) uniformly with the other apps even when they
// arrived via a cross-app SSO hand-off (whose token carries only the opaque
// access_code_id, never the raw code). Requires the student's own session cookie;
// returns { authed:false } otherwise. Never a lookup by anything a stranger knows.
export async function GET(req: NextRequest) {
  return guard(async () => {
    const s = readSession(req);
    if (!s) return json({ authed: false, code: null });
    const code = await getCodeById(s.access_code_id);
    return json({ authed: true, code: code ?? null });
  });
}
