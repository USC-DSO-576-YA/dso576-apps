import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readAdmin } from "@/lib/auth";
import { signAdminHandoff } from "@/lib/cookies";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/handoff — for the logged-in admin, mint a fresh ~60s cross-app
// admin hand-off token carrying the caller's scope. Minted at click-time by
// the admin nav so it is never near-expired; the secret never reaches the client.
// Response: { ok: true, token }   (401 if not an admin)
export async function GET(req: NextRequest) {
  return guard(async () => {
    const admin = readAdmin(req);
    if (!admin) return errorJson("unauthorized", 401);
    const token = signAdminHandoff({ scope: admin.scope });
    return json({ ok: true, token });
  });
}
