import { getServiceClient } from "./supabase";
import { generateCode } from "./codes";
import { isAnswered } from "./answered";
import { getModuleBySlug } from "./attempt";

// Admin-side DB helpers: add students, mint codes, compute completion. These
// mirror the offline seed scripts (PRD §12). A module is identified by its slug.

export async function addStudent(
  name: string,
  email: string
): Promise<{ id: string; name: string; email: string }> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("students")
    .upsert({ name, email }, { onConflict: "email" })
    .select("id, name, email")
    .single();
  if (error) throw error;
  return data as { id: string; name: string; email: string };
}

/** List the full roster (admin-only). Used to populate the code-generation UI. */
export async function listStudents(): Promise<
  { id: string; name: string; email: string }[]
> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("students")
    .select("id, name, email")
    .order("name", { ascending: true });
  if (error) throw error;
  return (data ?? []) as { id: string; name: string; email: string }[];
}

/** Generate one unique code per student for the module. Idempotent per (student, module). */
export async function generateCodesForModule(
  slug: string,
  studentIds: string[]
): Promise<{ student_id: string; code: string }[]> {
  const db = getServiceClient();
  const mod = await getModuleBySlug(slug);
  if (!mod) throw new Error(`module '${slug}' not found`);

  const out: { student_id: string; code: string }[] = [];
  for (const studentId of studentIds) {
    // Reuse an existing code for this (student, module) if present.
    const { data: existing } = await db
      .from("access_codes")
      .select("code")
      .eq("student_id", studentId)
      .eq("module_id", mod.id)
      .maybeSingle();
    if (existing) {
      out.push({ student_id: studentId, code: existing.code as string });
      continue;
    }

    let inserted = false;
    for (let attempt = 0; attempt < 10 && !inserted; attempt++) {
      const code = generateCode();
      const { error } = await db
        .from("access_codes")
        .insert({ student_id: studentId, module_id: mod.id, code });
      if (!error) {
        out.push({ student_id: studentId, code });
        inserted = true;
      } else if (!`${error.message}`.toLowerCase().includes("duplicate")) {
        throw error;
      }
    }
    if (!inserted) throw new Error("could not mint a unique code after retries");
  }
  return out;
}

export interface ProgressRow {
  student_id: string;
  name: string;
  email: string;
  code: string;
  answered: number;
  required_count: number;
  is_submitted: boolean;
}

export async function getModuleProgress(slug: string): Promise<ProgressRow[]> {
  const db = getServiceClient();
  const mod = await getModuleBySlug(slug);
  if (!mod) return [];

  const { data: codes, error } = await db
    .from("access_codes")
    .select("id, code, student_id, students(name, email)")
    .eq("module_id", mod.id);
  if (error) throw error;

  const codeList = codes ?? [];
  const codeIds = codeList.map((c) => c.id as string);

  // Bulk-fetch attempts for all codes (avoids an N+1 per code).
  const attemptByCode = new Map<string, { id: string; is_submitted: boolean }>();
  if (codeIds.length > 0) {
    const { data: attempts, error: aErr } = await db
      .from("attempts")
      .select("id, access_code_id, is_submitted")
      .in("access_code_id", codeIds);
    if (aErr) throw aErr;
    for (const a of attempts ?? []) {
      attemptByCode.set(a.access_code_id as string, {
        id: a.id as string,
        is_submitted: (a.is_submitted as boolean) ?? false,
      });
    }
  }

  const attemptIds = Array.from(attemptByCode.values()).map((a) => a.id);

  // Bulk-fetch the graded attempt_questions for all attempts, grouped by attempt.
  const aqByAttempt = new Map<
    string,
    { question_id: string; type: "short_answer" | "mcq" }[]
  >();
  if (attemptIds.length > 0) {
    const { data: aqs, error: aqErr } = await db
      .from("attempt_questions")
      .select("attempt_id, question_id, is_practice, questions(type)")
      .in("attempt_id", attemptIds)
      .eq("is_practice", false);
    if (aqErr) throw aqErr;
    for (const row of aqs ?? []) {
      const q = (row as unknown as {
        questions: { type: "short_answer" | "mcq" } | null;
      }).questions;
      if (!q) continue; // defensive: skip rows with a missing join
      const aid = (row as { attempt_id: string }).attempt_id;
      const list = aqByAttempt.get(aid) ?? [];
      list.push({ question_id: row.question_id as string, type: q.type });
      aqByAttempt.set(aid, list);
    }
  }

  // Bulk-fetch responses for all attempts, keyed by attempt_id + question_id.
  const respByAttemptQ = new Map<
    string,
    { answer_text: string | null; selected_choice: string | null }
  >();
  if (attemptIds.length > 0) {
    const { data: resps, error: rErr } = await db
      .from("responses")
      .select("attempt_id, question_id, answer_text, selected_choice")
      .in("attempt_id", attemptIds);
    if (rErr) throw rErr;
    for (const r of resps ?? []) {
      respByAttemptQ.set(
        `${r.attempt_id as string}:${r.question_id as string}`,
        {
          answer_text: (r.answer_text as string | null) ?? null,
          selected_choice: (r.selected_choice as string | null) ?? null,
        }
      );
    }
  }

  const rows: ProgressRow[] = [];
  for (const c of codeList) {
    const student = (c as unknown as { students: { name: string; email: string } | null }).students;
    const base = {
      student_id: c.student_id as string,
      name: student?.name ?? "(unknown)",
      email: student?.email ?? "",
      code: c.code as string,
      required_count: mod.required_count,
    };

    const attempt = attemptByCode.get(c.id as string);
    if (!attempt) {
      rows.push({ ...base, answered: 0, is_submitted: false });
      continue;
    }

    let answered = 0;
    for (const aq of aqByAttempt.get(attempt.id) ?? []) {
      const resp = respByAttemptQ.get(`${attempt.id}:${aq.question_id}`);
      if (isAnswered(aq.type, resp as never)) answered++;
    }

    rows.push({
      ...base,
      answered,
      is_submitted: attempt.is_submitted,
    });
  }

  rows.sort((a, b) => a.name.localeCompare(b.name));
  return rows;
}
