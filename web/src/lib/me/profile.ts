import { getServiceClient } from "../db";
import { HttpError } from "../http";
import { scopedSectionIds, type AdminScope } from "../core/sections";

// me/profile.ts (NEW, plan §4) — student profiles + check-ins, and ONLY those.
// The office-hours dossier deliberately does NOT live here: it composes quiz +
// class + repo reads, and feature areas must never import each other (the
// layer guard in lib/layers.test.ts). The cross-area assembly happens in the
// ROUTE layer instead (src/app/api/admin/account/[id]/route.ts), which is the
// one place allowed to import several feature areas at once.
//
// Profile fields (decided with Peng): preferred_name, background, interests,
// goals, and the catch-all `anything_else` ("Anything else you'd like your
// instructor to know?"). NO questions field (students email instead), no
// photos. interesting/confusing is NOT a check-in — that's the end-of-session
// in-class reflection question; its answers live in icw_submissions and reach
// the dossier with the rest of the in-class work.

import {
  CHECKIN_STATUSES,
  PROFILE_FIELD_MAX,
  PREFERRED_NAME_MAX,
  CHECKIN_MESSAGE_MAX,
  type CheckinStatus,
} from "./limits";

// Caps + status enum live in ./limits (client-safe; the /me UI imports THAT
// module, never this one — this one pulls in the service-role DB client).
export {
  CHECKIN_STATUSES,
  PROFILE_FIELD_MAX,
  PREFERRED_NAME_MAX,
  CHECKIN_MESSAGE_MAX,
};
export type { CheckinStatus };

export interface StudentProfile {
  preferred_name: string;
  background: string;
  interests: string;
  goals: string;
  anything_else: string; // "Anything else you'd like your instructor to know?"
  updated_at: string | null; // null = never saved
}

export interface Checkin {
  status: CheckinStatus;
  message?: string;
  created_at: string;
}

const PROFILE_COLUMNS =
  "preferred_name, background, interests, goals, anything_else, updated_at";

const PROFILE_TEXT_FIELDS = [
  "preferred_name",
  "background",
  "interests",
  "goals",
  "anything_else",
] as const;
type ProfileTextField = (typeof PROFILE_TEXT_FIELDS)[number];

export type ProfilePatch = Partial<Record<ProfileTextField, string>>;

/** The never-saved profile (every field defaults to empty in the DB too). */
export function emptyProfile(): StudentProfile {
  return {
    preferred_name: "",
    background: "",
    interests: "",
    goals: "",
    anything_else: "",
    updated_at: null,
  };
}

function rowToProfile(r: Record<string, unknown>): StudentProfile {
  return {
    preferred_name: typeof r.preferred_name === "string" ? r.preferred_name : "",
    background: typeof r.background === "string" ? r.background : "",
    interests: typeof r.interests === "string" ? r.interests : "",
    goals: typeof r.goals === "string" ? r.goals : "",
    anything_else: typeof r.anything_else === "string" ? r.anything_else : "",
    updated_at: r.updated_at ? String(r.updated_at) : null,
  };
}

/** The student's profile, or the empty default if they never saved one. */
export async function getProfile(accountId: string): Promise<StudentProfile> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("student_profiles")
    .select(PROFILE_COLUMNS)
    .eq("student_id", accountId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? rowToProfile(data as Record<string, unknown>) : emptyProfile();
}

/**
 * PATCH-merge the provided fields into the student's profile row (created on
 * first save). Only the five known text fields are accepted; a present field
 * must be a string within its cap (reject, never silently truncate).
 */
export async function upsertProfile(
  accountId: string,
  patch: ProfilePatch
): Promise<StudentProfile> {
  const clean: Partial<Record<ProfileTextField, string>> = {};
  for (const field of PROFILE_TEXT_FIELDS) {
    if (!(field in patch)) continue;
    const v = (patch as Record<string, unknown>)[field];
    if (typeof v !== "string") throw new HttpError(400, "bad_profile");
    const max = field === "preferred_name" ? PREFERRED_NAME_MAX : PROFILE_FIELD_MAX;
    if (v.length > max) throw new HttpError(400, "too_long");
    clean[field] = v.trim();
  }

  const existing = await getProfile(accountId);
  const merged = { ...existing, ...clean };

  const db = getServiceClient();
  const row = {
    student_id: accountId,
    preferred_name: merged.preferred_name,
    background: merged.background,
    interests: merged.interests,
    goals: merged.goals,
    anything_else: merged.anything_else,
    updated_at: new Date().toISOString(),
  };
  const { error } = await db
    .from("student_profiles")
    .upsert(row, { onConflict: "student_id" });
  if (error) throw new Error(error.message);
  return { ...merged, updated_at: row.updated_at };
}

