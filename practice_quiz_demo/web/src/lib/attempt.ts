import { getServiceClient } from "./supabase";
import { selectQuestions, randomPermutation } from "./selection";
import { toClientQuestion } from "./strip";
import { isAnswered } from "./answered";
import type {
  BlueprintSlot,
  ClientQuestion,
  ClientResponse,
  QuestionMeta,
  ModuleTiming,
} from "./types";

// DB-bound orchestration: code validation, attempt creation + persisted
// stratified selection, state assembly, response upsert, submit, practice-more.
// A "module" is one content unit, identified by its `slug` (the data file prefix
// and the ?module=<slug> URL value). All reads list only client-safe columns;
// instructor-only fields never appear in any select used by a student-facing route.

const MODULE_COLUMNS = "id, slug, label, blueprint, required_count, open_at, due_at";

export interface ModuleRow {
  id: string;
  slug: string;
  label: string;
  blueprint: BlueprintSlot[];
  required_count: number;
  open_at: string | null;
  due_at: string | null;
}

export async function getModuleBySlug(slug: string): Promise<ModuleRow | null> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("modules")
    .select(MODULE_COLUMNS)
    .eq("slug", slug)
    .maybeSingle();
  if (error) throw error;
  return (data as ModuleRow) ?? null;
}

export async function getModuleById(moduleId: string): Promise<ModuleRow | null> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("modules")
    .select(MODULE_COLUMNS)
    .eq("id", moduleId)
    .maybeSingle();
  if (error) throw error;
  return (data as ModuleRow) ?? null;
}

export function isBeforeOpen(mod: ModuleRow, now = new Date()): boolean {
  return !!mod.open_at && now < new Date(mod.open_at);
}

export function isAfterDue(mod: ModuleRow, now = new Date()): boolean {
  return !!mod.due_at && now > new Date(mod.due_at);
}

export interface CodeValidation {
  ok: boolean;
  reason?: "invalid_code" | "wrong_module";
  access_code_id?: string;
}

/** Validate a code against a specific module. */
export async function validateCode(
  moduleId: string,
  code: string
): Promise<CodeValidation> {
  const db = getServiceClient();
  const trimmed = code.trim().toUpperCase();
  if (!trimmed) return { ok: false, reason: "invalid_code" };

  const { data, error } = await db
    .from("access_codes")
    .select("id, module_id")
    .eq("code", trimmed)
    .maybeSingle();
  if (error) throw error;
  if (!data) return { ok: false, reason: "invalid_code" };
  if (data.module_id !== moduleId) return { ok: false, reason: "wrong_module" };
  return { ok: true, access_code_id: data.id as string };
}

export interface AttemptRow {
  id: string;
  access_code_id: string;
  is_submitted: boolean;
  submitted_at: string | null;
}

/** Resolve {attempt, module} from a verified session payload, or null. */
export async function resolveSession(session: {
  access_code_id: string;
  module_id: string;
}): Promise<{ attempt: AttemptRow; module: ModuleRow } | null> {
  const mod = await getModuleById(session.module_id);
  if (!mod) return null;
  const attempt = await getAttemptByCode(session.access_code_id);
  if (!attempt) return null;
  return { attempt, module: mod };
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
  const s = (data as unknown as { students: { name: string; email: string } | null } | null)?.students;
  if (!s) return null;
  return { name: s.name, email: s.email };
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
  mod: ModuleRow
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
    await persistSelection(attempt.id, mod);
  }

  return attempt;
}

async function persistSelection(attemptId: string, mod: ModuleRow): Promise<void> {
  const db = getServiceClient();

  const { data: pool, error } = await db
    .from("questions")
    .select("id, type, topic_group, difficulty")
    .eq("module_id", mod.id);
  if (error) throw error;

  const picks = selectQuestions(
    mod.blueprint,
    (pool ?? []) as QuestionMeta[],
    Math.random,
    (msg) => console.warn(`[selection] ${msg}`)
  );

  // Display order: group by category — MCQ first, then R1 short-answer (no
  // coding), then R2 coding problems last — randomized WITHIN each group.
  const metaById = new Map((pool ?? []).map((q) => [q.id, q as QuestionMeta]));
  const categoryRank = (questionId: string): number => {
    const m = metaById.get(questionId);
    if (!m || m.type === "mcq") return 0;
    return m.topic_group === "python-coding" ? 2 : 1;
  };
  // Shuffle first (within-group variety), then stable-sort by category rank.
  const ordered = randomPermutation(picks).sort(
    (a, b) => categoryRank(a.question_id) - categoryRank(b.question_id)
  );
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
  if (insErr) {
    // A concurrent selection (or the partial-unique index on slot_index) may
    // have already persisted the graded set; treat duplicate-key as benign.
    if (`${insErr.message}`.toLowerCase().includes("duplicate")) return;
    throw insErr;
  }

  // Integrity guard (PRD §7): the graded set must have exactly required_count
  // rows. If a concurrent insert left a partial/over-filled set, log loudly so
  // it can be investigated — getAttemptState still gates submit on distinct
  // slots, so a partial set simply can't be submitted.
  const { count: gradedCount, error: gcErr } = await db
    .from("attempt_questions")
    .select("id", { count: "exact", head: true })
    .eq("attempt_id", attemptId)
    .eq("is_practice", false);
  if (gcErr) throw gcErr;
  if ((gradedCount ?? 0) !== mod.required_count) {
    console.error(
      `[selection] graded-set integrity: attempt ${attemptId} has ` +
        `${gradedCount ?? 0} graded rows, expected ${mod.required_count}`
    );
  }
}

