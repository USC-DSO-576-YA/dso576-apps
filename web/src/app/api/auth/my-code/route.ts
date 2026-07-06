import { NextRequest } from "next/server";
import { json, guard } from "@/lib/http";
import { requireStudent } from "@/lib/auth/session";
import { getCodeById } from "@/lib/core/identity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/auth/my-code — the signed-in student's OWN raw access code, fetched
// on demand when they click [Show]/[Copy] in the top bar. Requires their own
// session cookie; never a lookup by anything a stranger controls, and never
// cached client-side.
export async function GET(req: NextRequest) {
  return guard(async () => {
    const identity = await requireStudent(req);
    const code = await getCodeById(identity.access_code_id);
    return json({ ok: true, code: code ?? null });
  });
}
