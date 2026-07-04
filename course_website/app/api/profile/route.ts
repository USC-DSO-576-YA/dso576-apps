import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { supabaseConfigured } from "@/lib/supabase";
import { githubConfigured } from "@/lib/github";
import { validateProfile } from "@/lib/validate";
import { upsertProfile, getStudentByEmail, getRepo, GithubTakenError } from "@/lib/students";
import { ensureAccessCode } from "@/lib/sections";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Shape returned to the browser for one student (no internal ids leaked). This
// NEVER carries the access CODE: the code is the sole login credential and the
// setup site is unauthenticated, so echoing it back on prefill/refresh would let
// anyone who knows an email harvest that student's credential (S1). The code is
// surfaced ONLY by POST — on a brand-new registration, or to an existing student
// who re-confirms their GitHub username + section (the gated path; see below).
async function stateForEmail(email: string) {
  const student = await getStudentByEmail(email);
  if (!student) return null;
  const repo = await getRepo(student.id);
  return {
    profile: {
      name: student.name,
      email: student.email,
      section: student.section_id,
      github_username: student.github_username,
    },
    repo: repo ? { status: repo.status, repo_url: repo.repo_url, repo_full_name: repo.repo_full_name } : null,
  };
}

// GET /api/profile?email=... — load a saved profile (for prefill / refresh).
// Deliberately does NOT return `code` (S1): prefill must never echo the credential.
export async function GET(req: NextRequest) {
  return guard(async () => {
    if (!supabaseConfigured()) return errorJson("not_configured", 503);
    const email = (req.nextUrl.searchParams.get("email") ?? "").trim().toLowerCase();
    if (!email) return errorJson("missing_email", 400);
    const state = await stateForEmail(email);
    return json({ ok: true, githubEnabled: githubConfigured(), ...(state ?? { profile: null, repo: null }) });
  });
}

// POST /api/profile — create/update a student record (name/email/section/github).
// The validator is async now (§3.1/§3.1b): it validates the section against the
// live section list and enforces the enrollment gate, surfacing `enrollment_closed`.
export async function POST(req: NextRequest) {
  return guard(async () => {
    if (!supabaseConfigured()) return errorJson("not_configured", 503);
    const v = await validateProfile(await req.json().catch(() => null));
    if (!v.ok) return errorJson(v.error, 400);
    let created: boolean;
    try {
      ({ created } = await upsertProfile(v.value, v.existing));
    } catch (e) {
      // Friendly 400 when the GitHub username is already claimed by another student.
      if (e instanceof GithubTakenError) return errorJson("github_taken", 400);
      throw e;
    }
    const state = await stateForEmail(v.value.email);
    // S1 (gated relaxation — "show but gate it"): return the access code to the
    // browser when we can confirm identity, never on a bare email lookup:
    //   • a brand-new registration (created === true), OR
    //   • an EXISTING student who re-confirmed BOTH their GitHub username AND
    //     section — compared against the record captured BEFORE this upsert
    //     (v.existing). A stranger who only knows a classmate's USC email still
    //     can't harvest the code; they'd also need the student's GitHub + section.
    let code: string | null = null;
    if (created) {
      code = await ensureAccessCode(v.value.email);
    } else if (v.existing) {
      const submittedGh = v.value.github_username.toLowerCase();
      const storedGh = (v.existing.github_username ?? "").toLowerCase();
      const ghMatch = storedGh !== "" && storedGh === submittedGh;
      // Section is preserved for existing students, so only enforce it when the
      // record actually has one (keeps legit relinks from being locked out).
      const secMatch = !v.existing.section_id || v.existing.section_id === v.value.section;
      if (ghMatch && secMatch) code = await ensureAccessCode(v.value.email);
    }
    return json({ ok: true, githubEnabled: githubConfigured(), ...(state ?? { profile: null, repo: null }), code });
  });
}
