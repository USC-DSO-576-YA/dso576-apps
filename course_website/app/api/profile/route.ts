import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { supabaseConfigured } from "@/lib/supabase";
import { githubConfigured } from "@/lib/github";
import { validateProfile } from "@/lib/validate";
import { upsertProfile, getStudentByEmail, getRepo } from "@/lib/students";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Shape returned to the browser for one student (no internal ids leaked).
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
export async function POST(req: NextRequest) {
  return guard(async () => {
    if (!supabaseConfigured()) return errorJson("not_configured", 503);
    const v = validateProfile(await req.json().catch(() => null));
    if (!v.ok) return errorJson(v.error, 400);
    await upsertProfile(v.value);
    const state = await stateForEmail(v.value.email);
    return json({ ok: true, githubEnabled: githubConfigured(), ...(state ?? { profile: null, repo: null }) });
  });
}
