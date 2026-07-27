import { getServiceClient } from "../db";
import { chunk, fetchAllRows } from "../core/chunk";

// In-class participation reads for the admin Accounts tab (plan §4.5, two plain
// sortable columns, NO composite score). The in-class column is
//
//   submissions ÷ sessions held for the account's section (whole term)
//
// with two de-identification refinements:
//   - WARM-UP sessions (icw_sessions.is_warmup) are excluded from BOTH sides —
//     the held count AND the submission count (plan §2.2.3). Session 1 runs as
//     a warm-up so codeless students aren't penalized.
//   - LATE-ENROLLEE FAIRNESS (plan §2.4): the denominator counts only sessions
//     held on/after the account's `created_on` (opened_at::date >= created_on),
//     so a week-3 add isn't measured against sessions before they existed.
//
// Pure grouping/math is exported separately so the column math unit-tests
// without a DB. This module stays class-area-pure (imports core/foundations
// only); the Accounts route composes it with quiz + me reads.

/** One session's participation-relevant metadata. */
export interface SessionMeta {
  section_id: string;
  opened_on: string; // Pacific DATE ("YYYY-MM-DD") from opened_at
  is_warmup: boolean;
}

export interface ClassParticipation {
  /** All non-warmup sessions (section + opened date) — held is per-account. */
  sessions: SessionMeta[];
  /** account_id → (section_id → non-warmup submission count). */
  submitted_by_account: Map<string, Map<string, number>>;
}

/**
 * Pure: sessions HELD for an account = non-warmup sessions in their section,
 * held on/after their `created_on` (late-enrollee fairness). A null section or
 * null created_on: null section → 0; null created_on → count all (no filter).
 */
export function countHeldForAccount(
  sessions: SessionMeta[],
  sectionId: string | null,
  createdOn: string | null
): number {
  if (!sectionId) return 0;
  let n = 0;
  for (const s of sessions) {
    if (s.is_warmup) continue;
    if (s.section_id !== sectionId) continue;
    if (createdOn && s.opened_on < createdOn) continue;
    n++;
  }
  return n;
}

/** Pure: group non-warmup submissions per account per session-section. */
export function groupSubmissionsByAccount(
  rows: { account_id: string; section_id: string | null; is_warmup: boolean }[]
): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>();
  for (const r of rows) {
    if (r.is_warmup) continue; // warm-up submissions count nowhere
    if (!r.section_id) continue; // dangling session (shouldn't happen — FK)
    const per = out.get(r.account_id) ?? new Map<string, number>();
    per.set(r.section_id, (per.get(r.section_id) ?? 0) + 1);
    out.set(r.account_id, per);
  }
  return out;
}

/**
 * Pure: the in-class rate. ZERO-SESSIONS GUARD: a section that has held no
 * (countable) sessions for this account yet has NO rate — null, never NaN/∞ —
 * and the UI shows "—" instead of punishing the student with 0%.
 */
export function inClassRate(submitted: number, held: number): number | null {
  if (!Number.isFinite(held) || held <= 0) return null;
  return submitted / held;
}

/** opened_at ISO → Pacific DATE ("YYYY-MM-DD"). */
function openedOnPacific(openedAt: string): string {
  const t = Date.parse(openedAt);
  if (Number.isNaN(t)) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(t));
}

const IN_CHUNK = 200;

/**
 * DB-backed load for a set of accounts: every session's section + opened date +
 * warm-up flag (held is computed per-account in the pure fn above) plus each
 * account's non-warmup submission counts per section.
 */
export async function loadClassParticipation(
  accountIds: string[]
): Promise<ClassParticipation> {
  const db = getServiceClient();

  // Paginated reads (core/chunk fetchAllRows): PostgREST caps un-ranged selects
  // at 1000 rows; `id` is the dedupe key against page-boundary shifts.
  const sessionRows = await fetchAllRows((from, to) =>
    db
      .from("icw_sessions")
      .select("id, section_id, opened_at, is_warmup")
      .order("id", { ascending: true })
      .range(from, to)
  );
  const sessions: SessionMeta[] = sessionRows.map((r) => {
    const rec = r as Record<string, unknown>;
    return {
      section_id: String(rec.section_id),
      opened_on: openedOnPacific(String(rec.opened_at)),
      is_warmup: Boolean(rec.is_warmup),
    };
  });

  let submitted_by_account = new Map<string, Map<string, number>>();
  if (accountIds.length > 0) {
    const subs: unknown[] = [];
    for (const ids of chunk(accountIds, IN_CHUNK)) {
      const rows = await fetchAllRows((from, to) =>
        db
          .from("icw_submissions")
          .select(
            "id, account_id, icw_sessions(section_id, is_warmup), accounts(preview_owner)"
          )
          .in("account_id", ids)
          .order("id", { ascending: true })
          .range(from, to)
      );
      subs.push(...rows);
    }
    submitted_by_account = groupSubmissionsByAccount(
      subs
        // PREVIEW-account submissions count nowhere (join-side guard).
        .filter((r) => {
          const student = (r as Record<string, unknown>).accounts as
            | { preview_owner?: unknown }
            | null;
          return (student?.preview_owner ?? null) === null;
        })
        .map((r) => {
          const rec = r as Record<string, unknown>;
          const sess = rec.icw_sessions as
            | { section_id?: unknown; is_warmup?: unknown }
            | null;
          return {
            account_id: String(rec.account_id),
            section_id: sess?.section_id ? String(sess.section_id) : null,
            is_warmup: Boolean(sess?.is_warmup),
          };
        })
    );
  }

  return { sessions, submitted_by_account };
}
