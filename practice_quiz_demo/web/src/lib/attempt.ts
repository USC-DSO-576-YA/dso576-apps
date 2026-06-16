import { getServiceClient } from "./supabase";
import { selectQuestions, randomPermutation } from "./selection";
import { toClientQuestion } from "./strip";
import { isAnswered } from "./answered";
import type {
  BlueprintSlot,
  ClientQuestion,
  ClientResponse,
  QuestionMeta,
  WeekTiming,
} from "./types";

// DB-bound orchestration: code validation, attempt creation + persisted
// stratified selection, state assembly, response upsert, submit, practice-more.
// All reads list only client-safe columns; instructor-only fields never appear
// in any select used by a student-facing route.

export interface WeekRow {
  id: string;
  week_number: number;
  label: string;
  blueprint: BlueprintSlot[];
  required_count: number;
  open_at: string | null;
  due_at: string | null;
}

export async function getWeekByNumber(weekNumber: number): Promise<WeekRow | null> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("weeks")
    .select("id, week_number, label, blueprint, required_count, open_at, due_at")
    .eq("week_number", weekNumber)
    .maybeSingle();
  if (error) throw error;
  return (data as WeekRow) ?? null;
}

export async function getWeekById(weekId: string): Promise<WeekRow | null> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("weeks")
    .select("id, week_number, label, blueprint, required_count, open_at, due_at")
    .eq("id", weekId)
    .maybeSingle();
  if (error) throw error;
  return (data as WeekRow) ?? null;
}

export function isBeforeOpen(week: WeekRow, now = new Date()): boolean {
  return !!week.open_at && now < new Date(week.open_at);
}

export function isAfterDue(week: WeekRow, now = new Date()): boolean {
  return !!week.due_at && now > new Date(week.due_at);
}

export interface CodeValidation {
  ok: boolean;
  reason?: "invalid_code" | "wrong_week";
  access_code_id?: string;
}

/** Validate a code against a specific week. */
export async function validateCode(
  weekId: string,
  code: string
): Promise<CodeValidation> {
  const db = getServiceClient();
  const trimmed = code.trim().toUpperCase();
  if (!trimmed) return { ok: false, reason: "invalid_code" };

  const { data, error } = await db
    .from("access_codes")
    .select("id, week_id")
    .eq("code", trimmed)
    .maybeSingle();
  if (error) throw error;
  if (!data) return { ok: false, reason: "invalid_code" };
  if (data.week_id !== weekId) return { ok: false, reason: "wrong_week" };
  return { ok: true, access_code_id: data.id as string };
}

export interface AttemptRow {
  id: string;
  access_code_id: string;
  is_submitted: boolean;
  submitted_at: string | null;
}

/** Resolve {attempt, week} from a verified session payload, or null. */
export async function resolveSession(session: {
  access_code_id: string;
  week_id: string;
}): Promise<{ attempt: AttemptRow; week: WeekRow } | null> {
  const week = await getWeekById(session.week_id);
  if (!week) return null;
  const attempt = await getAttemptByCode(session.access_code_id);
  if (!attempt) return null;
  return { attempt, week };
}

/** Student name + email for the access code on a session (for download/header). */
export async function getStudentForCode(
  accessCodeId: string
): Promise<{ name: string; email: string } | null> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("access_codes")
    .select("students(name, email)")
    .eq("id", accessCodeId)
    .maybeSingle();
  if (error) throw error;
  const s = (data as unknown as { students: { name: string; email: string } } | null)?.students;
  return s ?? null;
}

async function getAttemptByCode(accessCodeId: string): Promise<AttemptRow | null> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("attempts")
    .select("id, access_code_id, is_submitted, submitted_at")
    .eq("access_code_id", accessCodeId)
    .maybeSingle();
  if (error) throw error;
  return (data as AttemptRow) ?? null;
}

/**
 * Ensure an attempt exists for this access code, running the stratified
 * selection ONCE on first creation and persisting it to attempt_questions
 * (which is the source of stability on every later reload).
 */
