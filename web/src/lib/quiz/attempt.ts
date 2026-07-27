import { getServiceClient } from "../db";
import { buildPoolOrder } from "./selection";
import { toClientQuestion, buildReveal, type CommittedItemFields } from "./strip";
import {
  hasAsyncEval,
  partKindSpec,
  type AnswerKey,
  type PartAnswer,
  type PartAnswerError,
  type PartConfig,
  type PartGrade,
} from "./parts";
import { openAnswersHash } from "./parts-server";
import { gradeOpenParts, promptVersion, type GradeInput, type GradePartInput } from "./llm";
import type { AccountIdentity } from "../core/identity";
import type {
  AttemptState,
  ClientItem,
  ClientModule,
  Draw,
  ItemReveal,
  QuestionMeta,
} from "./types";

// The QUIZ ENGINE (parts model). Identity resolution lives in core/identity;
// everything here takes a AccountIdentity (or plain ids) as input. Covers:
// attempt creation with the FULL pool persisted, per-part partial-map draft
// autosave, the soft-complete commit gate + sync auto-part grading, the async
// open-part AI evaluation, and the past-attempt history for /me. All
// student-facing reads list only the columns they need; `rubric` is never
// selected by any student path (only the server-side eval path reads it), and
// `answer_key` is selected only on reveal paths.

export interface ModuleRow {
  id: string;
  slug: string;
  quiz_number: number;
  label: string;
  description: string | null;
  draws: Draw[];
  route_labels: Record<string, string>;
  required_count: number;
}

const MODULE_COLUMNS =
  "id, slug, quiz_number, label, description, draws, route_labels, required_count";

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
    route_labels: mod.route_labels ?? {},
  };
}

/**
 * Resolve a request's quiz context from an already-authenticated identity
 * (requireAccount): the CURRENT active module (so a mid-session section flip is
 * picked up — identity is re-read per request) and a ready attempt for it.
 * Returns null if the student's section has no active quiz.
 */
export async function loadQuizContext(
  identity: AccountIdentity
): Promise<{ module: ModuleRow; attempt: AttemptRow } | null> {
  if (!identity.active_module_id) return null;
  const mod = await getModuleById(identity.active_module_id);
  if (!mod) return null;
  const attempt = await ensureAttempt(identity.account_id, mod);
  return { module: mod, attempt };
}

// ---------------------------------------------------------------------------
// Attempts + the persisted full pool.
// ---------------------------------------------------------------------------
export interface AttemptRow {
  id: string;
  account_id: string;
  module_id: string;
}

