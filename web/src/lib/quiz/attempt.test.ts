import { describe, it, expect, vi, beforeEach } from "vitest";

// Quiz-engine tests (mocked DB — NEVER the live one). The old app's
// attempt.test.ts covered resolveStudentById, which now lives in
// core/identity (tested there). Here we cover the engine seams that changed
// in the port: loadQuizContext (identity -> module + attempt) and the NEW
// listPastAttempts (plan §4 — powers /me history).

interface QueryCall {
  table: string;
  op: "select" | "insert" | "update" | "delete" | "upsert";
  filters: Record<string, unknown>;
  inFilters: Record<string, unknown[]>;
  values?: unknown;
  columns?: string;
  selectOpts?: Record<string, unknown>;
}

interface QueryResult {
  data?: unknown;
  count?: number | null;
  error?: { message: string } | null;
}

let resolver: (call: QueryCall) => QueryResult;
const calls: QueryCall[] = [];

function makeBuilder(table: string) {
  const call: QueryCall = { table, op: "select", filters: {}, inFilters: {} };
  const resolve = () => {
    calls.push(call);
    return { data: null, count: null, error: null, ...resolver(call) };
  };
  const b = {
    select(cols: string, opts?: Record<string, unknown>) {
      call.columns = cols;
      call.selectOpts = opts;
      return b;
    },
    insert(values: unknown) {
      call.op = "insert";
      call.values = values;
      return b;
    },
    update(values: unknown) {
      call.op = "update";
      call.values = values;
      return b;
    },
    upsert(values: unknown, opts?: Record<string, unknown>) {
      call.op = "upsert";
      call.values = values;
      call.selectOpts = opts;
      return b;
    },
    delete() {
      call.op = "delete";
      return b;
    },
    eq(k: string, v: unknown) {
      call.filters[k] = v;
      return b;
    },
    in(k: string, v: unknown[]) {
      call.inFilters[k] = v;
      return b;
    },
    order() {
      return b;
    },
    maybeSingle: async () => resolve(),
    single: async () => resolve(),
    then(onF: (v: QueryResult) => unknown, onR?: (e: unknown) => unknown) {
      return Promise.resolve(resolve()).then(onF, onR);
    },
  };
  return b;
}

vi.mock("../db", () => ({
  getServiceClient: () => ({ from: (table: string) => makeBuilder(table) }),
}));

// Mock ONLY the OpenRouter call; answerHash and friends stay real so cache-key
// assertions use the production hashing.
const gradeMock = vi.fn();
vi.mock("./llm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./llm")>();
  return { ...actual, gradeShortAnswer: (...a: unknown[]) => gradeMock(...a) };
});

import {
  loadQuizContext,
  listPastAttempts,
  evaluateItem,
  clearFailedEvaluation,
  retryFailedEvaluation,
  forceReevaluate,
} from "./attempt";
import { answerHash, promptVersion } from "./llm";
import type { StudentIdentity } from "../core/identity";

beforeEach(() => {
  calls.length = 0;
  resolver = () => ({ data: null });
  gradeMock.mockReset();
});

const identity: StudentIdentity = {
  access_code_id: "ac1",
  student_id: "st1",
  name: "Ada",
  email: "ada@usc.edu",
  section_id: "mon_wed",
  active_module_id: "m3",
  is_preview: false,
};

const MODULE_ROW = {
  id: "m3",
  slug: "quiz-03",
  quiz_number: 3,
  label: "Quiz 3 — Loops",
  description: null,
  blueprint: [],
  required_count: 2,
};

// ---------------------------------------------------------------------------
// loadQuizContext.
// ---------------------------------------------------------------------------

