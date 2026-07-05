import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { safeEqual } from "@/lib/cookies";
import { getCodeById } from "@/lib/attempt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/code-by-id { access_code_id } -> { code }
//
// INTERNAL, server-to-server ONLY. Returns the raw access code for an
// access_code_id, guarded by the shared SESSION_SECRET — which only the course
// apps' servers hold, never a browser. Used by the in-class app to show a
// signed-in student their OWN code in the top bar (in-class can't read the shared
// `access_codes` table directly; it goes through the quiz app over HTTP, like the
// rest of the shared core). Because the caller must present SESSION_SECRET, a
// stranger — even one holding a short-lived SSO hand-off token — cannot use this
// to harvest a code.
export async function POST(req: NextRequest) {
  return guard(async () => {
    const secret = process.env.SESSION_SECRET ?? "";
    const provided = req.headers.get("x-internal-key") ?? "";
    if (!secret || !safeEqual(provided, secret)) return errorJson("unauthorized", 401);

    const body = (await req.json().catch(() => null)) as { access_code_id?: unknown } | null;
    const id = body && typeof body.access_code_id === "string" ? body.access_code_id.trim() : "";
    if (!id) return errorJson("bad_request", 400);

    const code = await getCodeById(id);
    return json({ code: code ?? null });
  });
}
