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
import { effectiveExpected, requiredTotal, sampleSize } from "./samples";
import { gradeOpenParts, promptVersion, type GradeInput, type GradePartInput } from "./llm";
import { ownerForAttempt, resolveModuleForQuiz, type ModuleOwner } from "./ownership";
import { todayPacificDate } from "../core/pacific";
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
  /** Seeder-owned Σ draws — the default per-sample size S. */
  required_count: number;
  /** App-owned sample settings (202616_sample_settings.sql) — never clobbered
   *  by re-seeds; lib/quiz/samples.ts derives S/E_eff/R from these + the pool. */
  expected_samples: number;
  sample_size_override: number | null;
}

const MODULE_COLUMNS =
  "id, slug, quiz_number, label, description, draws, route_labels, required_count, expected_samples, sample_size_override";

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

/** Module lookup by quiz number FOR ONE OWNER (202618: quiz_number is unique
 *  per owner now, not globally — `.eq("quiz_number", n)` alone can match two
 *  rows). Used by the admin preview control to resolve a quiz-N override to the
 *  modules.id it pins, so an instructor previewing quiz N sees THEIR variant
 *  and falls back to the shared bank when they have authored none. Pass null to
 *  address the shared tier explicitly.
 *
 *  Precedence lives in exactly one place (ownership.ts); this resolves the id
 *  there, then reads the full row — two indexed reads on an admin-only path.
 *  Null for an unseeded/unknown number. */
export async function getModuleByQuizNumber(
  quizNumber: number,
  owner: ModuleOwner
): Promise<ModuleRow | null> {
  const hit = await resolveModuleForQuiz(quizNumber, owner);
  if (!hit) return null;
  return getModuleById(hit.id);
}

/** The module fields toClientModule needs (ModuleRow minus id/draws) — the
 *  history join in listPastAttempts selects exactly this shape. */
export type ClientModuleSource = Omit<ModuleRow, "id" | "draws" | "route_labels"> & {
  route_labels: Record<string, string> | null;
};

/** Map a module row to its client contract. The sample trio (S / E_eff / R)
 *  depends on the POOL SIZE — for a live attempt that is the persisted
 *  attempt_items count, so a pool smaller than S × E caps R honestly
 *  (SAMPLE_QUIZZES_PLAN.md, "Client contract"). */
