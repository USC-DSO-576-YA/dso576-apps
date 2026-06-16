import { getServiceClient } from "./supabase";
import { generateCode } from "./codes";
import { isAnswered } from "./answered";
import { getWeekByNumber } from "./attempt";

// Admin-side DB helpers: add students, mint codes, compute completion. These
// mirror the offline seed scripts (PRD §12).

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

/** Generate one unique code per student for the week. Idempotent per (student, week). */
export async function generateCodesForWeek(
  weekNumber: number,
  studentIds: string[]
): Promise<{ student_id: string; code: string }[]> {
  const db = getServiceClient();
  const week = await getWeekByNumber(weekNumber);
  if (!week) throw new Error(`week ${weekNumber} not found`);

  const out: { student_id: string; code: string }[] = [];
  for (const studentId of studentIds) {
    // Reuse an existing code for this (student, week) if present.
    const { data: existing } = await db
      .from("access_codes")
      .select("code")
      .eq("student_id", studentId)
      .eq("week_id", week.id)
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
        .insert({ student_id: studentId, week_id: week.id, code });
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

export async function getWeekProgress(weekNumber: number): Promise<ProgressRow[]> {
  const db = getServiceClient();
  const week = await getWeekByNumber(weekNumber);
  if (!week) return [];

  const { data: codes, error } = await db
    .from("access_codes")
    .select("id, code, student_id, students(name, email)")
    .eq("week_id", week.id);
  if (error) throw error;

  const rows: ProgressRow[] = [];
  for (const c of codes ?? []) {
    const student = (c as unknown as { students: { name: string; email: string } | null }).students;
    const base = {
      student_id: c.student_id as string,
      name: student?.name ?? "(unknown)",
      email: student?.email ?? "",
      code: c.code as string,
      required_count: week.required_count,
    };

    const { data: attempt } = await db
      .from("attempts")
      .select("id, is_submitted")
      .eq("access_code_id", c.id)
      .maybeSingle();

    if (!attempt) {
      rows.push({ ...base, answered: 0, is_submitted: false });
      continue;
    }

    const { data: aq } = await db
      .from("attempt_questions")
      .select("question_id, is_practice, questions(type)")
      .eq("attempt_id", attempt.id)
      .eq("is_practice", false);

    const { data: resp } = await db
      .from("responses")
      .select("question_id, answer_text, selected_choice")
      .eq("attempt_id", attempt.id);
    const respByQ = new Map((resp ?? []).map((r) => [r.question_id as string, r]));

    let answered = 0;
    for (const row of aq ?? []) {
      const q = (row as unknown as {
        questions: { type: "short_answer" | "mcq" } | null;
      }).questions;
      if (!q) continue; // defensive: skip rows with a missing join
      if (isAnswered(q.type, respByQ.get(row.question_id as string) as never)) answered++;
    }

    rows.push({
      ...base,
      answered,
      is_submitted: (attempt.is_submitted as boolean) ?? false,
    });
  }

  rows.sort((a, b) => a.name.localeCompare(b.name));
  return rows;
}
