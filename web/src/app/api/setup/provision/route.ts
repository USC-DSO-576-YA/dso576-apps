import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireStudent } from "@/lib/auth/session";
import {
  ONBOARDING_KIND,
  getProvisionableStudent,
  getRepo,
  provisionRepo,
  resolveOrgForSection,
  expectedRepo,
  githubConfigured,
} from "@/lib/core/github";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// One student, but provisioning still does ~4 GitHub calls with retry backoff
// (up to ~12s each) — the default 10s/15s window can cut it off mid-provision.
export const maxDuration = 60;

// The week-1 provisioning seam (plan §3): the /setup completion step calls
// POST /api/auth/signup (THE one signup fn) and then POST here. Both verbs are
// requireStudent-gated — you can only ever provision YOUR OWN repo (the old
// unauthenticated email-keyed endpoint died with the old app).
//
//   GET  → current status, no side effects (returning students see where they
//          stand without re-provisioning).
//   POST → idempotent provision of the week-1 (01-onboarding) repo: an existing
//          invited row short-circuits; errors are recorded and re-runnable.

function clientRepo(row: { status: string; repo_url: string | null; repo_full_name: string | null }) {
  // Raw GitHub error text stays server-side (logged + in cw_repos.error).
  return { status: row.status, repo_url: row.repo_url, repo_full_name: row.repo_full_name };
}

export async function GET(req: NextRequest) {
  return guard(async () => {
    const identity = await requireStudent(req);
    const student = await getProvisionableStudent(identity.student_id);
    if (!student) return errorJson("unauthorized", 401);

    // Org resolution is STRICT (it throws rather than defaulting to an org) —
    // for this status read an unresolvable org just means "no expected repo".
    const org = await resolveOrgForSection(student.section_id).catch(() => null);
    const repo = await getRepo(student.id, ONBOARDING_KIND);
    return json({
      ok: true,
      configured: githubConfigured(),
      provisionable: Boolean(student.email && student.github_username),
      github_username: student.github_username,
      org,
      repo: repo ? clientRepo(repo) : null,
      expected: org ? expectedRepo(ONBOARDING_KIND, student.email, org) : null,
    });
  });
}

export async function POST(req: NextRequest) {
  return guard(async () => {
    const identity = await requireStudent(req);
    const student = await getProvisionableStudent(identity.student_id);
    if (!student) return errorJson("unauthorized", 401);

    const result = await provisionRepo(student, ONBOARDING_KIND);
    return json({
      ok: true,
      status: result.status,
      skipped: result.skipped ?? false,
      repo_url: result.repo_url,
      repo_full_name: result.repo_full_name,
      org: result.org ?? null,
      // Clean machine codes only (not_configured | not_provisionable |
      // no_github | org_error | github_error) — never raw GitHub responses.
      error: result.error ?? null,
    });
  });
}
