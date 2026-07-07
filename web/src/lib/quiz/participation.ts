import { getServiceClient } from "../db";
import { chunk, fetchAllRows } from "../core/chunk";

// Quiz participation reads for the admin Roster tab (plan §6, DECIDED: two
// plain sortable columns, NO composite score). The quiz column is
//
//   committed items on the CURRENT quiz (the student's section's
//   current_module_id), shown against the module's required_count
//
// Ported from the old course_website lib/adminRoster.ts loadQuizParticipation
// (the sanctioned cross-area read pattern), keyed by module_id so each
// section's own current quiz resolves per student. Pure grouping is exported
// for DB-free unit tests. Quiz-area-pure: the roster route composes this with
// class + me reads (dossier pattern).

export interface SectionQuizInfo {
  module_id: string;
  quiz_number: number;
  required_count: number;
}

/** Each section's current quiz module (id + number + required), null if unset. */
export async function currentModuleBySection(): Promise<Map<string, SectionQuizInfo | null>> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("sections")
    .select("id, modules(id, quiz_number, required_count)");
  if (error) throw new Error(error.message);
  const out = new Map<string, SectionQuizInfo | null>();
  for (const s of data ?? []) {
    const rec = s as unknown as {
      id: string;
      modules: { id: string; quiz_number: number; required_count: number } | null;
    };
    out.set(
      rec.id,
      rec.modules
        ? {
            module_id: rec.modules.id,
            quiz_number: rec.modules.quiz_number,
            required_count: rec.modules.required_count,
          }
        : null
    );
  }
  return out;
}

/** Pure: committed-item counts → student_id → (module_id → count). */
export function groupCommittedByModule(
  attempts: { id: string; student_id: string; module_id: string }[],
  committedItems: { attempt_id: string }[]
): Map<string, Map<string, number>> {
  const attemptById = new Map(attempts.map((a) => [a.id, a]));
  const out = new Map<string, Map<string, number>>();
  for (const it of committedItems) {
    const a = attemptById.get(it.attempt_id);
    if (!a) continue;
    const per = out.get(a.student_id) ?? new Map<string, number>();
    per.set(a.module_id, (per.get(a.module_id) ?? 0) + 1);
    out.set(a.student_id, per);
  }
  return out;
}

const IN_CHUNK = 200;

/**
 * DB-backed committed counts for a set of students, across ALL modules
 * (student_id → module_id → committed count). The roster route picks each
 * student's section's current module out of this.
 */
export async function committedByStudentModule(
  studentIds: string[]
): Promise<Map<string, Map<string, number>>> {
  if (studentIds.length === 0) return new Map();
  const db = getServiceClient();

  // Every read below is a .range() pagination loop (core/chunk fetchAllRows):
  // PostgREST caps un-ranged selects at 1000 rows, and a chunk of 200 students
  // can easily own more attempt/committed-item rows than that — silent
  // truncation here would under-count committed work (grading data).
  const attempts: { id: string; student_id: string; module_id: string }[] = [];
  for (const ids of chunk(studentIds, IN_CHUNK)) {
    const rows = await fetchAllRows((from, to) =>
      db
        .from("attempts")
        .select("id, student_id, module_id, students(preview_owner)")
        .in("student_id", ids)
        .order("id", { ascending: true })
        .range(from, to)
    );
    for (const a of rows) {
      const rec = a as Record<string, unknown>;
      // PREVIEW-student attempts count nowhere. The roster already excludes
      // preview ids from `studentIds`; this join-side guard keeps the column
      // honest even if a caller passes a preview id directly.
      const student = rec.students as { preview_owner?: unknown } | null;
      if ((student?.preview_owner ?? null) !== null) continue;
      attempts.push({
        id: String(rec.id),
        student_id: String(rec.student_id),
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
