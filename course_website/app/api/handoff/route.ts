import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { signHandoff } from "@/lib/cookies";
import { getServiceClient, supabaseConfigured } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/handoff { code } -> { ok, token }
//
// The setup site has no student session of its own, but once a student is linked
// it holds their access code (top bar / completion card). To let those in-app
// links carry the sign-in into the quiz + in-class apps — so the student doesn't
// retype the code — resolve the code to its access_code_id and mint the SAME ~60s
// student SSO hand-off token the other two apps use. The target's /sso verifies it
// with the shared SESSION_SECRET and sets its own session. Anyone presenting a
// valid code can do this, which is fine: the code already IS the login credential.
export async function POST(req: NextRequest) {
  return guard(async () => {
    if (!supabaseConfigured()) return errorJson("not_configured", 503);
    const body = (await req.json().catch(() => null)) as { code?: unknown } | null;
    const code = body && typeof body.code === "string" ? body.code.trim() : "";
    if (!code) return errorJson("invalid_code", 400);

    const db = getServiceClient();
    const { data, error } = await db
      .from("access_codes")
      .select("id")
      .eq("code", code)
      .maybeSingle();
    if (error) throw error;
    if (!data?.id) return errorJson("invalid_code", 401);

    const token = signHandoff({ access_code_id: data.id as string });
    return json({ ok: true, token });
  });
}