// ---------------------------------------------------------------------------
// Check-ins: append-only, timestamped history (plan §5b). Never overwritten.
// ---------------------------------------------------------------------------

function rowToCheckin(r: Record<string, unknown>): Checkin {
  const message = typeof r.message === "string" && r.message ? r.message : undefined;
  return {
    status: r.status as CheckinStatus,
    ...(message ? { message } : {}),
    created_at: String(r.created_at),
  };
}

/**
 * Record one check-in. `status` must be one of the three; `message` is
 * optional free text (trimmed; empty stored as null) capped at 2000 chars.
 * Throws HttpError(400) on bad input so routes surface a clean code.
 */
export async function addCheckin(
  accountId: string,
  status: unknown,
  message?: unknown
): Promise<Checkin> {
  if (
    typeof status !== "string" ||
    !(CHECKIN_STATUSES as readonly string[]).includes(status)
  ) {
    throw new HttpError(400, "bad_status");
  }
  let text: string | null = null;
  if (message !== undefined && message !== null) {
    if (typeof message !== "string") throw new HttpError(400, "bad_message");
    if (message.length > CHECKIN_MESSAGE_MAX) throw new HttpError(400, "message_too_long");
    const trimmed = message.trim();
    text = trimmed.length > 0 ? trimmed : null;
  }

  const db = getServiceClient();
  const { data, error } = await db
    .from("account_checkins")
    .insert({ account_id: accountId, status, message: text })
    .select("status, message, created_at")
    .single();
  if (error) throw new Error(error.message);
  return rowToCheckin(data as Record<string, unknown>);
}

/** The student's check-in history, newest first (default: the last 20). */
export async function listCheckins(
  accountId: string,
  limit = 20
): Promise<Checkin[]> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("account_checkins")
    .select("status, message, created_at")
    .eq("account_id", accountId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => rowToCheckin(r as Record<string, unknown>));
}

/** When the student last checked in (null = never). Powers the /hw nudge. */
export async function lastCheckinAt(accountId: string): Promise<string | null> {
  const recent = await listCheckins(accountId, 1);
  return recent[0]?.created_at ?? null;
}

// ---------------------------------------------------------------------------
// Admin feed (plan §6 — the Overview check-ins feed; UI lands in phase 7, the
// lib function lands here). Latest check-in per student, scope-filtered.
// ---------------------------------------------------------------------------

export interface CheckinFeedRow {
  account_id: string;
  name: string;
  email: string | null;
  section_id: string | null;
  status: CheckinStatus;
  message: string | null;
  created_at: string;
}

interface CheckinJoinRow {
  account_id: string;
  status: string;
  message: string | null;
  created_at: string;
  accounts: {
    name: string | null;
    email: string | null;
    section_id: string | null;
    preview_owner?: string | null;
  } | null;
}

// How far back the feed reads before reducing to latest-per-student. Plenty
// for a term of weekly-ish check-ins across ~150 students.
const FEED_SCAN_LIMIT = 2000;

/**
 * The latest check-in per student (who/status/message/when), newest first,
 * filtered to the admin's scope: the super-admin sees everyone; ps/ya see
 * students in their own sections plus the shared bucket. A student with no
 * section (off-roster) is treated like the shared bucket — visible to all.
 */
export async function latestCheckins(scope: AdminScope): Promise<CheckinFeedRow[]> {
  const sectionIds = await scopedSectionIds(scope); // null = super-admin (all)

  const db = getServiceClient();
  const { data, error } = await db
    .from("account_checkins")
    .select(
      "account_id, status, message, created_at, accounts(name, email, section_id, preview_owner)"
    )
    .order("created_at", { ascending: false })
    .limit(FEED_SCAN_LIMIT);
  if (error) throw new Error(error.message);

  const seen = new Set<string>();
  const out: CheckinFeedRow[] = [];
  for (const raw of (data ?? []) as unknown as CheckinJoinRow[]) {
    if (seen.has(raw.account_id)) continue; // rows are newest-first: first wins
    seen.add(raw.account_id);
    // Preview students check in like real students (the flow is debuggable)
    // but their check-ins never reach the instructor feed.
    if ((raw.accounts?.preview_owner ?? null) !== null) continue;
    const sectionId = raw.accounts?.section_id ?? null;
    if (sectionIds !== null && sectionId !== null && !sectionIds.includes(sectionId)) {
      continue;
    }
    out.push({
      account_id: raw.account_id,
      name: raw.accounts?.name ?? raw.account_id,
      email: raw.accounts?.email ?? null,
      section_id: sectionId,
      status: raw.status as CheckinStatus,
      message: raw.message ?? null,
      created_at: raw.created_at,
    });
  }
  return out;
}