export async function ensureAttempt(
  accessCodeId: string,
  week: WeekRow
): Promise<AttemptRow> {
  const db = getServiceClient();

  let attempt = await getAttemptByCode(accessCodeId);
  if (!attempt) {
    // Insert; if a concurrent request beat us, the unique constraint will fire
    // and we fall back to re-reading the existing row.
    const { data, error } = await db
      .from("attempts")
      .insert({ access_code_id: accessCodeId })
      .select("id, access_code_id, is_submitted, submitted_at")
      .maybeSingle();
    if (error) {
      attempt = await getAttemptByCode(accessCodeId);
      if (!attempt) throw error;
    } else {
      attempt = data as AttemptRow;
    }
  }

  // Persist the graded set if not already present.
  const { count, error: cErr } = await db
    .from("attempt_questions")
    .select("id", { count: "exact", head: true })
    .eq("attempt_id", attempt.id);
  if (cErr) throw cErr;

  if ((count ?? 0) === 0) {
    await persistSelection(attempt.id, week);
  }

  return attempt;
}

async function persistSelection(attemptId: string, week: WeekRow): Promise<void> {
  const db = getServiceClient();

  const { data: pool, error } = await db
    .from("questions")
    .select("id, type, topic_group, difficulty")
    .eq("week_id", week.id);
  if (error) throw error;

  const picks = selectQuestions(
    week.blueprint,
    (pool ?? []) as QuestionMeta[],
    Math.random,
    (msg) => console.warn(`[selection] ${msg}`)
  );

  // Random display order across the chosen graded rows.
  const ordered = randomPermutation(picks);
  const rows = ordered.map((p, i) => ({
    attempt_id: attemptId,
    question_id: p.question_id,
    slot_index: p.slot_index,
    order_index: i,
    is_practice: false,
  }));

  const { error: insErr } = await db
    .from("attempt_questions")
    .insert(rows);
  // Ignore duplicate-key if a concurrent request already inserted the set.
  if (insErr && !`${insErr.message}`.toLowerCase().includes("duplicate")) {
    throw insErr;
  }
}

export interface AttemptState {
  is_submitted: boolean;
  questions: ClientQuestion[]; // client-safe, ordered by order_index
  responses: ClientResponse[];
  answered: number;
  required_count: number;
  week: WeekTiming;
}

interface AQJoinRow {
  slot_index: number | null;
  order_index: number;
  is_practice: boolean;
  questions: {
    id: string;
    type: "short_answer" | "mcq";
    prompt: string;
    choices: { id: string; text: string }[] | null;
  };
}

/** Assemble the full client-safe state for an attempt. */
export async function getAttemptState(
  attempt: AttemptRow,
  week: WeekRow
): Promise<AttemptState> {
  const db = getServiceClient();

  const { data: aq, error: aqErr } = await db
    .from("attempt_questions")
    .select(
      "slot_index, order_index, is_practice, questions(id, type, prompt, choices)"
    )
    .eq("attempt_id", attempt.id)
    .order("order_index", { ascending: true });
  if (aqErr) throw aqErr;

  const rows = (aq ?? []) as unknown as AQJoinRow[];
  const questions: ClientQuestion[] = rows.map((r) =>
    toClientQuestion(r.questions, {
      slot_index: r.slot_index,
      order_index: r.order_index,
      is_practice: r.is_practice,
    })
  );

  const { data: resp, error: rErr } = await db
    .from("responses")
    .select("question_id, answer_text, selected_choice")
    .eq("attempt_id", attempt.id);
  if (rErr) throw rErr;

  const responses = (resp ?? []) as ClientResponse[];
  const respByQ = new Map(responses.map((r) => [r.question_id, r]));

  const graded = questions.filter((q) => !q.is_practice);
  const answered = graded.filter((q) => isAnswered(q.type, respByQ.get(q.id))).length;

  return {
    is_submitted: attempt.is_submitted,
    questions,
    responses,
    answered,
    required_count: week.required_count,
    week: {
      week_number: week.week_number,
      label: week.label,
      required_count: week.required_count,
      open_at: week.open_at,
      due_at: week.due_at,
    },
  };
}

/** True if every graded slot is answered (the submit gate). */
export async function allGradedAnswered(
  attempt: AttemptRow,
  week: WeekRow
): Promise<boolean> {
  const state = await getAttemptState(attempt, week);
  return state.answered >= week.required_count;
}