async function getAttempt(
  accountId: string,
  moduleId: string
): Promise<AttemptRow | null> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("attempts")
    .select("id, account_id, module_id")
    .eq("account_id", accountId)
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
  accountId: string,
  mod: ModuleRow
): Promise<AttemptRow> {
  const db = getServiceClient();
  let attempt = await getAttempt(accountId, mod.id);
  if (!attempt) {
    const { data, error } = await db
      .from("attempts")
      .insert({ account_id: accountId, module_id: mod.id })
      .select("id, account_id, module_id")
      .maybeSingle();
    if (error) {
      attempt = await getAttempt(accountId, mod.id);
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
    .select("id, route")
    .eq("module_id", mod.id);
  if (error) throw error;

  const ordered = buildPoolOrder(mod.draws, (pool ?? []) as QuestionMeta[]);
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

// Question columns a COMMITTED item may reveal — note: NO rubric. answer_key
// (REVEAL_ONLY) appears ONLY in this list — reveal paths and nowhere else.
const QUESTION_REVEAL_COLUMNS = "id, route, title, prompt, parts, answer_key";

interface QuestionJoin {
  id: string;
  route: string;
  title: string;
  prompt: string;
  parts: PartConfig[];
  answer_key: AnswerKey;
}

interface ItemJoinRow {
  question_id: string;
  order_index: number;
  answers: Record<string, PartAnswer> | null;
  is_committed: boolean;
  is_correct: boolean | null;
  part_correct: Record<string, PartGrade> | null;
  ai_evaluation: CommittedItemFields["ai_evaluation"];
  ai_evaluated_at: string | null;
  questions: QuestionJoin | null;
}

/** Map one joined attempt_item row to its client-safe ClientItem. */
function toClientItem(r: ItemJoinRow, requiredCount: number): ClientItem {
  if (!r.questions) {
    throw new Error(`attempt_item ${r.question_id} has no joined question`);
  }
  const isHomework = r.order_index < requiredCount;
  const reveal: ItemReveal | null = r.is_committed
    ? buildReveal(r.questions, {
        part_correct: r.part_correct,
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
    answers: r.answers ?? {},
    is_committed: r.is_committed,
    reveal,
  };
}

/** Assemble the full client-safe state for an attempt (GET /api/quiz/attempt). */
export async function getAttemptState(
  attempt: AttemptRow,
  mod: ModuleRow,
  student: { handle: string; section_id: string | null }
): Promise<AttemptState> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("attempt_items")
    .select(
      `question_id, order_index, answers, is_committed, is_correct, part_correct, ai_evaluation, ai_evaluated_at, questions(${QUESTION_REVEAL_COLUMNS})`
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
    // FERPA de-identification: this carries the pseudonymous HANDLE now, never a
    // real name (the field name is kept until the /quiz restyle wave).
    student_name: student.handle,
    section_id: student.section_id,
    module: toClientModule(mod),
    items,
    homework_committed: homeworkCommitted,
    pool_committed: poolCommitted,
    pool_size: rows.length,
  };
}

// ---------------------------------------------------------------------------
// Past-attempt history (powers /me + the admin dossier). Attempts are
// unique(account_id, module_id) and never deleted, so history survives quiz
// advances. Caveats (accepted in the plan): an attempt exists only if the
// student opened that quiz, and displayed content joins the LIVE `questions`
// rows — later revisions change how old history renders (the seeder re-grades
// stored auto parts on an answer_key change, so marks stay consistent).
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
    route_labels: Record<string, string> | null;
  } | null;
}

export async function listPastAttempts(accountId: string): Promise<PastAttempt[]> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("attempts")
    .select(
      "id, module_id, modules(id, slug, quiz_number, label, description, required_count, route_labels)"
    )
    .eq("account_id", accountId);
  if (error) throw error;
  const attempts = (data ?? []) as unknown as PastAttemptJoinRow[];
  const withModule = attempts.filter((a) => a.modules !== null);
  if (withModule.length === 0) return [];

  // One batched read for every attempt's items (avoids N+1 per quiz).
  const attemptIds = withModule.map((a) => a.id);
  const { data: itemData, error: iErr } = await db
    .from("attempt_items")
    .select(
      `attempt_id, question_id, order_index, answers, is_committed, is_correct, part_correct, ai_evaluation, ai_evaluated_at, committed_at, questions(${QUESTION_REVEAL_COLUMNS})`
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
        route_labels: m.route_labels ?? {},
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
// Draft autosave — PARTIAL-MAP protocol (§5): the body is
// {answers: {partId: value | null}}, merged per part server-side so two tabs
// no longer clobber whole-item state. value null (or an effectively-empty
// value) clears that part's entry; parts absent from the body are untouched.
// ---------------------------------------------------------------------------
export interface UpsertResult {
  ok: boolean;
  error?: "not_found" | "locked" | "bad_part" | PartAnswerError;
}

export async function saveDraft(
  attempt: AttemptRow,
  questionId: string,
  body: { answers?: unknown }
): Promise<UpsertResult> {
  const db = getServiceClient();
  const { data: item, error } = await db
    .from("attempt_items")
    // Draft path: parts config only — NEVER answer_key, NEVER rubric.
    .select("is_committed, answers, questions(parts)")
    .eq("attempt_id", attempt.id)
    .eq("question_id", questionId)
    .maybeSingle();
  if (error) throw error;
  if (!item) return { ok: false, error: "not_found" };
  const row = item as unknown as {
    is_committed: boolean;
    answers: Record<string, PartAnswer> | null;
    questions: { parts: PartConfig[] } | null;
  };
  if (row.is_committed) {
    return { ok: false, error: "locked" }; // committed answers are final
  }
  if (!row.questions) {
    throw new Error(`attempt_item ${questionId} has no joined question`);
  }

  const raw = body.answers;
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "bad_shape" };
  }

  const partById = new Map(row.questions.parts.map((p) => [p.id, p]));
  const merged: Record<string, PartAnswer> = { ...(row.answers ?? {}) };
  for (const [partId, value] of Object.entries(raw as Record<string, unknown>)) {
    const cfg = partById.get(partId);
    if (!cfg) return { ok: false, error: "bad_part" }; // unknown partId → 400
    // Per-kind validate + size-cap (the §5 rejection matrix lives in parts.ts).
    const parsed = partKindSpec(cfg.kind).parseAnswer(value, cfg);
    if (!parsed.ok) return { ok: false, error: parsed.error };
    if (parsed.answer === null) delete merged[partId];
    else merged[partId] = parsed.answer;
  }

  const { error: upErr } = await db
    .from("attempt_items")
    .update({ answers: merged, updated_at: new Date().toISOString() })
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
  needs_eval?: boolean; // open parts: caller should kick off async grading
}

