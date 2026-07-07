import { describe, it, expect, vi, beforeEach } from "vitest";

// Quiz-engine tests (mocked DB — NEVER the live one). The old app's
// attempt.test.ts covered resolveStudentById, which now lives in
// core/identity (tested there). Here we cover the engine seams that changed
// in the port: loadQuizContext (identity -> module + attempt) and the NEW
// listPastAttempts (plan §4 — powers /me history).

interface QueryCall {
  table: string;
  op: "select" | "insert";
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

import { loadQuizContext, listPastAttempts } from "./attempt";
import type { StudentIdentity } from "../core/identity";

beforeEach(() => {
  calls.length = 0;
  resolver = () => ({ data: null });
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