export interface AttemptState {
  is_submitted: boolean;
  questions: ClientQuestion[]; // client-safe, ordered by order_index
  responses: ClientResponse[];
  answered: number;
  required_count: number;
  module: ModuleTiming;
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
    topic_group: string;
    inputs: string | null;
  } | null;
}

/** Assemble the full client-safe state for an attempt. */
export async function getAttemptState(
  attempt: AttemptRow,
  mod: ModuleRow
): Promise<AttemptState> {
  const db = getServiceClient();

  const { data: aq, error: aqErr } = await db
    .from("attempt_questions")
    .select(
      "slot_index, order_index, is_practice, questions(id, type, prompt, choices, topic_group, inputs)"
    )
    .eq("attempt_id", attempt.id)
    .order("order_index", { ascending: true })
    .order("id", { ascending: true });
  if (aqErr) throw aqErr;

  const rows = (aq ?? []) as unknown as AQJoinRow[];
  const questions: ClientQuestion[] = rows.map((r) => {
    if (!r.questions) {
      throw new Error(
        `attempt_questions row for attempt ${attempt.id} has no joined question`
      );
    }
    return toClientQuestion(r.questions, {
      slot_index: r.slot_index,
      order_index: r.order_index,
      is_practice: r.is_practice,
    });
  });

  const { data: resp, error: rErr } = await db
    .from("responses")
    .select("question_id, answer_text, selected_choice")
    .eq("attempt_id", attempt.id);
  if (rErr) throw rErr;

  const responses = (resp ?? []) as ClientResponse[];
  const respByQ = new Map(responses.map((r) => [r.question_id, r]));

  const graded = questions.filter((q) => !q.is_practice);
  // Count distinct ANSWERED graded slots (not just answered rows): the submit
  // gate is "every blueprint slot answered", so we key on slot_index. With the
  // partial-unique index on (attempt_id, slot_index) each slot has at most one
  // row, but counting distinct slots is robust even if that ever fails.
  const answeredSlots = new Set<number>();
  for (const q of graded) {
    if (q.slot_index != null && isAnswered(q.type, respByQ.get(q.id))) {
      answeredSlots.add(q.slot_index);
    }
  }
  const answered = answeredSlots.size;

  return {
    is_submitted: attempt.is_submitted,
    questions,
    responses,
    answered,
    required_count: mod.required_count,
    module: {
      slug: mod.slug,
      label: mod.label,
      required_count: mod.required_count,
      open_at: mod.open_at,
      due_at: mod.due_at,
    },
  };
}

/** True if every graded slot is answered (the submit gate). */
export async function allGradedAnswered(
  attempt: AttemptRow,
  mod: ModuleRow
): Promise<boolean> {
  const state = await getAttemptState(attempt, mod);
  return state.answered >= mod.required_count;
}

export interface UpsertResult {
  ok: boolean;
  error?: "not_found" | "wrong_type" | "bad_choice";
}

/**
 * Upsert a response (autosave). Caller has already enforced submit/due
 * read-only rules for graded questions. Exactly one of answer_text /
 * selected_choice is stored, picked by the question's type. Empty/whitespace
 * values normalise to NULL so a non-answer satisfies §5 ("exactly one of
 * answer_text/selected_choice populated"). For MCQ, a selected_choice that
 * isn't one of the question's actual choice ids is rejected (bad_choice).
 */
export async function upsertResponse(
  attempt: AttemptRow,
  questionId: string,
  body: { answer_text?: string | null; selected_choice?: string | null }
): Promise<UpsertResult> {
  const db = getServiceClient();

  // The question must belong to this attempt; read its type, choices + flag.
  const { data: aq, error } = await db
    .from("attempt_questions")
    .select("is_practice, questions(type, choices)")
    .eq("attempt_id", attempt.id)
    .eq("question_id", questionId)
    .maybeSingle();
  if (error) throw error;
  if (!aq) return { ok: false, error: "not_found" };

  const question = (
    aq as unknown as {
      questions: { type: string; choices: { id: string }[] | null } | null;
    }
  ).questions;
  if (!question) {
    throw new Error(`attempt_question ${questionId} has no joined question`);
  }
  const type = question.type;
  const isPractice = (aq as unknown as { is_practice: boolean }).is_practice;

  // Normalise: empty/whitespace short-answer or empty MCQ choice -> null.
  let answerText: string | null = null;
  let selectedChoice: string | null = null;
  if (type === "short_answer") {
    const t = typeof body.answer_text === "string" ? body.answer_text : "";
    answerText = t.trim().length >= 1 ? t : null;
  } else if (type === "mcq") {
    const c =
      typeof body.selected_choice === "string" ? body.selected_choice.trim() : "";
    if (c.length > 0) {
      const valid = (question.choices ?? []).some((ch) => ch.id === c);
      if (!valid) return { ok: false, error: "bad_choice" };
      selectedChoice = c;
    }
  }

  const row = {
    attempt_id: attempt.id,
    question_id: questionId,
    answer_text: answerText,
    selected_choice: selectedChoice,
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
  mod: ModuleRow
): Promise<{ ok: boolean; error?: "incomplete" }> {
  if (attempt.is_submitted) return { ok: true }; // idempotent no-op
  const ready = await allGradedAnswered(attempt, mod);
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
 * Practice-more: draw ONE unused question at random across the module's bank
 * (blueprint ignored), append an attempt_questions row (slot null, practice
 * true). Returns the new client-safe question, or null when the bank is dry.
 */
export async function addPracticeQuestion(
  attempt: AttemptRow,
  mod: ModuleRow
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
    .select("id, type, prompt, choices, topic_group, inputs")
    .eq("module_id", mod.id);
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
      topic_group: pick.topic_group as string,
      inputs: (pick.inputs as string | null) ?? null,
    },
    { slot_index: null, order_index: orderIndex, is_practice: true }
  );
}