/**
 * Commit one item: idempotent on (attempt, question). Gate — soft-complete:
 * EVERY part must be *attempted* per its kind's isAnswered (choice selected,
 * multi_select ≥1, table/blanks ≥1 cell, text/code ≥ min_chars); unfilled
 * cells then grade incorrect. At commit every auto part is graded server-side
 * into part_correct; is_correct = AND over auto parts (null if none). Open
 * parts commit immediately (eval runs async). Re-commit returns the stored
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
      `answers, is_committed, is_correct, part_correct, ai_evaluation, ai_evaluated_at, questions(${QUESTION_REVEAL_COLUMNS})`
    )
    .eq("attempt_id", attempt.id)
    .eq("question_id", questionId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return { ok: false, error: "not_found" };

  const row = data as unknown as ItemJoinRow;
  const q = row.questions;
  if (!q) throw new Error(`attempt_item ${questionId} has no joined question`);
  const needsEval = hasAsyncEval(q.parts);

  // Idempotent: re-commit returns the existing reveal, never re-grades.
  if (row.is_committed) {
    return {
      ok: true,
      reveal: buildReveal(q, {
        part_correct: row.part_correct,
        is_correct: row.is_correct,
        ai_evaluation: row.ai_evaluation,
        ai_evaluated_at: row.ai_evaluated_at,
      }),
      needs_eval: needsEval && !row.ai_evaluation,
    };
  }

  // Soft-complete gate: every part attempted. isAnswered per kind MUST stay in
  // sync with scripts/answered.py via the shared fixtures (one source of truth).
  const answers = row.answers ?? {};
  for (const cfg of q.parts) {
    const spec = partKindSpec(cfg.kind);
    if (!spec.isAnswered(answers[cfg.id] ?? null, cfg)) {
      return { ok: false, error: "no_answer" };
    }
  }

  // Grade every auto part now (missing/empty cells grade incorrect).
  const partCorrect: Record<string, PartGrade> = {};
  let allAuto: boolean | null = null;
  for (const cfg of q.parts) {
    const spec = partKindSpec(cfg.kind);
    if (!spec.grade) continue;
    const key = q.answer_key.parts[cfg.id];
    if (!key) throw new Error(`answer_key has no entry for part "${cfg.id}"`);
    const grade = spec.grade(answers[cfg.id] ?? null, key);
    partCorrect[cfg.id] = grade;
    allAuto = (allAuto ?? true) && grade.correct;
  }

  const nowIso = new Date().toISOString();
  const hasAuto = Object.keys(partCorrect).length > 0;
  const { error: upErr } = await db
    .from("attempt_items")
    .update({
      is_committed: true,
      committed_at: nowIso,
      part_correct: hasAuto ? partCorrect : null,
      is_correct: allAuto, // AND over auto parts; null when none exist
    })
    .eq("attempt_id", attempt.id)
    .eq("question_id", questionId);
  if (upErr) throw upErr;

  return {
    ok: true,
    reveal: buildReveal(q, {
      part_correct: hasAuto ? partCorrect : null,
      is_correct: allAuto,
      ai_evaluation: null,
      ai_evaluated_at: null,
    }),
    needs_eval: needsEval, // auto-only questions NEVER trigger the LLM
  };
}

// ---------------------------------------------------------------------------
// Async open-part evaluation.
// ---------------------------------------------------------------------------

/** Render one stored PartAnswer as grader-facing text (student data). */
function renderStudentAnswerText(
  cfg: PartConfig,
  ans: PartAnswer | undefined
): string {
  if (ans === undefined || ans === null) return "";
  switch (cfg.kind) {
    case "choice": {
      const opt = cfg.options.find((o) => o.id === ans);
      return opt ? `(${opt.id}) ${opt.text}` : String(ans);
    }
    case "multi_select": {
      const ids = Array.isArray(ans) ? ans : [];
      return ids
        .map((id) => {
          const o = cfg.options.find((x) => x.id === id);
          return o ? `(${o.id}) ${o.text}` : id;
        })
        .join("\n");
    }
    case "table":
    case "blanks": {
      const map = typeof ans === "object" && !Array.isArray(ans) ? ans : {};
      return Object.entries(map)
        .map(([blankId, v]) => `${blankId}: ${v}`)
        .join("\n");
    }
    default:
      return typeof ans === "string" ? ans : JSON.stringify(ans);
  }
}

