import { getServiceClient } from "../db";
import { buildPoolOrder } from "./selection";
import { toClientQuestion, buildReveal, type CommittedItemFields } from "./strip";
import { QUESTION_TYPES, questionTypeSpec } from "./questionTypes";
import { answerHash, gradeShortAnswer, promptVersion } from "./llm";
import type { StudentIdentity } from "../core/identity";
import type {
  AttemptState,
  ClientItem,
  ClientModule,
  ItemReveal,
  QuestionMeta,
  QuestionType,
} from "./types";

// The QUIZ ENGINE (ported from practice_quiz_demo attempt.ts — engine half
// only). Identity resolution lives in core/identity; everything here takes a
// StudentIdentity (or plain ids) as input. Covers: attempt creation with the
// FULL pool persisted, per-question draft autosave, commit -> reveal, async
// short-answer AI evaluation, and the past-attempt history for /me. All
// student-facing reads list only the columns they need; `rubric` is never
// selected by any student route.

export interface ModuleRow {
  id: string;
  slug: string;
  quiz_number: number;
  label: string;
  description: string | null;
  blueprint: { slot: number; type: QuestionType; topic_group: string; difficulty: number }[];
  required_count: number;
}

const MODULE_COLUMNS =
  "id, slug, quiz_number, label, description, blueprint, required_count";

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

/** Module lookup by quiz number (quiz_number is unique — one module per quiz).
 *  Used by the admin preview control to resolve a quiz-N override to the
 *  modules.id it pins. Null for an unseeded/unknown number. */
export async function getModuleByQuizNumber(
  quizNumber: number
): Promise<ModuleRow | null> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("modules")
    .select(MODULE_COLUMNS)
    .eq("quiz_number", quizNumber)
    .maybeSingle();
  if (error) throw error;
  return (data as ModuleRow) ?? null;
}

export function toClientModule(mod: ModuleRow): ClientModule {
  return {
    slug: mod.slug,
    label: mod.label,
    description: mod.description,
    quiz_number: mod.quiz_number,
    required_count: mod.required_count,
  };
}

/**
 * Resolve a request's quiz context from an already-authenticated identity
 * (requireStudent): the CURRENT active module (so a mid-session section flip is
 * picked up — identity is re-read per request) and a ready attempt for it.
 * Returns null if the student's section has no active quiz.
 */
export async function loadQuizContext(
  identity: StudentIdentity
): Promise<{ module: ModuleRow; attempt: AttemptRow } | null> {
  if (!identity.active_module_id) return null;
  const mod = await getModuleById(identity.active_module_id);
  if (!mod) return null;
  const attempt = await ensureAttempt(identity.student_id, mod);
  return { module: mod, attempt };
}

// ---------------------------------------------------------------------------
// Attempts + the persisted full pool.
// ---------------------------------------------------------------------------
export interface AttemptRow {
  id: string;
  student_id: string;
  module_id: string;
}

async function getAttempt(
  studentId: string,
  moduleId: string
): Promise<AttemptRow | null> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("attempts")
    .select("id, student_id, module_id")
    .eq("student_id", studentId)
    .eq("module_id", moduleId)
    .maybeSingle();
  if (error) throw error;
  return (data as AttemptRow) ?? null;
}

/**
 * Ensure an attempt exists, persisting the FULL ordered pool (homework-first)
 * to attempt_items exactly once. Reloads are stable because the order is stored.
 */
export async function ensureAttempt(
  studentId: string,
  mod: ModuleRow
): Promise<AttemptRow> {
  const db = getServiceClient();
  let attempt = await getAttempt(studentId, mod.id);
  if (!attempt) {
    const { data, error } = await db
      .from("attempts")
      .insert({ student_id: studentId, module_id: mod.id })
      .select("id, student_id, module_id")
      .maybeSingle();
    if (error) {
      attempt = await getAttempt(studentId, mod.id);
      if (!attempt) throw error;
    } else {
      attempt = data as AttemptRow;
    }
  }

  const { count, error: cErr } = await db
    .from("attempt_items")
    .select("id", { count: "exact", head: true })
    .eq("attempt_id", attempt.id);
  if (cErr) throw cErr;
  if ((count ?? 0) === 0) await persistPool(attempt.id, mod);

  return attempt;
}