export function toClientModule(mod: ClientModuleSource, poolSize: number): ClientModule {
  return {
    slug: mod.slug,
    label: mod.label,
    description: mod.description,
    quiz_number: mod.quiz_number,
    sample_size: sampleSize(mod),
    expected_samples: effectiveExpected(mod, poolSize),
    required_total: requiredTotal(mod, poolSize),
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
  // ACTIVE questions only (202617_question_retirement.sql): a NEW pool never
  // deals retired rows. Existing attempt_items keep hydrating their question
  // by id unfiltered — retirement changes what gets dealt, never what an old
  // attempt renders.
  const { data: pool, error } = await db
    .from("questions")
    .select("id, route")
    .eq("module_id", mod.id)
    .is("retired_on", null);
  if (error) throw error;

  const ordered = buildPoolOrder((pool ?? []) as QuestionMeta[]);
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
  questions: QuestionJoin | null;
}

/** Map one joined attempt_item row to its client-safe ClientItem.
 *  `requiredTotalR` is R = min(S × expected_samples, pool) from samples.ts —
 *  is_homework is derived at read time, never stored. */
function toClientItem(r: ItemJoinRow, requiredTotalR: number): ClientItem {
  if (!r.questions) {
    throw new Error(`attempt_item ${r.question_id} has no joined question`);
  }
  const isHomework = r.order_index < requiredTotalR;
  const reveal: ItemReveal | null = r.is_committed
    ? buildReveal(r.questions, {
        part_correct: r.part_correct,
        is_correct: r.is_correct,
        ai_evaluation: r.ai_evaluation,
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
      `question_id, order_index, answers, is_committed, is_correct, part_correct, ai_evaluation, questions(${QUESTION_REVEAL_COLUMNS})`
    )
    .eq("attempt_id", attempt.id)
    .order("order_index", { ascending: true });
  if (error) throw error;

  const rows = (data ?? []) as unknown as ItemJoinRow[];
  // R against THIS attempt's persisted pool. Admin S/E changes re-chunk live
  // attempts at next load; homework_committed recomputes against the new R
  // automatically (derived at read time — plan, "Compatibility").
  const poolSize = rows.length;
  const rTotal = requiredTotal(mod, poolSize);
  const items: ClientItem[] = rows.map((r) => toClientItem(r, rTotal));

  const homeworkCommitted = rows.filter(
    (r) => r.order_index < rTotal && r.is_committed
  ).length;
  const poolCommitted = rows.filter((r) => r.is_committed).length;

  return {
    // FERPA de-identification: the account's public pseudonymous HANDLE, never a
    // real name (no identity ever lives on an account-linked row — plan §2.6).
    handle: student.handle,
    section_id: student.section_id,
    module: toClientModule(mod, poolSize),
    items,
    homework_committed: homeworkCommitted,
    pool_committed: poolCommitted,
    pool_size: poolSize,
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
  /** Pacific DATE of the latest committed item ("YYYY-MM-DD"); null = none. */
  last_committed_on: string | null;
  /** Committed items only, client-safe (reveal included, never the rubric). */
  items: ClientItem[];
}

interface PastAttemptJoinRow {
  id: string;
  module_id: string;
  modules: (ClientModuleSource & { id: string }) | null;
}

export async function listPastAttempts(accountId: string): Promise<PastAttempt[]> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("attempts")
    .select(
      "id, module_id, modules(id, slug, quiz_number, label, description, required_count, expected_samples, sample_size_override, route_labels)"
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
      `attempt_id, question_id, order_index, answers, is_committed, is_correct, part_correct, ai_evaluation, committed_on, questions(${QUESTION_REVEAL_COLUMNS})`
    )
    .in("attempt_id", attemptIds)
    .order("order_index", { ascending: true });
  if (iErr) throw iErr;

  type HistoryItemRow = ItemJoinRow & { attempt_id: string; committed_on: string | null };
  const byAttempt = new Map<string, HistoryItemRow[]>();
  for (const raw of (itemData ?? []) as unknown as HistoryItemRow[]) {
    if (!byAttempt.has(raw.attempt_id)) byAttempt.set(raw.attempt_id, []);
    byAttempt.get(raw.attempt_id)!.push(raw);
  }

  const out: PastAttempt[] = withModule.map((a) => {
    const m = a.modules!;
    const rows = byAttempt.get(a.id) ?? [];
    const committed = rows.filter((r) => r.is_committed);
    // R per attempt, from ITS OWN persisted pool (item count) — an old
    // attempt's pool may differ from what the module would deal today.
    const poolSize = rows.length;
    const rTotal = requiredTotal(m, poolSize);
    let last: string | null = null;
    for (const r of committed) {
      // Date-only strings ("YYYY-MM-DD") compare lexicographically = chronologically.
      if (r.committed_on && (!last || r.committed_on > last)) last = r.committed_on;
    }
    return {
      attempt_id: a.id,
      module: toClientModule(m, poolSize),
      homework_committed: committed.filter((r) => r.order_index < rTotal).length,
      pool_committed: committed.length,
      pool_size: poolSize,
      last_committed_on: last,
      // History shows only what the student already saw: committed items.
      items: committed.map((r) => toClientItem(r, rTotal)),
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
    // No updated_at: attempt_items carry no time-of-day (plan §2.5); draft
    // ordering is by order_index, so the autosave clock had no consumer.
    .update({ answers: merged })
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
      `answers, is_committed, is_correct, part_correct, ai_evaluation, questions(${QUESTION_REVEAL_COLUMNS})`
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

  const hasAuto = Object.keys(partCorrect).length > 0;
  const { error: upErr } = await db
    .from("attempt_items")
    .update({
      is_committed: true,
      committed_on: todayPacificDate(), // Pacific DATE, no time-of-day (§2.5)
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
 * provider/fetch error) and `attempts` (evaluation tries for this item-answer)
 * are SERVER-ONLY diagnostics — buildReveal (strip.ts) maps any error marker to
 * eval_status "failed" and never forwards the body. There is NO `at` timestamp
 * (attempt_items carry no time-of-day — plan §2.5/§4.6); the auto-retry cadence
 * is enforced by an in-memory cooldown, not a stored clock. `prompt_version`
 * (see promptVersion in llm.ts) records which grading prompt the failed try
 * used, same as on a success.
 */
interface FailedEval {
  error: true;
  message?: string;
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
      // Per-instructor LLM billing (202618): the STUDENT'S SECTION instructor
      // pays, not the quiz author — resolved here, on the cache-miss path only,
      // so a cached grade never pays for the extra read. A null owner (or an
      // instructor with no key set) falls back to the shared key inside
      // gradeOpenParts, so this can never block a grade.
      const owner = await ownerForAttempt(attemptId);
      const graded = await gradeOpenParts(gradeInput, { owner });
      feedback = graded.feedback_markdown;
      model = graded.model;
    } catch (e) {
      console.error(`[eval] feedback failed for ${questionId}:`, e);
      const failed: FailedEval = {
        error: true,
        message: (e instanceof Error ? e.message : String(e))
          .trim()
          .slice(0, FAIL_MESSAGE_MAX),
        attempts: (opts?.priorAttempts ?? 0) + 1,
        prompt_version: promptVer,
      };
      await db
        .from("attempt_items")
        .update({ ai_evaluation: failed })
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
    })
    .eq("attempt_id", attemptId)
    .eq("question_id", questionId);
}

// Auto-retry policy (GET /api/quiz/evaluation poll): a failed eval is re-run
// automatically while attempts < MAX (OpenRouter routes across providers, so
// transient failures usually self-heal). The re-run CADENCE is throttled by an
// in-memory cooldown map (below) rather than a stored clock — attempt_items
// carry no time-of-day (plan §2.5/§4.6). The guarded conditional UPDATE remains
// the cross-instance correctness backstop (only one poller wins the clear).
export const EVAL_AUTO_RETRY_MAX_ATTEMPTS = 3;
/** Minimum wall-clock gap between auto-retries of the SAME attempt item, held
 *  in process memory (module-level, per attempt_item) — replaces the old
 *  stored-`ai_evaluated_at` age check. A cold start forgets the map, which only
 *  means the very next poll may re-kick sooner; the guarded clear still stops a
 *  stampede, so this is a throttle, not a correctness gate. */
export const EVAL_AUTO_RETRY_COOLDOWN_MS = 60_000;
const retryCooldown = new Map<string, number>(); // `${attemptId}:${questionId}` -> last-retry ms

/** Test-only: clear the in-memory auto-retry cooldown between cases (the map is
 *  module-level, so it would otherwise leak across tests reusing the same ids). */
export function __resetEvalRetryCooldown(): void {
  retryCooldown.clear();
}

/** Read the item's stored failure marker; null when there is none (no eval yet,
 *  or a successful one). Legacy bare {error:true} rows count as 1 attempt. */
async function readFailedEval(
  attemptId: string,
  questionId: string
): Promise<{ attempts: number } | null> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("attempt_items")
    .select("ai_evaluation")
    .eq("attempt_id", attemptId)
    .eq("question_id", questionId)
    .maybeSingle();
  if (error) throw error;
  const row = data as {
    ai_evaluation: FailedEval | { feedback_markdown?: string } | null;
  } | null;
  const ev = row?.ai_evaluation;
  if (!ev || !("error" in ev) || !ev.error) return null;
  return { attempts: typeof ev.attempts === "number" ? ev.attempts : 1 };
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
    .update({ ai_evaluation: null })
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
 * a failure with attempts < EVAL_AUTO_RETRY_MAX_ATTEMPTS whose last in-process
 * retry (if any) is older than EVAL_AUTO_RETRY_COOLDOWN_MS. The in-memory
 * cooldown throttles the cadence (attempt_items store no clock); the guarded
 * clear ensures only one of many concurrent pollers actually re-runs the grade.
 */
export async function retryFailedEvaluation(
  attemptId: string,
  questionId: string
): Promise<void> {
  const failed = await readFailedEval(attemptId, questionId);
  if (!failed) return;
  if (failed.attempts >= EVAL_AUTO_RETRY_MAX_ATTEMPTS) return;
  const key = `${attemptId}:${questionId}`;
  const last = retryCooldown.get(key);
  if (last !== undefined && Date.now() - last < EVAL_AUTO_RETRY_COOLDOWN_MS) {
    return; // retried too recently in this process — let the blip pass
  }
  if (!(await clearIfStillFailed(attemptId, questionId))) return; // lost the race
  retryCooldown.set(key, Date.now()); // record the retry we're about to run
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
    .update({ ai_evaluation: null, ai_model: null })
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
    .update({ answers: blanked, ai_evaluation: null, ai_model: null })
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
      `is_committed, is_correct, part_correct, ai_evaluation, questions(${QUESTION_REVEAL_COLUMNS})`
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
  });
}