/**
 * Assemble the grader's input: ALL parts (plan §4 — bank rubrics grade the
 * pair, so auto parts ride along as context with their STORED verdicts in the
 * instructor framing), student answers rendered as text. Server-only — the
 * answer_key/rubric read here never reaches a client payload.
 */
function buildGradeInput(
  q: { prompt: string; parts: PartConfig[]; answer_key: AnswerKey; rubric: string | null },
  answers: Record<string, PartAnswer>,
  partCorrect: Record<string, PartGrade> | null
): GradeInput {
  const parts: GradePartInput[] = q.parts.map((cfg) => {
    const spec = partKindSpec(cfg.kind);
    const isAuto = spec.grade !== undefined;
    const key = q.answer_key.parts[cfg.id];
    const promptBits: string[] = [];
    if (cfg.prompt) promptBits.push(cfg.prompt);
    if (cfg.kind === "code") {
      if (cfg.inputs) promptBits.push(`Inputs:\n${cfg.inputs}`);
      if (cfg.starter) promptBits.push(`Starter code:\n${cfg.starter}`);
    }
    return {
      id: cfg.id,
      label: spec.label,
      prompt: promptBits.length > 0 ? promptBits.join("\n\n") : null,
      model_answer:
        !isAuto && key && "model_answer" in key ? key.model_answer : null,
      auto_correct: isAuto ? partCorrect?.[cfg.id]?.correct ?? false : null,
      student_answer: renderStudentAnswerText(cfg, answers[cfg.id]),
    };
  });
  return { prompt: q.prompt, rubric: q.rubric, parts };
}

/** The open parts' answers ({partId: text}) — the eval_cache hash input. */
function collectOpenAnswers(
  parts: PartConfig[],
  answers: Record<string, PartAnswer>
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const cfg of parts) {
    if (partKindSpec(cfg.kind).grade) continue; // auto parts don't key the cache
    const a = answers[cfg.id];
    if (typeof a === "string" && a.trim() !== "") out[cfg.id] = a;
  }
  return out;
}