async function persistPool(attemptId: string, mod: ModuleRow): Promise<void> {
  const db = getServiceClient();
  const { data: pool, error } = await db
    .from("questions")
    .select("id, type, topic_group, difficulty")
    .eq("module_id", mod.id);
  if (error) throw error;

  const ordered = buildPoolOrder(
    mod.blueprint,
    (pool ?? []) as QuestionMeta[],
    Math.random,
    (msg) => console.warn(`[selection] ${msg}`)
  );
  const rows = ordered.map((o) => ({
    attempt_id: attemptId,
    question_id: o.question_id,
    order_index: o.order_index,
  }));

  const { error: insErr } = await db.from("attempt_items").insert(rows);
  if (insErr) {
    // A concurrent persist may have already filled the pool; treat dup as benign.
    if (`${insErr.message}`.toLowerCase().includes("duplicate")) return;
    throw insErr;
  }
}

// Question columns a COMMITTED item may reveal — note: NO rubric.
const QUESTION_REVEAL_COLUMNS =
  "id, type, prompt, choices, topic_group, inputs, correct_choice, explanation, choice_explanations, ideal_answer";

interface ItemJoinRow {
  question_id: string;
  order_index: number;
  answer_text: string | null;
  selected_choice: string | null;
  is_committed: boolean;
  is_correct: boolean | null;
  ai_evaluation: CommittedItemFields["ai_evaluation"];
  ai_evaluated_at: string | null;
  questions: {
    id: string;
    type: QuestionType;
    prompt: string;
    choices: { id: string; text: string }[] | null;
    topic_group: string;
    inputs: string | null;
    correct_choice: string | null;
    explanation: string | null;
    choice_explanations: Record<string, string> | null;
    ideal_answer: string | null;
  } | null;
}

/** Map one joined attempt_item row to its client-safe ClientItem. */
function toClientItem(r: ItemJoinRow, requiredCount: number): ClientItem {
  if (!r.questions) {
    throw new Error(`attempt_item ${r.question_id} has no joined question`);
  }
  const isHomework = r.order_index < requiredCount;
  const reveal: ItemReveal | null = r.is_committed
    ? buildReveal(r.questions, {
        selected_choice: r.selected_choice,
        is_correct: r.is_correct,
        ai_evaluation: r.ai_evaluation,
        ai_evaluated_at: r.ai_evaluated_at,
      })
    : null;
  return {
    question: toClientQuestion(r.questions, {
      order_index: r.order_index,
      is_homework: isHomework,
    }),
    answer_text: r.answer_text,
    selected_choice: r.selected_choice,
    is_committed: r.is_committed,
    reveal,
  };
}

/** Assemble the full client-safe state for an attempt (GET /api/quiz/attempt). */
export async function getAttemptState(
  attempt: AttemptRow,
  mod: ModuleRow,
  student: { name: string; section_id: string | null }
): Promise<AttemptState> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("attempt_items")
    .select(
      `question_id, order_index, answer_text, selected_choice, is_committed, is_correct, ai_evaluation, ai_evaluated_at, questions(${QUESTION_REVEAL_COLUMNS})`
    )
    .eq("attempt_id", attempt.id)
    .order("order_index", { ascending: true });
  if (error) throw error;

  const rows = (data ?? []) as unknown as ItemJoinRow[];
  const items: ClientItem[] = rows.map((r) => toClientItem(r, mod.required_count));

  const homeworkCommitted = rows.filter(
    (r) => r.order_index < mod.required_count && r.is_committed
  ).length;
  const poolCommitted = rows.filter((r) => r.is_committed).length;

  return {
    student_name: student.name,
    section_id: student.section_id,
    module: toClientModule(mod),
    items,
    homework_committed: homeworkCommitted,
    pool_committed: poolCommitted,
    pool_size: rows.length,
  };
}

