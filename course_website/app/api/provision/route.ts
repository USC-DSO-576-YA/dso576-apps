import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { supabaseConfigured } from "@/lib/supabase";
import { githubConfigured } from "@/lib/github";
import { getStudentByEmail } from "@/lib/students";
import { provisionOnboardingRepo } from "@/lib/provision";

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
    // H1: this endpoint is UNAUTHENTICATED and email-keyed, so it MUST NOT return
    // the access code — echoing it here would let anyone who knows an enrolled
    // email harvest that student's login credential. The code is surfaced ONLY by
    // POST /api/profile, and only on a brand-new registration; AccountLink sources
    // its on-screen code from there, not from this response.
    return json({ ok: true, ...result });
  });
}
