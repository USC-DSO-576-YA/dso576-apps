import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { supabaseConfigured } from "@/lib/supabase";
import { githubConfigured } from "@/lib/github";
import { validateProfile } from "@/lib/validate";
import { upsertProfile, getStudentByEmail, getRepo } from "@/lib/students";
import { ensureAccessCode } from "@/lib/sections";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Shape returned to the browser for one student (no internal ids leaked). Also
// carries the student's access CODE (§3.1/E1) — minted-or-returned by the quiz
// app — so the setup page can display it (the primary distribution channel).
async function stateForEmail(email: string) {
  const student = await getStudentByEmail(email);
  if (!student) return null;
  const [repo, code] = await Promise.all([getRepo(student.id), ensureAccessCode(email)]);
  return {
    profile: {
      name: student.name,
      email: student.email,
      section: student.section_id,
      github_username: student.github_username,
    },
    repo: repo ? { status: repo.status, repo_url: repo.repo_url, repo_full_name: repo.repo_full_name } : null,
    code,
  };
}

// GET /api/profile?email=... — load a saved profile (for prefill / refresh).
export async function GET(req: NextRequest) {
  return guard(async () => {
    if (!supabaseConfigured()) return errorJson("not_configured", 503);
    const email = (req.nextUrl.searchParams.get("email") ?? "").trim().toLowerCase();
    if (!email) return errorJson("missing_email", 400);
    const state = await stateForEmail(email);
    return json({ ok: true, githubEnabled: githubConfigured(), ...(state ?? { profile: null, repo: null, code: null }) });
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
    await upsertProfile(v.value, v.existing);
    const state = await stateForEmail(v.value.email);
    return json({ ok: true, githubEnabled: githubConfigured(), ...(state ?? { profile: null, repo: null, code: null }) });
  });
}