// ---------------------------------------------------------------------------
// Past-attempt history (plan §4 — powers /me). Attempts are
// unique(student_id, module_id) and never deleted, so history survives quiz
// advances. Caveats (accepted in the plan): an attempt exists only if the
// student opened that quiz, and displayed content joins the LIVE `questions`
// rows — later revisions change how old history renders.
// ---------------------------------------------------------------------------

export interface PastAttempt {
  attempt_id: string;
  module: ClientModule;
  homework_committed: number;
  pool_committed: number;
  pool_size: number;
  last_committed_at: string | null;
  /** Committed items only, client-safe (reveal included, never the rubric). */
  items: ClientItem[];
}

interface PastAttemptJoinRow {
  id: string;
  module_id: string;
  modules: {
    id: string;
    slug: string;
    quiz_number: number;
    label: string;
    description: string | null;
    required_count: number;
  } | null;
}

export async function listPastAttempts(studentId: string): Promise<PastAttempt[]> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("attempts")
    .select(
      "id, module_id, modules(id, slug, quiz_number, label, description, required_count)"
    )
    .eq("student_id", studentId);
  if (error) throw error;
  const attempts = (data ?? []) as unknown as PastAttemptJoinRow[];
  const withModule = attempts.filter((a) => a.modules !== null);
  if (withModule.length === 0) return [];

  // One batched read for every attempt's items (avoids N+1 per quiz).
  const attemptIds = withModule.map((a) => a.id);
  const { data: itemData, error: iErr } = await db
    .from("attempt_items")
    .select(
      `attempt_id, question_id, order_index, answer_text, selected_choice, is_committed, is_correct, ai_evaluation, ai_evaluated_at, committed_at, questions(${QUESTION_REVEAL_COLUMNS})`
    )
    .in("attempt_id", attemptIds)
    .order("order_index", { ascending: true });
  if (iErr) throw iErr;

  type HistoryItemRow = ItemJoinRow & { attempt_id: string; committed_at: string | null };
  const byAttempt = new Map<string, HistoryItemRow[]>();
  for (const raw of (itemData ?? []) as unknown as HistoryItemRow[]) {
    if (!byAttempt.has(raw.attempt_id)) byAttempt.set(raw.attempt_id, []);
    byAttempt.get(raw.attempt_id)!.push(raw);
  }

  const out: PastAttempt[] = withModule.map((a) => {
    const m = a.modules!;
    const rows = byAttempt.get(a.id) ?? [];
    const committed = rows.filter((r) => r.is_committed);
    let last: string | null = null;
    for (const r of committed) {
      if (r.committed_at && (!last || r.committed_at > last)) last = r.committed_at;
    }
    return {
      attempt_id: a.id,
      module: {
        slug: m.slug,
        label: m.label,
        description: m.description,
        quiz_number: m.quiz_number,
        required_count: m.required_count,
      },
      homework_committed: committed.filter((r) => r.order_index < m.required_count)
        .length,
      pool_committed: committed.length,
      pool_size: rows.length,
      last_committed_at: last,
      // History shows only what the student already saw: committed items.
      items: committed.map((r) => toClientItem(r, m.required_count)),
    };
  });

  out.sort((a, b) => a.module.quiz_number - b.module.quiz_number);
  return out;
}

// ---------------------------------------------------------------------------
// Draft autosave (unchanged semantics).
// ---------------------------------------------------------------------------
export interface UpsertResult {
  ok: boolean;
  error?: "not_found" | "locked" | "bad_choice";
}