export interface UpsertResult {
  ok: boolean;
  error?: "not_found" | "wrong_type";
}

/**
 * Upsert a response (autosave). Caller has already enforced submit/due
 * read-only rules for graded questions. Exactly one of answer_text /
 * selected_choice is stored, picked by the question's type.
 */
export async function upsertResponse(
  attempt: AttemptRow,
  questionId: string,
  body: { answer_text?: string | null; selected_choice?: string | null }
): Promise<UpsertResult> {
  const db = getServiceClient();

  // The question must belong to this attempt; read its type + practice flag.
  const { data: aq, error } = await db
    .from("attempt_questions")
    .select("is_practice, questions(type)")
    .eq("attempt_id", attempt.id)
    .eq("question_id", questionId)
    .maybeSingle();
  if (error) throw error;
  if (!aq) return { ok: false, error: "not_found" };

  const type = (aq as unknown as { questions: { type: string } }).questions.type;
  const isPractice = (aq as unknown as { is_practice: boolean }).is_practice;

  const row = {
    attempt_id: attempt.id,
    question_id: questionId,
    answer_text: type === "short_answer" ? body.answer_text ?? null : null,
    selected_choice: type === "mcq" ? body.selected_choice ?? null : null,
    is_practice: isPractice,
    updated_at: new Date().toISOString(),
  };

  const { error: upErr } = await db
    .from("responses")
    .upsert(row, { onConflict: "attempt_id,question_id" });
  if (upErr) throw upErr;
  return { ok: true };
}

/** True if a graded question (slot) belongs to this attempt. */
export async function isGradedQuestion(
  attempt: AttemptRow,
  questionId: string
): Promise<boolean> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("attempt_questions")
    .select("is_practice")
    .eq("attempt_id", attempt.id)
    .eq("question_id", questionId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return false;
  return !(data as { is_practice: boolean }).is_practice;
}

export async function submitAttempt(
  attempt: AttemptRow,
  week: WeekRow
): Promise<{ ok: boolean; error?: "incomplete" }> {
  if (attempt.is_submitted) return { ok: true }; // idempotent no-op
  const ready = await allGradedAnswered(attempt, week);
  if (!ready) return { ok: false, error: "incomplete" };

  const db = getServiceClient();
  const { error } = await db
    .from("attempts")
    .update({ is_submitted: true, submitted_at: new Date().toISOString() })
    .eq("id", attempt.id);
  if (error) throw error;
  return { ok: true };
}

/**
 * Practice-more: draw ONE unused question at random across the week's bank
 * (blueprint ignored), append an attempt_questions row (slot null, practice
 * true). Returns the new client-safe question, or null when the bank is dry.
 */
export async function addPracticeQuestion(
  attempt: AttemptRow,
  week: WeekRow
): Promise<ClientQuestion | null> {
  const db = getServiceClient();

  const { data: used, error: usedErr } = await db
    .from("attempt_questions")
    .select("question_id, order_index")
    .eq("attempt_id", attempt.id);
  if (usedErr) throw usedErr;
  const usedIds = new Set((used ?? []).map((r) => r.question_id as string));
  const maxOrder = (used ?? []).reduce(
    (m, r) => Math.max(m, r.order_index as number),
    -1
  );

  const { data: pool, error: poolErr } = await db
    .from("questions")
    .select("id, type, prompt, choices")
    .eq("week_id", week.id);
  if (poolErr) throw poolErr;

  const available = (pool ?? []).filter((q) => !usedIds.has(q.id as string));
  if (available.length === 0) return null;

  const pick = available[Math.floor(Math.random() * available.length)];
  const orderIndex = maxOrder + 1;

  const { error: insErr } = await db.from("attempt_questions").insert({
    attempt_id: attempt.id,
    question_id: pick.id,
    slot_index: null,
    order_index: orderIndex,
    is_practice: true,
  });
  if (insErr) throw insErr;

  return toClientQuestion(
    {
      id: pick.id as string,
      type: pick.type as "short_answer" | "mcq",
      prompt: pick.prompt as string,
      choices: (pick.choices as { id: string; text: string }[] | null) ?? null,
    },
    { slot_index: null, order_index: orderIndex, is_practice: true }
  );
}
