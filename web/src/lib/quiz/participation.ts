import { getServiceClient } from "../db";
import { chunk, fetchAllRows } from "../core/chunk";
import { requiredTotal } from "./samples";

// Quiz participation reads for the admin Roster tab (plan §6, DECIDED: two
// plain sortable columns, NO composite score). The quiz column is
//
//   committed items on the CURRENT quiz (the student's section's
//   current_module_id), shown against the module's required_total — R =
//   min(S × expected_samples, pool) from lib/quiz/samples.ts
//   (SAMPLE_QUIZZES_PLAN.md, "Client contract")
//
// Ported from the old course_website lib/adminRoster.ts loadQuizParticipation
// (the sanctioned cross-area read pattern), keyed by module_id so each
// section's own current quiz resolves per student. Pure grouping is exported
// for DB-free unit tests. Quiz-area-pure: the roster route composes this with
// class + me reads (dossier pattern).

export interface SectionQuizInfo {
  module_id: string;
  quiz_number: number;
  /** R — the roster's "committed vs required" denominator. */
  required_total: number;
}

/** Each section's current quiz module (id + number + required R), null if
 *  unset. R needs each module's pool size, read here with ONE grouped
 *  question count across the current modules. */
export async function currentModuleBySection(): Promise<Map<string, SectionQuizInfo | null>> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("sections")
    .select("id, modules(id, quiz_number, required_count, expected_samples, sample_size_override)");
  if (error) throw new Error(error.message);
  type ModuleJoin = {
    id: string;
    quiz_number: number;
    required_count: number;
    expected_samples: number;
    sample_size_override: number | null;
  };
  const rows = (data ?? []) as unknown as { id: string; modules: ModuleJoin | null }[];

  // Pool size per current module — one paginated read (fetchAllRows: the
  // PostgREST 1000-row cap would silently shrink R on big banks), counted
  // per module_id in memory. ACTIVE rows only (202617): retired questions
  // are out of the dealable pool, so they must not inflate R.
  const moduleIds = [...new Set(rows.filter((r) => r.modules).map((r) => r.modules!.id))];
  const poolSize = new Map<string, number>();
  if (moduleIds.length > 0) {
    const questions = await fetchAllRows((from, to) =>
      db
        .from("questions")
        .select("id, module_id")
        .in("module_id", moduleIds)
        .is("retired_on", null)
        .order("id", { ascending: true })
        .range(from, to)
    );
    for (const q of questions) {
      const moduleId = String((q as { module_id: unknown }).module_id);
      poolSize.set(moduleId, (poolSize.get(moduleId) ?? 0) + 1);
    }
  }

  const out = new Map<string, SectionQuizInfo | null>();
  for (const rec of rows) {
    out.set(
      rec.id,
      rec.modules
        ? {
            module_id: rec.modules.id,
            quiz_number: rec.modules.quiz_number,
            required_total: requiredTotal(rec.modules, poolSize.get(rec.modules.id) ?? 0),
          }
        : null
    );
  }
  return out;
}

/** Pure: committed-item counts → account_id → (module_id → count). */
export function groupCommittedByModule(
  attempts: { id: string; account_id: string; module_id: string }[],
  committedItems: { attempt_id: string }[]
): Map<string, Map<string, number>> {
  const attemptById = new Map(attempts.map((a) => [a.id, a]));
  const out = new Map<string, Map<string, number>>();
  for (const it of committedItems) {
    const a = attemptById.get(it.attempt_id);
    if (!a) continue;
    const per = out.get(a.account_id) ?? new Map<string, number>();
    per.set(a.module_id, (per.get(a.module_id) ?? 0) + 1);
    out.set(a.account_id, per);
  }
  return out;
}

const IN_CHUNK = 200;

/**
 * DB-backed committed counts for a set of students, across ALL modules
 * (account_id → module_id → committed count). The roster route picks each
 * student's section's current module out of this.
 */
export async function committedByAccountModule(
  accountIds: string[]
): Promise<Map<string, Map<string, number>>> {
  if (accountIds.length === 0) return new Map();
  const db = getServiceClient();

  // Every read below is a .range() pagination loop (core/chunk fetchAllRows):
  // PostgREST caps un-ranged selects at 1000 rows, and a chunk of 200 students
  // can easily own more attempt/committed-item rows than that — silent
  // truncation here would under-count committed work (grading data).
  const attempts: { id: string; account_id: string; module_id: string }[] = [];
  for (const ids of chunk(accountIds, IN_CHUNK)) {
    const rows = await fetchAllRows((from, to) =>
      db
        .from("attempts")
        .select("id, account_id, module_id, accounts(preview_owner)")
        .in("account_id", ids)
        .order("id", { ascending: true })
        .range(from, to)
    );
    for (const a of rows) {
      const rec = a as Record<string, unknown>;
      // PREVIEW-student attempts count nowhere. The roster already excludes
      // preview ids from `accountIds`; this join-side guard keeps the column
      // honest even if a caller passes a preview id directly.
      const student = rec.accounts as { preview_owner?: unknown } | null;
      if ((student?.preview_owner ?? null) !== null) continue;
      attempts.push({
        id: String(rec.id),
        account_id: String(rec.account_id),
        module_id: String(rec.module_id),
      });
    }
  }
  if (attempts.length === 0) return new Map();

  const items: { attempt_id: string }[] = [];
  for (const ids of chunk(attempts.map((a) => a.id), IN_CHUNK)) {
    // `id` is selected as the dedupe key (fetchAllRows guards against page
    // boundaries shifting under concurrent commits — double-counted items).
    const rows = await fetchAllRows((from, to) =>
      db
        .from("attempt_items")
        .select("id, attempt_id")
        .in("attempt_id", ids)
        .eq("is_committed", true)
        .order("id", { ascending: true })
        .range(from, to)
    );
    for (const it of rows) {
      items.push({ attempt_id: String((it as { attempt_id: unknown }).attempt_id) });
    }
  }

  return groupCommittedByModule(attempts, items);
}