export async function saveDraft(
  attempt: AttemptRow,
  questionId: string,
  body: { answer_text?: string | null; selected_choice?: string | null }
): Promise<UpsertResult> {
  const db = getServiceClient();
  const { data: item, error } = await db
    .from("attempt_items")
    .select("is_committed, questions(type, choices)")
    .eq("attempt_id", attempt.id)
    .eq("question_id", questionId)
    .maybeSingle();
  if (error) throw error;
  if (!item) return { ok: false, error: "not_found" };
  if ((item as { is_committed: boolean }).is_committed) {
    return { ok: false, error: "locked" }; // committed answers are final
  }

  const question = (item as unknown as {
    questions: { type: string; choices: { id: string }[] | null } | null;
  }).questions;
  if (!question) throw new Error(`attempt_item ${questionId} has no joined question`);

  // Type-specific parse/validate is data-driven from the registry.
  const parsed = questionTypeSpec(question.type).parseDraft(body, question);
  if (!parsed.ok) return { ok: false, error: parsed.error };

  const { error: upErr } = await db
    .from("attempt_items")
    .update({
      ...parsed.fields,
      updated_at: new Date().toISOString(),
    })
    .eq("attempt_id", attempt.id)
    .eq("question_id", questionId);
  if (upErr) throw upErr;
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Commit -> reveal.
// ---------------------------------------------------------------------------
export interface CommitResult {
  ok: boolean;
  error?: "not_found" | "no_answer";
  reveal?: ItemReveal;
  needs_eval?: boolean; // short answer: caller should kick off async grading
}

/**
 * Commit one item: idempotent on (attempt, question). MCQ is graded synchronously.
 * Short answer commits immediately (eval runs async). Re-commit returns the stored
 * reveal without re-grading.
 */
export async function commitItem(
  attempt: AttemptRow,
  questionId: string
): Promise<CommitResult> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("attempt_items")
    .select(
      `answer_text, selected_choice, is_committed, is_correct, ai_evaluation, ai_evaluated_at, questions(${QUESTION_REVEAL_COLUMNS})`
    )
    .eq("attempt_id", attempt.id)
    .eq("question_id", questionId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return { ok: false, error: "not_found" };

  const row = data as unknown as ItemJoinRow;
  const q = row.questions;
  if (!q) throw new Error(`attempt_item ${questionId} has no joined question`);
  const spec = QUESTION_TYPES[q.type];

  const buildFrom = (item: CommittedItemFields): ItemReveal => buildReveal(q, item);

  // Idempotent: re-commit returns the existing reveal.
  if (row.is_committed) {
    return {
      ok: true,
      reveal: buildFrom({
        selected_choice: row.selected_choice,
        is_correct: row.is_correct,
        ai_evaluation: row.ai_evaluation,
        ai_evaluated_at: row.ai_evaluated_at,
      }),
      needs_eval: spec.asyncEval && !row.ai_evaluation,
    };
  }

  // Require an answer to commit. The registry's hasAnswer is the app-side
  // definition of "answered" — it MUST stay in sync with scripts/answered.py
  // (is_answered), which the offline pipeline uses for completion counts.
  if (!spec.hasAnswer(row)) return { ok: false, error: "no_answer" };

  // Sync-graded types (mcq) compute is_correct at commit; others leave it null.
  const gradedNow = spec.gradeAtCommit ? spec.gradeAtCommit(q, row) : null;

  const nowIso = new Date().toISOString();
  const update: Record<string, unknown> = {
    is_committed: true,
    committed_at: nowIso,
  };
  if (gradedNow !== null) update.is_correct = gradedNow;
  const { error: upErr } = await db
    .from("attempt_items")
    .update(update)
    .eq("attempt_id", attempt.id)
    .eq("question_id", questionId);
  if (upErr) throw upErr;

  return {
    ok: true,
    reveal: buildFrom({
      selected_choice: row.selected_choice,
      is_correct: gradedNow,
      ai_evaluation: null,
      ai_evaluated_at: null,
    }),
    needs_eval: spec.asyncEval,
  };
}

/**
 * Failure marker stored in attempt_items.ai_evaluation. `message` (trimmed
 * provider/fetch error), `at`, and `attempts` (evaluation tries for this
 * item-answer) are SERVER-ONLY diagnostics — buildReveal (strip.ts) maps any
 * error marker to eval_status "failed" and never forwards the body. Rows
 * written before 2026-07 are a bare {error:true} (attempts unknown).
 * `prompt_version` (see promptVersion in llm.ts) records which grading prompt
 * the failed try used, same as on a success.
 */
interface FailedEval {
  error: true;
  message?: string;
  at?: string;
  attempts?: number;
  prompt_version?: string;
}

/** Max chars of the provider/fetch error kept in the failure marker. */
const FAIL_MESSAGE_MAX = 300;

/**
 * Run (or reuse a cached) short-answer evaluation for a committed item. Safe to
 * call repeatedly: a no-op once ai_evaluation is set. Never throws to the caller
 * — a failed grade is stored as a FailedEval marker so the reveal shows
 * "failed". Failures are NEVER written to eval_cache (successes only), so a
 * transient provider error can't poison the cross-student cache. `priorAttempts`
 * (from the guarded clear that preceded a retry) keeps the attempts count
 * cumulative across retries.
 */
export async function evaluateItem(
  attemptId: string,
  questionId: string,
  opts?: { priorAttempts?: number }
): Promise<void> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("attempt_items")
    .select(
      "answer_text, is_committed, ai_evaluation, questions(type, prompt, ideal_answer, rubric, inputs)"
    )
    .eq("attempt_id", attemptId)
    .eq("question_id", questionId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return;
  const row = data as unknown as {
    answer_text: string | null;
    is_committed: boolean;
    ai_evaluation: unknown;
    questions: {
      type: string;
      prompt: string;
      ideal_answer: string | null;
      rubric: string | null;
      inputs: string | null;
    } | null;
  };
  if (!row.is_committed || row.ai_evaluation || !row.questions) return; // already done / not gradeable
  if (!questionTypeSpec(row.questions.type).asyncEval) return;
  const answer = (row.answer_text ?? "").trim();
  if (!answer) return;

  const hash = answerHash(answer);
  // Provenance: fingerprint of the grading prompt (system prompt + rubric +
  // ideal answer) in force at grade time — stored server-only inside
  // ai_evaluation so feedback is reconstructable after a rubric revision.
  const promptVer = promptVersion({
    rubric: row.questions.rubric,
    idealAnswer: row.questions.ideal_answer,
  });
  // eval_cache first (cross-student dedup).
  const { data: cached } = await db
    .from("eval_cache")
    .select("feedback_markdown, model")
    .eq("question_id", questionId)
    .eq("answer_hash", hash)
    .maybeSingle();

  let feedback: string;
  let model: string;
  if (cached && cached.feedback_markdown) {
    feedback = cached.feedback_markdown as string;
    model = (cached.model as string) ?? "cache";
  } else {
    try {
      const graded = await gradeShortAnswer({
        prompt: row.questions.prompt,
        idealAnswer: row.questions.ideal_answer,
        rubric: row.questions.rubric,
        inputs: row.questions.inputs,
        studentAnswer: answer,
      });
      feedback = graded.feedback_markdown;
      model = graded.model;
    } catch (e) {
      console.error(`[eval] feedback failed for ${questionId}:`, e);
      const failed: FailedEval = {
        error: true,
        message: (e instanceof Error ? e.message : String(e))
          .trim()
          .slice(0, FAIL_MESSAGE_MAX),
        at: new Date().toISOString(),
        attempts: (opts?.priorAttempts ?? 0) + 1,
        prompt_version: promptVer,
      };
      await db
        .from("attempt_items")
        .update({
          ai_evaluation: failed,
          ai_evaluated_at: new Date().toISOString(),
        })
        .eq("attempt_id", attemptId)
        .eq("question_id", questionId);
      return;
    }
    // Populate the cross-student cache (best-effort).
    await db
      .from("eval_cache")
      .upsert(
        { question_id: questionId, answer_hash: hash, feedback_markdown: feedback, model },
        { onConflict: "question_id,answer_hash" }
      );
  }

  await db
    .from("attempt_items")
    .update({
      ai_evaluation: { feedback_markdown: feedback, prompt_version: promptVer },
      ai_model: model,
      ai_evaluated_at: new Date().toISOString(),
    })
    .eq("attempt_id", attemptId)
    .eq("question_id", questionId);
}

// Auto-retry policy (GET /api/quiz/evaluation poll): a failed eval is re-run
// automatically while attempts < MAX and the failure is at least MIN_AGE old
// (OpenRouter routes across providers, so transient failures usually self-heal).
export const EVAL_AUTO_RETRY_MAX_ATTEMPTS = 3;
export const EVAL_AUTO_RETRY_MIN_AGE_MS = 20_000;

/** Read the item's stored failure marker; null when there is none (no eval yet,
 *  or a successful one). Legacy bare {error:true} rows count as 1 attempt. */
async function readFailedEval(
  attemptId: string,
  questionId: string
): Promise<{ attempts: number; failedAt: string | null } | null> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("attempt_items")
    .select("ai_evaluation, ai_evaluated_at")
    .eq("attempt_id", attemptId)
    .eq("question_id", questionId)
    .maybeSingle();
  if (error) throw error;
  const row = data as {
    ai_evaluation: FailedEval | { feedback_markdown?: string } | null;
    ai_evaluated_at: string | null;
  } | null;
  const ev = row?.ai_evaluation;
  if (!ev || !("error" in ev) || !ev.error) return null;
  return {
    attempts: typeof ev.attempts === "number" ? ev.attempts : 1,
    failedAt: ev.at ?? row?.ai_evaluated_at ?? null,
  };
}