/**
 * Failure marker stored in attempt_items.ai_evaluation. `message` (trimmed
 * provider/fetch error), `at`, and `attempts` (evaluation tries for this
 * item-answer) are SERVER-ONLY diagnostics — buildReveal (strip.ts) maps any
 * error marker to eval_status "failed" and never forwards the body.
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
 * Run (or reuse a cached) open-part evaluation for a committed item — ONE eval
 * per question covering all open parts. Safe to call repeatedly: a no-op once
 * ai_evaluation is set, and auto-only questions return before any LLM/caching
 * work. Never throws to the caller — a failed grade is stored as a FailedEval
 * marker so the reveal shows "failed". Failures are NEVER written to
 * eval_cache (successes only), so a transient provider error can't poison the
 * cross-student cache. `priorAttempts` (from the guarded clear that preceded a
 * retry) keeps the attempts count cumulative across retries.
 */
export async function evaluateItem(
  attemptId: string,
  questionId: string,
  opts?: { priorAttempts?: number }
): Promise<void> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("attempt_items")
    // Server-side EVAL path — the ONLY place rubric may be selected; nothing
    // read here is returned to a client.
    .select(
      "answers, is_committed, ai_evaluation, part_correct, questions(prompt, parts, answer_key, rubric)"
    )
    .eq("attempt_id", attemptId)
    .eq("question_id", questionId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return;
  const row = data as unknown as {
    answers: Record<string, PartAnswer> | null;
    is_committed: boolean;
    ai_evaluation: unknown;
    part_correct: Record<string, PartGrade> | null;
    questions: {
      prompt: string;
      parts: PartConfig[];
      answer_key: AnswerKey;
      rubric: string | null;
    } | null;
  };
  if (!row.is_committed || row.ai_evaluation || !row.questions) return; // already done / not gradeable
  if (!hasAsyncEval(row.questions.parts)) return; // auto-only: NEVER calls the LLM
  const answers = row.answers ?? {};
  const openAnswers = collectOpenAnswers(row.questions.parts, answers);
  if (Object.keys(openAnswers).length === 0) return;

  // Canonical cache key — openAnswersHash is the ONE hash for evaluateItem,
  // forceReevaluate, and the eval_cache path (never a hand-rolled concat).
  const hash = openAnswersHash(openAnswers);
  const gradeInput = buildGradeInput(row.questions, answers, row.part_correct);
  // Provenance: fingerprint of the grading prompt in force at grade time —
  // stored server-only inside ai_evaluation so feedback is reconstructable
  // after a question/rubric revision.
  const promptVer = promptVersion({
    prompt: row.questions.prompt,
    rubric: row.questions.rubric,
    parts: gradeInput.parts.map((p) => ({
      prompt: p.prompt,
      model_answer: p.model_answer,
    })),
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
      const graded = await gradeOpenParts(gradeInput);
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
 * Admin FORCE re-evaluation of one student's open answer (dossier button).
 * Unlike the student retry this also works on a SUCCESSFUL eval: it deletes
 * the eval_cache row for (question, open answers) so the re-run really hits
 * the model, clears the item's stored eval, and re-grades synchronously. A
 * question belongs to one module and attempts are unique(student, module), so
 * (student, question) resolves to at most one attempt item.
 */
export async function forceReevaluate(
  accountId: string,
  questionId: string
): Promise<ForceReevalResult> {
  const db = getServiceClient();
  const { data: q, error: qErr } = await db
    .from("questions")
    .select("module_id, parts")
    .eq("id", questionId)
    .maybeSingle();
  if (qErr) throw qErr;
  const question = q as { module_id: string; parts: PartConfig[] } | null;
  if (!question) return { ok: false, error: "not_found" };
  if (!hasAsyncEval(question.parts)) {
    return { ok: false, error: "not_evaluable" };
  }

  const attempt = await getAttempt(accountId, question.module_id);
  if (!attempt) return { ok: false, error: "not_found" };

  const { data: item, error: iErr } = await db
    .from("attempt_items")
    .select("answers, is_committed")
    .eq("attempt_id", attempt.id)
    .eq("question_id", questionId)
    .maybeSingle();
  if (iErr) throw iErr;
  const row = item as {
    answers: Record<string, PartAnswer> | null;
    is_committed: boolean;
  } | null;
  if (!row) return { ok: false, error: "not_found" };
  const openAnswers = collectOpenAnswers(question.parts, row.answers ?? {});
  if (!row.is_committed || Object.keys(openAnswers).length === 0) {
    return { ok: false, error: "not_evaluable" };
  }

  const { error: dErr } = await db
    .from("eval_cache")
    .delete()
    .eq("question_id", questionId)
    .eq("answer_hash", openAnswersHash(openAnswers));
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

export type ClearAnswerResult =
  | { ok: true }
  | { ok: false; error: "not_found" | "not_evaluable" };

/**
 * PII scrub (plan §2.4): CLEAR one student's open-part answers for a committed
 * item. The order matters — openAnswersHash is computed from the STORED answers
 * BEFORE clearing, so the matching eval_cache row can be deleted (safe even if
 * shared by an identical answer: it's a cache, a re-eval refills). Then the
 * AI feedback (ai_evaluation) is removed and the open-part answers are blanked,
 * while the row and its `is_committed` flag are KEPT so participation credit
 * survives. Auto-part answers/grades are untouched.
 */
export async function clearOpenAnswers(
  accountId: string,
  questionId: string
): Promise<ClearAnswerResult> {
  const db = getServiceClient();
  const { data: q, error: qErr } = await db
    .from("questions")
    .select("module_id, parts")
    .eq("id", questionId)
    .maybeSingle();
  if (qErr) throw qErr;
  const question = q as { module_id: string; parts: PartConfig[] } | null;
  if (!question) return { ok: false, error: "not_found" };
  if (!hasAsyncEval(question.parts)) return { ok: false, error: "not_evaluable" };

  const attempt = await getAttempt(accountId, question.module_id);
  if (!attempt) return { ok: false, error: "not_found" };

  const { data: item, error: iErr } = await db
    .from("attempt_items")
    .select("answers, is_committed")
    .eq("attempt_id", attempt.id)
    .eq("question_id", questionId)
    .maybeSingle();
  if (iErr) throw iErr;
  const row = item as {
    answers: Record<string, PartAnswer> | null;
    is_committed: boolean;
  } | null;
  if (!row) return { ok: false, error: "not_found" };

  const answers = row.answers ?? {};
  const openAnswers = collectOpenAnswers(question.parts, answers);
  if (Object.keys(openAnswers).length === 0) return { ok: false, error: "not_evaluable" };

  // Hash the stored open answers FIRST, then delete the matching cache row.
  const hash = openAnswersHash(openAnswers);
  const { error: dErr } = await db
    .from("eval_cache")
    .delete()
    .eq("question_id", questionId)
    .eq("answer_hash", hash);
  if (dErr) throw dErr;

  // Blank the open-part answers (keep auto-part answers + the committed flag).
  const openIds = new Set(
    question.parts.filter((p) => partKindSpec(p.kind).grade === undefined).map((p) => p.id)
  );
  const blanked: Record<string, PartAnswer> = {};
  for (const [id, val] of Object.entries(answers)) {
    if (!openIds.has(id)) blanked[id] = val;
  }

  const { error: uErr } = await db
    .from("attempt_items")
    .update({ answers: blanked, ai_evaluation: null, ai_model: null, ai_evaluated_at: null })
    .eq("attempt_id", attempt.id)
    .eq("question_id", questionId);
  if (uErr) throw uErr;

  return { ok: true };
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
      `is_committed, is_correct, part_correct, ai_evaluation, ai_evaluated_at, questions(${QUESTION_REVEAL_COLUMNS})`
    )
    .eq("attempt_id", attempt.id)
    .eq("question_id", questionId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const row = data as unknown as ItemJoinRow;
  if (!row.questions || !row.is_committed) return null;
  return buildReveal(row.questions, {
    part_correct: row.part_correct,
    is_correct: row.is_correct,
    ai_evaluation: row.ai_evaluation,
    ai_evaluated_at: row.ai_evaluated_at,
  });
}
