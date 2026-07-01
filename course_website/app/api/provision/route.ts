import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { supabaseConfigured } from "@/lib/supabase";
import { githubConfigured } from "@/lib/github";
import { getStudentByEmail } from "@/lib/students";
import { provisionOnboardingRepo } from "@/lib/provision";
import { ensureAccessCode } from "@/lib/sections";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/provision { email } — create the student's private onboarding repo
// and invite them with push access. Idempotent; gated to a saved @usc.edu
// student who has already linked a github username.
export async function POST(req: NextRequest) {
  return guard(async () => {
    if (!supabaseConfigured()) return errorJson("not_configured", 503);
    if (!githubConfigured()) return errorJson("not_configured", 503);

    const body = (await req.json().catch(() => null)) as { email?: string } | null;
    const email = (body?.email ?? "").trim().toLowerCase();
    if (!email) return errorJson("missing_email", 400);

    const student = await getStudentByEmail(email);
    if (!student) return errorJson("no_profile", 404);
    if (!student.github_username) return errorJson("no_github", 400);

    const result = await provisionOnboardingRepo(student);
    if (result.status === "error") return json({ ok: false, ...result }, 502);
    // On success, mint-or-return the access code so the page can display it (§3.1/E1).
    const code = await ensureAccessCode(email);
    return json({ ok: true, ...result, code });
  });
}
