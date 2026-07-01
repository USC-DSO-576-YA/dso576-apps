import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { getServiceClient } from "@/lib/supabase";
import { ensurePersonalCode } from "@/lib/attempt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/ensure-code { email | student_id } — the shared code minter (plan
// §3.1/§5b). Idempotent: returns the student's existing personal code, or mints
// one if they have none. Used by the setup site so a self-signup student can be
// shown their code on screen (their students row exists, but no access_code yet).
//
// Response: { code }   (404 if the student can't be found)
export async function POST(req: NextRequest) {
  return guard(async () => {
    // S1: this is a code MINTER — gate it to trusted server-to-server callers
    // (the setup site) via a shared secret. If INTERNAL_API_SECRET is set, the
    // request must present a matching `x-internal-secret` header. If it is UNSET
    // in production, fail closed (401) rather than leaving the minter open.
    const internalSecret = process.env.INTERNAL_API_SECRET;
    const isProd =
      process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production";
    if (internalSecret) {
      if (req.headers.get("x-internal-secret") !== internalSecret) {
        return errorJson("unauthorized", 401);
      }
    } else if (isProd) {
      return errorJson("unauthorized", 401);
    }

    const body = (await req.json().catch(() => null)) as
      | { email?: unknown; student_id?: unknown }
      | null;
    const email =
      typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const studentId = typeof body?.student_id === "string" ? body.student_id : "";
    if (!email && !studentId) return errorJson("bad_request", 400);

    const db = getServiceClient();
    let id = studentId;
    if (!id) {
      const { data, error } = await db
        .from("students")
        .select("id")
        .ilike("email", email)
        .maybeSingle();
      if (error) throw error;
      if (!data) return errorJson("not_found", 404);
      id = data.id as string;
    } else {
      const { data, error } = await db
        .from("students")
        .select("id")
        .eq("id", id)
        .maybeSingle();
      if (error) throw error;
      if (!data) return errorJson("not_found", 404);
    }

    const code = await ensurePersonalCode(id);
    return json({ code });
  });
}
