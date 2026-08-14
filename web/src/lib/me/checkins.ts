import { getServiceClient } from "../db";
import { HttpError } from "../http";
import { scopedSectionIds, type AdminScope } from "../core/sections";

// me/checkins.ts (FERPA de-identification plan §2.5/§4.3) — student check-ins,
// and ONLY those. The in-app profile survey (preferred_name/background/…) is
// DELETED — that info now lives in the out-of-app Pre-Course Survey — so the old
// me/profile.ts is gone and this module owns the check-in read/write path.
//
// Schema (migration 202614): account_checkins has a bigserial `id` and a
// Pacific `created_on` DATE (no time-of-day, plan §2.5). History orders by
// `id desc` (the PK index serves the recent feed); dates only are ever shown.
//
// The office-hours dossier deliberately does NOT live here: it composes quiz +
// class reads too, and feature areas must never import each other (the layer
// guard in lib/layers.test.ts). That cross-area assembly happens in the ROUTE
// layer (src/app/api/admin/account/[id]/route.ts).

import { CHECKIN_STATUSES, CHECKIN_MESSAGE_MAX, type CheckinStatus } from "./limits";

export { CHECKIN_STATUSES, CHECKIN_MESSAGE_MAX };
export type { CheckinStatus };

export interface Checkin {
  id: number; // bigserial PK (dossier per-row redact keys on it)
  status: CheckinStatus;
  message?: string;
  created_on: string; // Pacific DATE ("YYYY-MM-DD") — no time-of-day
}

function rowToCheckin(r: Record<string, unknown>): Checkin {
  const message = typeof r.message === "string" && r.message ? r.message : undefined;
  return {
    id: Number(r.id),
    status: r.status as CheckinStatus,
    ...(message ? { message } : {}),
    created_on: String(r.created_on),
  };
}

/**
 * Record one check-in. `status` must be one of the three; `message` is
 * optional free text (trimmed; empty stored as null) capped at 2000 chars.
 * `created_on` defaults to the Pacific date server-side. Throws HttpError(400)
 * on bad input so routes surface a clean code.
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
    .select("id, status, message, created_on")
    .single();
  if (error) throw new Error(error.message);
  return rowToCheckin(data as Record<string, unknown>);
}

/**
 * The student's check-in history, newest first — ordered by the bigserial `id`
 * (not a timestamp; there is none). Default: the last 20.
 */
export async function listCheckins(accountId: string, limit = 20): Promise<Checkin[]> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("account_checkins")
    .select("id, status, message, created_on")
    .eq("account_id", accountId)
    .order("id", { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => rowToCheckin(r as Record<string, unknown>));
}

/** The date of the student's last check-in (null = never). Powers the /hw nudge. */
export async function lastCheckinOn(accountId: string): Promise<string | null> {
  const recent = await listCheckins(accountId, 1);
  return recent[0]?.created_on ?? null;
}

// ---------------------------------------------------------------------------
// Admin feed (the Overview check-ins feed + the roster latest-check-in column).
// Latest check-in per account, scope-filtered.
// ---------------------------------------------------------------------------

export interface CheckinFeedRow {
  account_id: string;
  handle: string;
  section_id: string | null;
  status: CheckinStatus;
  message: string | null;
  created_on: string; // Pacific DATE ("YYYY-MM-DD")
}

interface CheckinJoinRow {
  account_id: string;
  status: string;
  message: string | null;
  created_on: string;
  accounts: {
    handle: string | null;
    section_id: string | null;
    preview_owner?: string | null;
  } | null;
}

// How far back the feed reads before reducing to latest-per-account. Plenty
// for a term of weekly-ish check-ins across the cohort.
const FEED_SCAN_LIMIT = 2000;

/**
 * The latest check-in per account (who/status/message/when), newest first,
 * filtered to the admin's scope: the super-admin sees everyone; ps/ya see
 * accounts in their own sections plus the shared bucket. An account with no
 * section is treated like the shared bucket — visible to all. Ordered by
 * `id desc` (bigserial; no timestamp).
 */
export async function latestCheckins(scope: AdminScope): Promise<CheckinFeedRow[]> {
  const sectionIds = await scopedSectionIds(scope); // null = super-admin (all)

  const db = getServiceClient();
  const { data, error } = await db
    .from("account_checkins")
    .select(
      "account_id, status, message, created_on, accounts(handle, section_id, preview_owner)"
    )
    .order("id", { ascending: false })
    .limit(FEED_SCAN_LIMIT);
  if (error) throw new Error(error.message);

  const seen = new Set<string>();
  const out: CheckinFeedRow[] = [];
  for (const raw of (data ?? []) as unknown as CheckinJoinRow[]) {
    if (seen.has(raw.account_id)) continue; // rows are newest-first: first wins
    seen.add(raw.account_id);
    // Preview accounts check in like real students (the flow is debuggable)
    // but their check-ins never reach the instructor feed.
    if ((raw.accounts?.preview_owner ?? null) !== null) continue;
    const sectionId = raw.accounts?.section_id ?? null;
    if (sectionIds !== null && sectionId !== null && !sectionIds.includes(sectionId)) {
      continue;
    }
    out.push({
      account_id: raw.account_id,
      handle: raw.accounts?.handle ?? raw.account_id,
      section_id: sectionId,
      status: raw.status as CheckinStatus,
      message: raw.message ?? null,
      created_on: raw.created_on,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// PII scrub (FERPA remediation, plan §2.4): redact = content-clear, never
// row-delete — blank the check-in `message` while keeping the row + status, so
// redaction never costs the student participation credit. Dossier per-row
// action; the ROUTE layer scope-checks the owning account first.
// ---------------------------------------------------------------------------

/** Clear one check-in's free-text message (keeps the row + status). */
export async function redactCheckin(checkinId: number | string): Promise<void> {
  const db = getServiceClient();
  const { error } = await db
    .from("account_checkins")
    .update({ message: null })
    .eq("id", checkinId);
  if (error) throw new Error(error.message);
}

/** Which account owns a check-in (route-layer scope check before redacting). */
export async function accountForCheckin(
  checkinId: number | string
): Promise<string | null> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("account_checkins")
    .select("account_id")
    .eq("id", checkinId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as { account_id?: string } | null)?.account_id ?? null;
}