/**
 * Guarded clear: null out ai_evaluation ONLY if it still holds a failure
 * marker — one conditional UPDATE, so concurrent pollers race safely and
 * exactly one caller "wins" (sees a cleared row). A success is never cleared.
 */
async function clearIfStillFailed(
  attemptId: string,
  questionId: string
): Promise<boolean> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("attempt_items")
    .update({ ai_evaluation: null, ai_evaluated_at: null })
    .eq("attempt_id", attemptId)
    .eq("question_id", questionId)
    .eq("ai_evaluation->>error", "true")
    .select("question_id");
  if (error) throw error;
  return (data ?? []).length > 0;
}

/**
 * Clear a failed evaluation so a re-eval can run (student "Try again" POST).
 * Returns whether THIS caller won the guarded clear plus the failure's attempt
 * count, to be passed to evaluateItem as priorAttempts.
 */
export async function clearFailedEvaluation(
  attemptId: string,
  questionId: string
): Promise<{ cleared: boolean; priorAttempts: number }> {
  const failed = await readFailedEval(attemptId, questionId);
  if (!failed) return { cleared: false, priorAttempts: 0 };
  const cleared = await clearIfStillFailed(attemptId, questionId);
  return { cleared, priorAttempts: failed.attempts };
}

/**
 * Automatic retry for a failed evaluation (kicked from the GET poll via
 * after(), like the still-pending self-heal). No-op unless the stored eval is
 * a failure with attempts < EVAL_AUTO_RETRY_MAX_ATTEMPTS that is at least
 * EVAL_AUTO_RETRY_MIN_AGE_MS old; the guarded clear ensures only one of many
 * concurrent pollers actually re-runs the grade.
 */