describe("loadQuizContext (identity -> module + attempt)", () => {
  it("returns null (no DB call) when the identity has no active module", async () => {
    const ctx = await loadQuizContext({ ...identity, active_module_id: null });
    expect(ctx).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it("returns null when the active module row is gone", async () => {
    resolver = (call) => {
      expect(call.table).toBe("modules");
      return { data: null };
    };
    expect(await loadQuizContext(identity)).toBeNull();
  });

  it("loads the module and resumes the existing attempt (pool already persisted)", async () => {
    resolver = (call) => {
      if (call.table === "modules") {
        expect(call.filters.id).toBe("m3");
        return { data: MODULE_ROW };
      }
      if (call.table === "attempts") {
        expect(call.filters.student_id).toBe("st1");
        expect(call.filters.module_id).toBe("m3");
        return { data: { id: "at1", student_id: "st1", module_id: "m3" } };
      }
      if (call.table === "attempt_items") {
        // the "did we persist the pool yet" head-count
        expect(call.selectOpts).toMatchObject({ count: "exact", head: true });
        return { count: 12 };
      }
      throw new Error(`unexpected table ${call.table}`);
    };
    const ctx = await loadQuizContext(identity);
    expect(ctx).not.toBeNull();
    expect(ctx!.module.quiz_number).toBe(3);
    expect(ctx!.attempt.id).toBe("at1");
    // Existing pool -> no insert into attempt_items.
    expect(calls.some((c) => c.table === "attempt_items" && c.op === "insert")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// listPastAttempts (NEW — plan §4). Attempts are unique(student_id, module_id)
// and never deleted; content joins the LIVE questions rows.
// ---------------------------------------------------------------------------

const Q_MCQ = {
  id: "q1",
  type: "mcq" as const,
  prompt: "What prints?",
  choices: [
    { id: "a", text: "1" },
    { id: "b", text: "2" },
  ],
  topic_group: "mcq-debug",
  inputs: null,
  correct_choice: "b",
  explanation: "because reasons",
  choice_explanations: { a: "no", b: "yes" },
  ideal_answer: null,
};

const Q_SA = {
  id: "q2",
  type: "short_answer" as const,
  prompt: "Explain aliasing.",
  choices: null,
  topic_group: "python-core",
  inputs: null,
  correct_choice: null,
  explanation: null,
  choice_explanations: null,
  ideal_answer: "Both names point at one object.",
};

function historyResolver() {
  return (call: QueryCall): QueryResult => {
    if (call.table === "attempts") {
      expect(call.filters.student_id).toBe("st1");
      return {
        data: [
          {
            id: "at2",
            module_id: "m2",
            modules: {
              id: "m2",
              slug: "quiz-02",
              quiz_number: 2,
              label: "Quiz 2",
              description: null,
              required_count: 2,
            },
          },
          {
            id: "at1",
            module_id: "m1",
            modules: {
              id: "m1",
              slug: "quiz-01",
              quiz_number: 1,
              label: "Quiz 1",
              description: null,
              required_count: 1,
            },
          },
        ],
      };
    }
    if (call.table === "attempt_items") {
      expect(call.inFilters.attempt_id).toEqual(["at2", "at1"]);
      return {
        data: [
          // at2: one committed MCQ (homework slot), one uncommitted draft.
          {
            attempt_id: "at2",
            question_id: "q1",
            order_index: 0,
            answer_text: null,
            selected_choice: "a",
            is_committed: true,
            is_correct: false,
            ai_evaluation: null,
            ai_evaluated_at: null,
            committed_at: "2026-09-02T10:00:00Z",
            questions: Q_MCQ,
          },
          {
            attempt_id: "at2",
            question_id: "q2",
            order_index: 1,
            answer_text: "draft only",
            selected_choice: null,
            is_committed: false,
            is_correct: null,
            ai_evaluation: null,
            ai_evaluated_at: null,
            committed_at: null,
            questions: Q_SA,
          },
          // at1: one committed, evaluated short answer beyond the homework set.
          {
            attempt_id: "at1",
            question_id: "q2",
            order_index: 3,
            answer_text: "they share a reference",
            selected_choice: null,
            is_committed: true,
            is_correct: null,
            ai_evaluation: { feedback_markdown: "nice" },
            ai_evaluated_at: "2026-08-30T12:00:00Z",
            committed_at: "2026-08-30T11:59:00Z",
            questions: Q_SA,
          },
        ],
      };
    }
    throw new Error(`unexpected table ${call.table}`);
  };
}

describe("listPastAttempts", () => {
  it("returns [] when the student has no attempts", async () => {
    resolver = (call) => {
      expect(call.table).toBe("attempts");
      return { data: [] };
    };
    expect(await listPastAttempts("st1")).toEqual([]);
    // No second (attempt_items) query fired.
    expect(calls).toHaveLength(1);
  });

  it("maps attempts to history entries sorted by quiz_number, committed items only", async () => {
    resolver = historyResolver();
    const past = await listPastAttempts("st1");

    expect(past.map((p) => p.module.quiz_number)).toEqual([1, 2]); // sorted ascending
    // ONE batched attempt_items read (no per-attempt N+1).
    expect(calls.filter((c) => c.table === "attempt_items")).toHaveLength(1);

    const [q1, q2] = past;
    // Quiz 1: the committed item sits beyond required_count -> extra practice.
    expect(q1.attempt_id).toBe("at1");
    expect(q1.pool_committed).toBe(1);
    expect(q1.homework_committed).toBe(0);
    expect(q1.pool_size).toBe(1);
    expect(q1.last_committed_at).toBe("2026-08-30T11:59:00Z");
    expect(q1.items).toHaveLength(1);
    expect(q1.items[0].question.is_homework).toBe(false);
    expect(q1.items[0].reveal?.eval_status).toBe("done");
    expect(q1.items[0].reveal?.ai_evaluation?.feedback_markdown).toBe("nice");
    expect(q1.items[0].reveal?.ideal_answer).toBe("Both names point at one object.");

    // Quiz 2: only the COMMITTED item appears; the draft stays private history.
    expect(q2.attempt_id).toBe("at2");
    expect(q2.pool_committed).toBe(1);
    expect(q2.homework_committed).toBe(1); // order_index 0 < required_count 2
    expect(q2.pool_size).toBe(2); // pool size still counts every persisted item
    expect(q2.items).toHaveLength(1);
    expect(q2.items[0].question.id).toBe("q1");
    expect(q2.items[0].is_committed).toBe(true);
    expect(q2.items[0].reveal?.correct_choice).toBe("b");
    expect(q2.items[0].reveal?.choice_explanations).toEqual({ a: "no", b: "yes" });
  });

  it("skips attempts whose module join is gone and never selects/emits the rubric", async () => {
    resolver = (call) => {
      if (call.table === "attempts") {
        // Every column list in the history path must exclude `rubric`.
        expect(call.columns).not.toContain("rubric");
        return {
          data: [
            { id: "at9", module_id: "gone", modules: null },
            {
              id: "at1",
              module_id: "m1",
              modules: {
                id: "m1",
                slug: "quiz-01",
                quiz_number: 1,
                label: "Quiz 1",
                description: null,
                required_count: 1,
              },
            },
          ],
        };
      }
      if (call.table === "attempt_items") {
        expect(call.columns).not.toContain("rubric");
        expect(call.inFilters.attempt_id).toEqual(["at1"]); // at9 dropped
        return { data: [] };
      }
      throw new Error(`unexpected table ${call.table}`);
    };
    const past = await listPastAttempts("st1");
    expect(past).toHaveLength(1);
    expect(past[0].attempt_id).toBe("at1");
    expect(past[0].items).toEqual([]);
    expect(JSON.stringify(past)).not.toContain("rubric");
  });
});

// ---------------------------------------------------------------------------
// evaluateItem failure detail + eval_cache hygiene, the guarded failed-eval
// clear, the auto-retry policy, and the admin force re-eval.
// ---------------------------------------------------------------------------

// A committed short-answer item as evaluateItem selects it (with question join).
const EVAL_ITEM_ROW = {
  answer_text: "they share a reference",
  is_committed: true,
  ai_evaluation: null,
  questions: {
    type: "short_answer",
    prompt: "Explain aliasing.",
    ideal_answer: "Both names point at one object.",
    rubric: "the secret rubric",
    inputs: null,
  },
};

/** Dispatch attempt_items reads by the columns each caller selects. */
function isEvalItemSelect(call: QueryCall) {
  return call.table === "attempt_items" && call.op === "select" && (call.columns ?? "").includes("questions(");
}
function isFailureRead(call: QueryCall) {
  return (
    call.table === "attempt_items" &&
    call.op === "select" &&
    (call.columns ?? "").includes("ai_evaluated_at") &&
    !(call.columns ?? "").includes("questions(")
  );
}
function isGuardedClear(call: QueryCall) {
  return (
    call.table === "attempt_items" &&
    call.op === "update" &&
    call.filters["ai_evaluation->>error"] === "true"
  );
}

describe("evaluateItem: failure detail + eval_cache hygiene", () => {
  it("stores {error, message<=300, at, attempts:1} on failure and NEVER writes eval_cache", async () => {
    gradeMock.mockRejectedValue(new Error(`OpenRouter HTTP 502 ${"x".repeat(400)}`));
    resolver = (call) => {
      if (isEvalItemSelect(call)) return { data: EVAL_ITEM_ROW };
      if (call.table === "eval_cache" && call.op === "select") return { data: null };
      if (call.table === "attempt_items" && call.op === "update") return { data: [] };
      throw new Error(`unexpected ${call.table} ${call.op}`);
    };
    await evaluateItem("at1", "q2");

    const write = calls.find((c) => c.table === "attempt_items" && c.op === "update")!;
    const ev = (write.values as { ai_evaluation: { error: boolean; message: string; at: string; attempts: number; prompt_version: string } })
      .ai_evaluation;
    expect(ev.error).toBe(true);
    expect(ev.message).toContain("OpenRouter HTTP 502");
    expect(ev.message.length).toBeLessThanOrEqual(300);
    expect(Number.isNaN(Date.parse(ev.at))).toBe(false);
    expect(ev.attempts).toBe(1);
    // Provenance: the failure records which grading prompt was in force too.
    expect(ev.prompt_version).toBe(
      promptVersion({
        rubric: EVAL_ITEM_ROW.questions.rubric,
        idealAnswer: EVAL_ITEM_ROW.questions.ideal_answer,
      })
    );
    // The failure must not poison the cross-student cache: reads only.
    expect(calls.filter((c) => c.table === "eval_cache").every((c) => c.op === "select")).toBe(true);
  });

  it("carries priorAttempts into the failure marker (retry counting is cumulative)", async () => {
    gradeMock.mockRejectedValue(new Error("boom"));
    resolver = (call) => {
      if (isEvalItemSelect(call)) return { data: EVAL_ITEM_ROW };
      if (call.table === "eval_cache" && call.op === "select") return { data: null };
      if (call.table === "attempt_items" && call.op === "update") return { data: [] };
      throw new Error(`unexpected ${call.table} ${call.op}`);
    };
    await evaluateItem("at1", "q2", { priorAttempts: 2 });
    const write = calls.find((c) => c.table === "attempt_items" && c.op === "update")!;
    expect((write.values as { ai_evaluation: { attempts: number } }).ai_evaluation.attempts).toBe(3);
  });

  it("a successful grade IS cached (upsert) and stored on the item", async () => {
    gradeMock.mockResolvedValue({ feedback_markdown: "nice work", model: "m1" });
    resolver = (call) => {
      if (isEvalItemSelect(call)) return { data: EVAL_ITEM_ROW };
      if (call.table === "eval_cache") return { data: null };
      if (call.table === "attempt_items" && call.op === "update") return { data: [] };
      throw new Error(`unexpected ${call.table} ${call.op}`);
    };
    await evaluateItem("at1", "q2");
    const upsert = calls.find((c) => c.table === "eval_cache" && c.op === "upsert")!;
    expect(upsert.values).toMatchObject({
      question_id: "q2",
      answer_hash: answerHash("they share a reference"),
      feedback_markdown: "nice work",
      model: "m1",
    });
    const write = calls.find((c) => c.table === "attempt_items" && c.op === "update")!;
    expect(write.values).toMatchObject({
      // prompt_version rides inside ai_evaluation (server-only provenance)…
      ai_evaluation: {
        feedback_markdown: "nice work",
        prompt_version: promptVersion({
          rubric: EVAL_ITEM_ROW.questions.rubric,
          idealAnswer: EVAL_ITEM_ROW.questions.ideal_answer,
        }),
      },
      ai_model: "m1",
    });
    // …but never in the cross-student eval_cache row (feedback + model only).
    expect(Object.keys(upsert.values as object).sort()).toEqual(
      ["answer_hash", "feedback_markdown", "model", "question_id"]
    );
  });
});

describe("clearFailedEvaluation (guarded clear)", () => {
  it("no-ops on a successful eval: nothing is cleared", async () => {
    resolver = (call) => {
      if (isFailureRead(call)) return { data: { ai_evaluation: { feedback_markdown: "good" }, ai_evaluated_at: "2026-07-01T00:00:00Z" } };
      throw new Error(`unexpected ${call.table} ${call.op}`);
    };
    expect(await clearFailedEvaluation("at1", "q2")).toEqual({ cleared: false, priorAttempts: 0 });
    expect(calls.some((c) => c.op === "update")).toBe(false);
  });

  it("clears via ONE conditional update (ai_evaluation->>error guard) and reports prior attempts", async () => {
    resolver = (call) => {
      if (isFailureRead(call)) {
        return {
          data: {
            ai_evaluation: { error: true, message: "m", at: "2026-07-07T00:00:00Z", attempts: 2 },
            ai_evaluated_at: "2026-07-07T00:00:00Z",
          },
        };
      }
      if (isGuardedClear(call)) return { data: [{ question_id: "q2" }] };
      throw new Error(`unexpected ${call.table} ${call.op}`);
    };
    expect(await clearFailedEvaluation("at1", "q2")).toEqual({ cleared: true, priorAttempts: 2 });
    const clear = calls.find(isGuardedClear)!;
    expect(clear.values).toMatchObject({ ai_evaluation: null, ai_evaluated_at: null });
  });

  it("legacy bare {error:true} counts as 1 attempt; losing the clear race reports cleared:false", async () => {
    resolver = (call) => {
      if (isFailureRead(call)) return { data: { ai_evaluation: { error: true }, ai_evaluated_at: "2026-06-01T00:00:00Z" } };
      if (isGuardedClear(call)) return { data: [] }; // another caller already cleared it
      throw new Error(`unexpected ${call.table} ${call.op}`);
    };
    expect(await clearFailedEvaluation("at1", "q2")).toEqual({ cleared: false, priorAttempts: 1 });
  });
});

describe("retryFailedEvaluation (auto-retry policy)", () => {
  const OLD = new Date(Date.now() - 60_000).toISOString();

  function failureRow(attempts: number | undefined, at: string) {
    return {
      ai_evaluation:
        attempts === undefined ? { error: true } : { error: true, message: "m", at, attempts },
      ai_evaluated_at: at,
    };
  }

  it("does nothing when the eval succeeded", async () => {
    resolver = (call) => {
      if (isFailureRead(call)) return { data: { ai_evaluation: { feedback_markdown: "ok" }, ai_evaluated_at: OLD } };
      throw new Error(`unexpected ${call.table} ${call.op}`);
    };
    await retryFailedEvaluation("at1", "q2");
    expect(calls.some((c) => c.op === "update")).toBe(false);
    expect(gradeMock).not.toHaveBeenCalled();
  });

  it("does nothing at the attempt cap (attempts >= 3)", async () => {
    resolver = (call) => {
      if (isFailureRead(call)) return { data: failureRow(3, OLD) };
      throw new Error(`unexpected ${call.table} ${call.op}`);
    };
    await retryFailedEvaluation("at1", "q2");
    expect(calls.some((c) => c.op === "update")).toBe(false);
  });

  it("does nothing while the failure is fresher than the min age", async () => {
    resolver = (call) => {
      if (isFailureRead(call)) return { data: failureRow(1, new Date().toISOString()) };
      throw new Error(`unexpected ${call.table} ${call.op}`);
    };
    await retryFailedEvaluation("at1", "q2");
    expect(calls.some((c) => c.op === "update")).toBe(false);
  });

  it("old failure under the cap: guarded clear wins, re-eval runs, attempts carries forward", async () => {
    gradeMock.mockRejectedValue(new Error("still down"));
    resolver = (call) => {
      if (isFailureRead(call)) return { data: failureRow(1, OLD) };
      if (isGuardedClear(call)) return { data: [{ question_id: "q2" }] };
      if (isEvalItemSelect(call)) return { data: EVAL_ITEM_ROW };
      if (call.table === "eval_cache" && call.op === "select") return { data: null };
      if (call.table === "attempt_items" && call.op === "update") return { data: [] };
      throw new Error(`unexpected ${call.table} ${call.op}`);
    };
    await retryFailedEvaluation("at1", "q2");
    expect(gradeMock).toHaveBeenCalledTimes(1);
    // The new failure marker records this as try #2 — retries stay bounded at 3.
    const write = calls.find((c) => c.table === "attempt_items" && c.op === "update" && !isGuardedClear(c))!;
    expect((write.values as { ai_evaluation: { attempts: number } }).ai_evaluation.attempts).toBe(2);
  });

  it("legacy bare {error:true} (attempts unknown) is retryable once old enough", async () => {
    gradeMock.mockResolvedValue({ feedback_markdown: "healed", model: "m1" });
    resolver = (call) => {
      if (isFailureRead(call)) return { data: failureRow(undefined, OLD) };
      if (isGuardedClear(call)) return { data: [{ question_id: "q2" }] };
      if (isEvalItemSelect(call)) return { data: EVAL_ITEM_ROW };
      if (call.table === "eval_cache") return { data: null };
      if (call.table === "attempt_items" && call.op === "update") return { data: [] };
      throw new Error(`unexpected ${call.table} ${call.op}`);
    };
    await retryFailedEvaluation("at1", "q2");
    expect(gradeMock).toHaveBeenCalledTimes(1);
  });

  it("losing the guarded clear race means NO re-eval (no stampede)", async () => {
    resolver = (call) => {
      if (isFailureRead(call)) return { data: failureRow(1, OLD) };
      if (isGuardedClear(call)) return { data: [] }; // a concurrent poller won
      throw new Error(`unexpected ${call.table} ${call.op}`);
    };
    await retryFailedEvaluation("at1", "q2");
    expect(gradeMock).not.toHaveBeenCalled();
  });
});

describe("forceReevaluate (admin force re-eval)", () => {
  it("deletes the eval_cache row, clears the item, re-grades, and reports the fresh state", async () => {
    gradeMock.mockResolvedValue({ feedback_markdown: "fresh feedback", model: "m2" });
    let itemSelects = 0;
    resolver = (call) => {
      if (call.table === "questions") return { data: { module_id: "m1", type: "short_answer" } };
      if (call.table === "attempts") return { data: { id: "at1", student_id: "st1", module_id: "m1" } };
      if (call.table === "attempt_items" && call.op === "select" && (call.columns ?? "").includes("is_committed") && !(call.columns ?? "").includes("questions(")) {
        return { data: { answer_text: "they share a reference", is_committed: true } };
      }
      if (call.table === "eval_cache" && call.op === "delete") return { data: [] };
      if (call.table === "eval_cache" && call.op === "upsert") return { data: [] };
      if (call.table === "attempt_items" && call.op === "update") return { data: [] };
      if (isEvalItemSelect(call)) return { data: EVAL_ITEM_ROW };
      if (call.table === "eval_cache" && call.op === "select") return { data: null };
      if (call.table === "attempt_items" && call.op === "select" && (call.columns ?? "").trim() === "ai_evaluation") {
        itemSelects += 1;
        return { data: { ai_evaluation: { feedback_markdown: "fresh feedback" } } };
      }
      throw new Error(`unexpected ${call.table} ${call.op} (${call.columns})`);
    };

    const r = await forceReevaluate("st1", "q2");
    expect(r).toEqual({ ok: true, eval_status: "done", feedback_markdown: "fresh feedback" });
    expect(itemSelects).toBe(1);

    // The cache row for THIS (question, answer) was deleted before re-grading.
    const del = calls.find((c) => c.table === "eval_cache" && c.op === "delete")!;
    expect(del.filters).toEqual({
      question_id: "q2",
      answer_hash: answerHash("they share a reference"),
    });
    const deleteIdx = calls.indexOf(del);
    const gradeCacheReadIdx = calls.findIndex((c) => c.table === "eval_cache" && c.op === "select");
    expect(deleteIdx).toBeLessThan(gradeCacheReadIdx);

    // The clear wipes eval + model + timestamp so evaluateItem re-runs.
    const clear = calls.find((c) => c.table === "attempt_items" && c.op === "update")!;
    expect(clear.values).toEqual({ ai_evaluation: null, ai_model: null, ai_evaluated_at: null });
    expect(gradeMock).toHaveBeenCalledTimes(1);
  });

  it("unknown question -> not_found; mcq -> not_evaluable; uncommitted -> not_evaluable", async () => {
    resolver = (call) => {
      if (call.table === "questions") return { data: null };
      throw new Error(`unexpected ${call.table}`);
    };
    expect(await forceReevaluate("st1", "ghost")).toEqual({ ok: false, error: "not_found" });

    resolver = (call) => {
      if (call.table === "questions") return { data: { module_id: "m1", type: "mcq" } };
      throw new Error(`unexpected ${call.table}`);
    };
    expect(await forceReevaluate("st1", "q1")).toEqual({ ok: false, error: "not_evaluable" });

    resolver = (call) => {
      if (call.table === "questions") return { data: { module_id: "m1", type: "short_answer" } };
      if (call.table === "attempts") return { data: { id: "at1", student_id: "st1", module_id: "m1" } };
      if (call.table === "attempt_items") return { data: { answer_text: "draft", is_committed: false } };
      throw new Error(`unexpected ${call.table}`);
    };
    expect(await forceReevaluate("st1", "q2")).toEqual({ ok: false, error: "not_evaluable" });
    expect(calls.some((c) => c.op === "delete")).toBe(false);
    expect(gradeMock).not.toHaveBeenCalled();
  });
});
