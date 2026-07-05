import { NextRequest } from "next/server";
import { json, guard } from "@/lib/http";
import { readSession } from "@/lib/auth";
import { fetchCodeById } from "@/lib/quizClient";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/my-code — the signed-in student's OWN access code, so the top bar can
// show it (masked, reveal-on-click) uniformly with the quiz + setup apps even
// when they arrived via a cross-app SSO hand-off (whose token carries only the
// opaque access_code_id, never the raw code). The raw code is fetched
// server-to-server from the quiz app (which owns `access_codes`) over the shared
// -secret internal endpoint; the browser never sees the secret. Mirrors the quiz
// app's /api/my-code shape: { authed, code }.
export async function GET(req: NextRequest) {
  return guard(async () => {
    const s = readSession(req);
    if (!s) return json({ authed: false, code: null });
    const code = await fetchCodeById(s.access_code_id);
    return json({ authed: true, code: code ?? null });
  });
}