export async function retryFailedEvaluation(
  attemptId: string,
  questionId: string
): Promise<void> {
  const failed = await readFailedEval(attemptId, questionId);
  if (!failed) return;
  if (failed.attempts >= EVAL_AUTO_RETRY_MAX_ATTEMPTS) return;
  if (
    failed.failedAt &&
    Date.now() - Date.parse(failed.failedAt) < EVAL_AUTO_RETRY_MIN_AGE_MS
  ) {
    return; // too fresh — give the transient blip time to pass
  }
  if (!(await clearIfStillFailed(attemptId, questionId))) return; // lost the race
  await evaluateItem(attemptId, questionId, { priorAttempts: failed.attempts });
}

export type ForceReevalResult =
  | { ok: true; eval_status: "done" | "failed"; feedback_markdown: string | null }
  | { ok: false; error: "not_found" | "not_evaluable" };

/**
 * Admin FORCE re-evaluation of one student's short answer (dossier button).
 * Unlike the student retry this also works on a SUCCESSFUL eval: it deletes
 * the eval_cache row for (question, answer) so the re-run really hits the
 * model, clears the item's stored eval, and re-grades synchronously. A
 * question belongs to one module and attempts are unique(student, module), so
 * (student, question) resolves to at most one attempt item.
 */
export async function forceReevaluate(
  studentId: string,
  questionId: string
): Promise<ForceReevalResult> {
  const db = getServiceClient();
  const { data: q, error: qErr } = await db
    .from("questions")
    .select("module_id, type")
    .eq("id", questionId)
    .maybeSingle();
  if (qErr) throw qErr;
  const question = q as { module_id: string; type: string } | null;
  if (!question) return { ok: false, error: "not_found" };
  if (!questionTypeSpec(question.type).asyncEval) {
    return { ok: false, error: "not_evaluable" };
  }

  const attempt = await getAttempt(studentId, question.module_id);
  if (!attempt) return { ok: false, error: "not_found" };

  const { data: item, error: iErr } = await db
    .from("attempt_items")
    .select("answer_text, is_committed")
    .eq("attempt_id", attempt.id)
    .eq("question_id", questionId)
    .maybeSingle();
  if (iErr) throw iErr;
  const row = item as { answer_text: string | null; is_committed: boolean } | null;
  if (!row) return { ok: false, error: "not_found" };
  const answer = (row.answer_text ?? "").trim();
  if (!row.is_committed || !answer) return { ok: false, error: "not_evaluable" };

  const { error: dErr } = await db
    .from("eval_cache")
    .delete()
    .eq("question_id", questionId)
    .eq("answer_hash", answerHash(answer));
  if (dErr) throw dErr;

  const { error: cErr } = await db
    .from("attempt_items")
    .update({ ai_evaluation: null, ai_model: null, ai_evaluated_at: null })
    .eq("attempt_id", attempt.id)
    .eq("question_id", questionId);
  if (cErr) throw cErr;

  await evaluateItem(attempt.id, questionId);

  const { data: after, error: aErr } = await db
    .from("attempt_items")
    .select("ai_evaluation")
    .eq("attempt_id", attempt.id)
    .eq("question_id", questionId)
    .maybeSingle();
  if (aErr) throw aErr;
  const ev = (after as { ai_evaluation: { feedback_markdown?: string; error?: boolean } | null } | null)
    ?.ai_evaluation;
  if (ev && !ev.error) {
    return { ok: true, eval_status: "done", feedback_markdown: ev.feedback_markdown ?? null };
  }
  return { ok: true, eval_status: "failed", feedback_markdown: null };
}

/** Read just one item's reveal (GET /api/quiz/evaluation polling). */
export async function getItemReveal(
  attempt: AttemptRow,
  questionId: string
): Promise<ItemReveal | null> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("attempt_items")
    .select(
      `selected_choice, is_committed, is_correct, ai_evaluation, ai_evaluated_at, questions(${QUESTION_REVEAL_COLUMNS})`
    )
    .eq("attempt_id", attempt.id)
    .eq("question_id", questionId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const row = data as unknown as ItemJoinRow;
  if (!row.questions || !row.is_committed) return null;
  return buildReveal(row.questions, {
    selected_choice: row.selected_choice,
    is_correct: row.is_correct,
    ai_evaluation: row.ai_evaluation,
    ai_evaluated_at: row.ai_evaluated_at,
  });
}
