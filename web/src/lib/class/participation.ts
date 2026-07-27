import { getServiceClient } from "../db";
import { chunk, fetchAllRows } from "../core/chunk";

// In-class participation reads for the admin Roster tab (plan §6, DECIDED:
// two plain sortable columns, NO composite score). The in-class column is
//
//   submissions ÷ sessions held for the student's section (whole term)
//
// "Held" = every session ever opened for the section (a currently-live one
// counts — it was held). "Submissions" = the student's icw_submissions rows
// whose SESSION belongs to that section (one per session by unique key), so a
// student moved between sections is measured against their current section.
// Formula documented in docs/ANALYTICS.md (phase 8).
//
// Pure grouping/math is exported separately so the column math unit-tests
// without a DB. This module stays class-area-pure (imports core/foundations
// only); the roster route composes it with quiz + me reads.

export interface ClassParticipation {
  /** section_id → sessions held (whole term). */
  held_by_section: Map<string, number>;
  /** account_id → (section_id → submission count). */
  submitted_by_account: Map<string, Map<string, number>>;
}

/** Pure: count rows per section. */
export function countHeldBySection(rows: { section_id: string }[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) out.set(r.section_id, (out.get(r.section_id) ?? 0) + 1);
  return out;
}

/** Pure: group submissions per student per session-section. */
export function groupSubmissionsByAccount(
  rows: { account_id: string; section_id: string | null }[]
): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>();
  for (const r of rows) {
    if (!r.section_id) continue; // dangling session (shouldn't happen — FK)
    const per = out.get(r.account_id) ?? new Map<string, number>();
    per.set(r.section_id, (per.get(r.section_id) ?? 0) + 1);
    out.set(r.account_id, per);
  }
  return out;
}

/**
 * Pure: the in-class rate. ZERO-SESSIONS GUARD: a section that has held no
 * sessions yet (term start, debug section) has NO rate — null, never NaN/∞ —
 * and the UI shows "—" instead of punishing the student with 0%.
 */
export function inClassRate(submitted: number, held: number): number | null {
  if (!Number.isFinite(held) || held <= 0) return null;
  return submitted / held;
}

const IN_CHUNK = 200;

/**
 * DB-backed load for a set of students: whole-term session counts per section
 * plus each student's submission counts per section.
 */
export async function loadClassParticipation(
  accountIds: string[]
): Promise<ClassParticipation> {
  const db = getServiceClient();

  // Paginated reads (core/chunk fetchAllRows): PostgREST caps un-ranged
  // selects at 1000 rows — a term's worth of sessions × students would
  // silently truncate and under-count participation (grading data). `id` is
  // selected as the dedupe key: a session opened mid-drain shifts the page
  // boundaries, and without the key guard a row could be double-counted
  // (9/8-sessions style overcounts).
  const sessions = await fetchAllRows((from, to) =>
    db.from("icw_sessions").select("id, section_id").order("id", { ascending: true }).range(from, to)
  );
  const held_by_section = countHeldBySection(
    sessions.map((r) => ({ section_id: String((r as { section_id: unknown }).section_id) }))
  );

  let submitted_by_account = new Map<string, Map<string, number>>();
  if (accountIds.length > 0) {
    // Chunk the .in() input (long id lists overflow URL limits) AND paginate
    // each chunk's join read.
    const subs: unknown[] = [];
    for (const ids of chunk(accountIds, IN_CHUNK)) {
      const rows = await fetchAllRows((from, to) =>
        db
          .from("icw_submissions")
          .select("id, account_id, icw_sessions(section_id), accounts(preview_owner)")
          .in("account_id", ids)
          .order("id", { ascending: true })
          .range(from, to)
      );
      subs.push(...rows);
    }
    submitted_by_account = groupSubmissionsByAccount(
      subs
        // PREVIEW-student submissions count nowhere. The roster already
        // excludes preview ids from `accountIds`; this join-side guard keeps
        // the rate honest even if a caller passes a preview id directly.
        .filter((r) => {
          const student = (r as Record<string, unknown>).accounts as
            | { preview_owner?: unknown }
            | null;
          return (student?.preview_owner ?? null) === null;
        })
        .map((r) => {
          const rec = r as Record<string, unknown>;
          const sess = rec.icw_sessions as { section_id?: unknown } | null;
          return {
            account_id: String(rec.account_id),
            section_id: sess?.section_id ? String(sess.section_id) : null,
          };
        })
    );
  }

  return { held_by_section, submitted_by_account };
}
