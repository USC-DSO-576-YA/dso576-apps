import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { requireAccount } from "@/lib/auth/session";
import { getProfile, upsertProfile, listCheckins, type ProfilePatch } from "@/lib/me/profile";
import { listReposForStudent } from "@/lib/core/github";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET/PATCH /api/me/profile (plan §4). The GET is /me's one student read:
// profile + recent check-ins (+ last_checkin_at for the /hw nudge, which calls
// this same endpoint) + the Repos section rows (every cw_repos row, mapped
// client-safe — status but never the raw GitHub error text) + `provisionable`
// (false for debug students with NULL email → the §5d non-provisionable note).

const PROFILE_KEYS = [
  "preferred_name",
  "background",
  "interests",
  "goals",
  "anything_else",
] as const;

export interface ClientRepo {
  kind: string;
  repo_full_name: string;
  repo_url: string;
  status: string;
}

export async function GET(req: NextRequest) {
  return guard(async () => {
    const identity = await requireAccount(req);
    const [profile, checkins, repoRows] = await Promise.all([
      getProfile(identity.account_id),
      listCheckins(identity.account_id, 20),
      listReposForStudent(identity.account_id),
    ]);
    const repos: ClientRepo[] = repoRows.map((r) => ({
      kind: r.kind,
      repo_full_name: r.repo_full_name,
      repo_url: r.repo_url,
      status: r.status,
    }));
    return json({
      ok: true,
      profile,
      checkins,
      last_checkin_at: checkins[0]?.created_at ?? null,
      repos,
      // FERPA de-identification: the app stores no email, so the old
      // "has USC email → provisionable" signal is gone. The per-student repo
      // subsystem is reworked to shared clone repos in a later wave (plan §2.3);
      // until then this stays true (no misleading "debug account" note on /me).
      provisionable: true,
    });
  });
}

export async function PATCH(req: NextRequest) {
  return guard(async () => {
    const identity = await requireAccount(req);
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return errorJson("bad_body", 400);
    }
    // Pass through only the known fields; upsertProfile validates types + caps.
    const patch: ProfilePatch = {};
    for (const key of PROFILE_KEYS) {
      if (key in body) (patch as Record<string, unknown>)[key] = body[key];
    }
    const profile = await upsertProfile(identity.account_id, patch);
    return json({ ok: true, profile });
  });
}
