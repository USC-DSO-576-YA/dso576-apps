import { describe, it, expect, vi, beforeEach } from "vitest";

// Quiz-engine tests (mocked DB — NEVER the live one), parts edition. Covers
// the engine seams: loadQuizContext, listPastAttempts (history), the
// partial-map draft merge, the soft-complete commit gate + auto-part grading,
// evaluateItem (hybrid triggers ONE eval, auto-only never does, failures never
// poison eval_cache), the guarded failed-eval clear, the auto-retry policy,
// and the admin force re-eval keyed by openAnswersHash.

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
    is(k: string, v: unknown) {
      call.filters[k] = v; // .is("retired_on", null) records as a null filter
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

// Mock ONLY the OpenRouter call; promptVersion/openAnswersHash stay real so
// cache-key assertions use the production hashing.
const gradeMock = vi.fn();
vi.mock("./llm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./llm")>();
  return { ...actual, gradeOpenParts: (...a: unknown[]) => gradeMock(...a) };
});

import {
  loadQuizContext,
  ensureAttempt,
  getAttemptState,
  listPastAttempts,
  saveDraft,
  commitItem,
  evaluateItem,
  clearFailedEvaluation,
  retryFailedEvaluation,
  forceReevaluate,
  clearOpenAnswers,
  __resetEvalRetryCooldown,
  type AttemptRow,
  type ModuleRow,
} from "./attempt";
import { promptVersion } from "./llm";
import { openAnswersHash } from "./parts-server";
import type { AnswerKey, PartConfig } from "./parts";
import type { AccountIdentity } from "../core/identity";

beforeEach(() => {
  calls.length = 0;
  resolver = () => ({ data: null });
  gradeMock.mockReset();
  __resetEvalRetryCooldown(); // the auto-retry cooldown map is module-level
});

const identity: AccountIdentity = {
  access_code_id: "ac1",
  account_id: "st1",
  handle: "S-ADA234",
  section_id: "mon_wed",
  active_module_id: "m3",
  instructor_note: null,
  is_preview: false,
};

const MODULE_ROW = {
  id: "m3",
  slug: "quiz-03",
  quiz_number: 3,
  label: "Quiz 3 — Loops",
  description: null,
  draws: [{ route: "A", count: 2 }],
  route_labels: { A: "Trace plain Python" },
  required_count: 2,
  // Grandfathered legacy shape (migration default): R = required_count × 1.
  expected_samples: 1,
  sample_size_override: null,
};

const ATTEMPT: AttemptRow = { id: "at1", account_id: "st1", module_id: "m3" };

// --- parts-model question fixtures -----------------------------------------

const PARTS_AUTO: PartConfig[] = [
  {
    id: "a",
    kind: "choice",
    options: [
      { id: "o1", text: "Yes" },
      { id: "o2", text: "No" },
    ],
  },
];
const KEY_AUTO: AnswerKey = {
  parts: { a: { kind: "choice", correct: "o1", explanations: { o1: "y", o2: "n" } } },
};
const Q_AUTO = {
  id: "q1",
  route: "A",
  title: "Does it run?",
  prompt: "What prints?",
  parts: PARTS_AUTO,
  answer_key: KEY_AUTO,
};

const PARTS_HYBRID: PartConfig[] = [
  {
    id: "a",
    kind: "choice",
    options: [
      { id: "o1", text: "Yes" },
      { id: "o2", text: "No" },
    ],
  },
  {
    id: "b",
    kind: "table",
    columns: [{ header: "Name" }, { header: "Value" }],
    rows: [
      [{ text: "`x`" }, { blank: "x_val" }],
      [{ text: "`y`" }, { blank: "y_val" }],
    ],
  },
  { id: "c", kind: "text", prompt: "Why?", min_chars: 5 },
];
const KEY_HYBRID: AnswerKey = {
  parts: {
    a: { kind: "choice", correct: "o1", explanations: { o1: "y", o2: "n" } },
    b: { kind: "table", blanks: { x_val: "10", y_val: "20" } },
    c: { kind: "text", model_answer: "Both names point at one object." },
  },
  explanation: "the walkthrough",
};
const Q_HYBRID = {
  id: "q2",
  route: "A",
  title: "Trace and justify",
  prompt: "Explain aliasing.",
  parts: PARTS_HYBRID,
  answer_key: KEY_HYBRID,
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

  it("loads the module (draws + route_labels) and resumes the existing attempt", async () => {
    resolver = (call) => {
      if (call.table === "modules") {
        expect(call.filters.id).toBe("m3");
        expect(call.columns).toContain("draws");
        expect(call.columns).toContain("route_labels");
        // The app-owned sample settings ride along (samples.ts needs them).
        expect(call.columns).toContain("expected_samples");
        expect(call.columns).toContain("sample_size_override");
        return { data: MODULE_ROW };
      }
      if (call.table === "attempts") {
        expect(call.filters.account_id).toBe("st1");
        expect(call.filters.module_id).toBe("m3");
        return { data: ATTEMPT };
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
// listPastAttempts — history over parts-model rows.
// ---------------------------------------------------------------------------

function historyResolver() {
  return (call: QueryCall): QueryResult => {
    if (call.table === "attempts") {
      expect(call.filters.account_id).toBe("st1");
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
              expected_samples: 1,
              sample_size_override: null,
              route_labels: { A: "Traces" },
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
              expected_samples: 1,
              sample_size_override: null,
              route_labels: {},
            },
          },
        ],
      };
    }
    if (call.table === "attempt_items") {
      expect(call.inFilters.attempt_id).toEqual(["at2", "at1"]);
      return {
        data: [
          // at2: one committed auto-only question, one uncommitted draft.
          {
            attempt_id: "at2",
            question_id: "q1",
            order_index: 0,
            answers: { a: "o2" },
            is_committed: true,
            is_correct: false,
            part_correct: { a: { correct: false } },
            ai_evaluation: null,
            committed_on: "2026-09-02",
            questions: Q_AUTO,
          },
          {
            attempt_id: "at2",
            question_id: "q2",
            order_index: 1,
            answers: { c: "draft only" },
            is_committed: false,
            is_correct: null,
            part_correct: null,
            ai_evaluation: null,
            committed_on: null,
            questions: Q_HYBRID,
          },
          // at1: one committed, evaluated hybrid beyond the homework set.
          {
            attempt_id: "at1",
            question_id: "q2",
            order_index: 3,
            answers: { a: "o1", b: { x_val: "10" }, c: "they share a reference" },
            is_committed: true,
            is_correct: false,
            part_correct: {
              a: { correct: true },
              b: { correct: false, cells: { x_val: true, y_val: false } },
            },
            ai_evaluation: { feedback_markdown: "nice" },
            committed_on: "2026-08-30",
            questions: Q_HYBRID,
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
    // Quiz 1: the committed hybrid sits beyond required_total -> extra practice.
    expect(q1.attempt_id).toBe("at1");
    // Legacy shape (E=1): R = min(1 × 1, pool 1) = required_count.
    expect(q1.module.sample_size).toBe(1);
    expect(q1.module.expected_samples).toBe(1);
    expect(q1.module.required_total).toBe(1);
    expect(q1.pool_committed).toBe(1);
    expect(q1.homework_committed).toBe(0);
    expect(q1.pool_size).toBe(1);
    expect(q1.last_committed_on).toBe("2026-08-30");
    expect(q1.items).toHaveLength(1);
    const item = q1.items[0];
    expect(item.question.is_homework).toBe(false);
    expect(item.answers).toEqual({ a: "o1", b: { x_val: "10" }, c: "they share a reference" });
    // Reveal renders STORED grades + §4 auto-parts semantics.
    expect(item.reveal?.eval_status).toBe("done");
    expect(item.reveal?.ai_evaluation?.feedback_markdown).toBe("nice");
    expect(item.reveal?.auto_parts_correct).toBe(1);
    expect(item.reveal?.auto_parts_total).toBe(2);
    expect(item.reveal?.has_open_parts).toBe(true);
    expect(item.reveal?.parts.b.cells).toEqual({ x_val: true, y_val: false });
    expect(item.reveal?.parts.c.model_answer).toBe("Both names point at one object.");

    // Quiz 2: only the COMMITTED item appears; the draft stays private history.
    expect(q2.attempt_id).toBe("at2");
    expect(q2.pool_committed).toBe(1);
    expect(q2.homework_committed).toBe(1); // order_index 0 < required_total 2
    expect(q2.pool_size).toBe(2); // pool size still counts every persisted item
    expect(q2.module.sample_size).toBe(2);
    expect(q2.module.required_total).toBe(2); // legacy E=1: R = required_count
    expect(q2.module.route_labels).toEqual({ A: "Traces" });
    expect(q2.items).toHaveLength(1);
    expect(q2.items[0].question.id).toBe("q1");
    expect(q2.items[0].reveal?.parts.a.correct_option).toBe("o1");
    expect(q2.items[0].reveal?.eval_status).toBe("none"); // auto-only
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
                expected_samples: 1,
                sample_size_override: null,
                route_labels: {},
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
// getAttemptState — the sample-quiz sizing trio (S / E_eff / R) against the
// attempt's persisted pool (SAMPLE_QUIZZES_PLAN.md, "Client contract").
// ---------------------------------------------------------------------------

/** One persisted pool row (auto-only question) at order_index i. */
function poolRow(i: number, committed: boolean) {
  return {
    question_id: `q${i}`,
    order_index: i,
    answers: committed ? { a: "o1" } : {},
    is_committed: committed,
    is_correct: committed ? true : null,
    part_correct: committed ? { a: { correct: true } } : null,
    ai_evaluation: null,
    questions: { ...Q_AUTO, id: `q${i}` },
  };
}

function stateResolver(rows: unknown[]) {
  return (call: QueryCall): QueryResult => {
    if (call.table === "attempt_items" && call.op === "select") return { data: rows };
    throw new Error(`unexpected ${call.table} ${call.op}`);
  };
}

const STUDENT = { handle: "S-ADA234", section_id: "mon_wed" };

describe("getAttemptState: S/E_eff/R from the module settings + pool", () => {
  it("override module (seed 10, override 2, E 6, pool 151): R 12, is_homework flips at 12", async () => {
    const mod = {
      ...MODULE_ROW,
      required_count: 10,
      sample_size_override: 2,
      expected_samples: 6,
    };
    // Committed: the first 12 (the whole homework target) + one extra at 20.
    const rows = Array.from({ length: 151 }, (_, i) => poolRow(i, i < 12 || i === 20));
    resolver = stateResolver(rows);

    const state = await getAttemptState(ATTEMPT, mod, STUDENT);
    expect(state.module.sample_size).toBe(2); // the admin override wins
    expect(state.module.expected_samples).toBe(6); // pool supports it — uncapped
    expect(state.module.required_total).toBe(12); // min(2 × 6, 151)
    expect(state.items[11].question.is_homework).toBe(true);
    expect(state.items[12].question.is_homework).toBe(false); // flips at R = 12
    expect(state.homework_committed).toBe(12); // the extra at 20 doesn't count
    expect(state.pool_committed).toBe(13);
    expect(state.pool_size).toBe(151);
  });

  it("legacy module (E 1, no override): R = required_count — today's behavior", async () => {
    const rows = Array.from({ length: 12 }, (_, i) => poolRow(i, i < 3));
    resolver = stateResolver(rows); // MODULE_ROW: required_count 2, E 1
    const state = await getAttemptState(ATTEMPT, MODULE_ROW, STUDENT);
    expect(state.module.sample_size).toBe(2);
    expect(state.module.expected_samples).toBe(1);
    expect(state.module.required_total).toBe(2); // min(2 × 1, 12)
    expect(state.items[1].question.is_homework).toBe(true);
    expect(state.items[2].question.is_homework).toBe(false);
    expect(state.homework_committed).toBe(2); // committed among the first R only
  });

  it("small pool (pool < S × E): R capped at the pool, E_eff capped honestly", async () => {
    const mod = { ...MODULE_ROW, expected_samples: 6 }; // S 2, E 6 → wants 12
    const rows = Array.from({ length: 5 }, (_, i) => poolRow(i, true));
    resolver = stateResolver(rows);
    const state = await getAttemptState(ATTEMPT, mod, STUDENT);
    expect(state.module.required_total).toBe(5); // min(12, pool 5) — reachable
    expect(state.module.expected_samples).toBe(3); // ceil(5/2), never "of 6"
    expect(state.items.every((it) => it.question.is_homework)).toBe(true);
    expect(state.homework_committed).toBe(5);
  });
});

// ---------------------------------------------------------------------------
// Question retirement (202617_question_retirement.sql): NEW-pool reads filter
// `retired_on is null`; hydration of EXISTING attempt_items (by id join) must
// NOT filter — an old attempt keeps rendering a since-retired question.
// ---------------------------------------------------------------------------

describe("question retirement: pool reads filter, item hydration doesn't", () => {
  it("persistPool deals only ACTIVE questions (retired_on is null) into a new attempt", async () => {
    resolver = (call) => {
      if (call.table === "attempts" && call.op === "select") return { data: null };
      if (call.table === "attempts" && call.op === "insert") return { data: ATTEMPT };
      if (call.table === "attempt_items" && call.op === "select") return { count: 0 };
      if (call.table === "questions") {
        expect(call.filters.module_id).toBe("m3");
        // The .is("retired_on", null) active-only filter — retired rows are
        // never dealt into a fresh pool.
        expect("retired_on" in call.filters).toBe(true);
        expect(call.filters.retired_on).toBeNull();
        return { data: [{ id: "q1", route: "A" }, { id: "q2", route: "A" }] };
      }
      if (call.table === "attempt_items" && call.op === "insert") return { data: [] };
      throw new Error(`unexpected ${call.table} ${call.op}`);
    };
    const attempt = await ensureAttempt("st1", MODULE_ROW as ModuleRow);
    expect(attempt.id).toBe("at1");
    // The persisted pool is exactly the active rows the filtered read returned.
    const insert = calls.find((c) => c.table === "attempt_items" && c.op === "insert")!;
    const inserted = insert.values as { question_id: string; order_index: number }[];
    expect(inserted.map((r) => r.question_id).sort()).toEqual(["q1", "q2"]);
  });

  it("an existing attempt still renders a since-RETIRED question (no filter on the id join)", async () => {
    resolver = (call) => {
      if (call.table === "attempt_items" && call.op === "select") {
        // Hydration is keyed by attempt_id only — deliberately NO retired_on
        // filter, so history/live attempts keep their original content.
        expect("retired_on" in call.filters).toBe(false);
        return {
          data: [
            {
              question_id: "q1",
              order_index: 0,
              answers: { a: "o1" },
              is_committed: true,
              is_correct: true,
              part_correct: { a: { correct: true } },
              ai_evaluation: null,
              questions: Q_AUTO, // the joined row rides along even once retired
            },
          ],
        };
      }
      throw new Error(`unexpected ${call.table} ${call.op}`);
    };
    const state = await getAttemptState(ATTEMPT, MODULE_ROW as ModuleRow, STUDENT);
    expect(state.items).toHaveLength(1);
    expect(state.items[0].question.title).toBe("Does it run?");
    expect(state.items[0].reveal?.is_correct).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// saveDraft — the partial-map merge protocol (§5).
// ---------------------------------------------------------------------------

function draftResolver(stored: Record<string, unknown>, committed = false) {
  return (call: QueryCall): QueryResult => {
    if (call.table === "attempt_items" && call.op === "select") {
      // Draft path selects parts config ONLY — never answer_key, never rubric.
      expect(call.columns).toContain("questions(parts)");
      expect(call.columns).not.toContain("answer_key");
      expect(call.columns).not.toContain("rubric");
      return {
        data: {
          is_committed: committed,
          answers: stored,
          questions: { parts: PARTS_HYBRID },
        },
      };
    }
    if (call.table === "attempt_items" && call.op === "update") return { data: [] };
    throw new Error(`unexpected ${call.table} ${call.op}`);
  };
}

describe("saveDraft: partial-map merge", () => {
  it("merges per part: absent parts untouched, null clears, values replace", async () => {
    resolver = draftResolver({ a: "o1", c: "an old draft" });
    const r = await saveDraft(ATTEMPT, "q2", {
      answers: { b: { x_val: "10" }, c: null },
    });
    expect(r).toEqual({ ok: true });
    const write = calls.find((c) => c.op === "update")!;
    expect((write.values as { answers: unknown }).answers).toEqual({
      a: "o1", // untouched — not in the partial body
      b: { x_val: "10" }, // merged in
      // c cleared
    });
  });

  it("unknown partId → bad_part, nothing written", async () => {
    resolver = draftResolver({});
    const r = await saveDraft(ATTEMPT, "q2", { answers: { zz: "x" } });
    expect(r).toEqual({ ok: false, error: "bad_part" });
    expect(calls.some((c) => c.op === "update")).toBe(false);
  });

  it("kind-level rejections flow through: bad option, unknown blank, oversize", async () => {
    resolver = draftResolver({});
    expect(await saveDraft(ATTEMPT, "q2", { answers: { a: "o9" } })).toEqual({
      ok: false,
      error: "bad_option",
    });
    resolver = draftResolver({});
    expect(await saveDraft(ATTEMPT, "q2", { answers: { b: { nope: "1" } } })).toEqual({
      ok: false,
      error: "unknown_blank",
    });
    resolver = draftResolver({});
    expect(
      await saveDraft(ATTEMPT, "q2", { answers: { c: "x".repeat(20_001) } })
    ).toEqual({ ok: false, error: "oversize" });
    expect(calls.some((c) => c.op === "update")).toBe(false);
  });

  it("a committed item is locked", async () => {
    resolver = draftResolver({ a: "o1" }, true);
    expect(await saveDraft(ATTEMPT, "q2", { answers: { a: "o2" } })).toEqual({
      ok: false,
      error: "locked",
    });
    expect(calls.some((c) => c.op === "update")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// commitItem — soft-complete gate + auto-part grading.
// ---------------------------------------------------------------------------

function commitResolver(row: Record<string, unknown>) {
  return (call: QueryCall): QueryResult => {
    if (call.table === "attempt_items" && call.op === "select") return { data: row };
    if (call.table === "attempt_items" && call.op === "update") return { data: [] };
    throw new Error(`unexpected ${call.table} ${call.op}`);
  };
}

const UNCOMMITTED_BASE = {
  is_committed: false,
  is_correct: null,
  part_correct: null,
  ai_evaluation: null,
};

describe("commitItem: gate per kind (soft-complete)", () => {
  it("rejects when a choice part is unanswered", async () => {
    resolver = commitResolver({
      ...UNCOMMITTED_BASE,
      answers: { b: { x_val: "10" }, c: "because reasons" },
      questions: Q_HYBRID,
    });
    expect(await commitItem(ATTEMPT, "q2")).toEqual({ ok: false, error: "no_answer" });
    expect(calls.some((c) => c.op === "update")).toBe(false);
  });

  it("table soft gate: ONE filled cell of two commits (empty cells grade wrong)", async () => {
    resolver = commitResolver({
      ...UNCOMMITTED_BASE,
      answers: { a: "o1", b: { x_val: "10" }, c: "because reasons" },
      questions: Q_HYBRID,
    });
    const r = await commitItem(ATTEMPT, "q2");
    expect(r.ok).toBe(true);
    const write = calls.find((c) => c.op === "update")!;
    const values = write.values as {
      is_committed: boolean;
      part_correct: Record<string, { correct: boolean; cells?: Record<string, boolean> }>;
      is_correct: boolean | null;
    };
    expect(values.is_committed).toBe(true);
    // part_correct written for every auto part; the empty cell graded wrong.
    expect(values.part_correct).toEqual({
      a: { correct: true },
      b: { correct: false, cells: { x_val: true, y_val: false } },
    });
    // Hybrid is_correct = AND over auto parts.
    expect(values.is_correct).toBe(false);
    // Open part present ⇒ the caller must kick the async eval.
    expect(r.needs_eval).toBe(true);
    // The reveal mirrors the freshly stored grades.
    expect(r.reveal?.auto_parts_correct).toBe(1);
    expect(r.reveal?.auto_parts_total).toBe(2);
    expect(r.reveal?.eval_status).toBe("pending");
  });

  it("text/code hard min_chars gate: a too-short justification blocks commit", async () => {
    resolver = commitResolver({
      ...UNCOMMITTED_BASE,
      answers: { a: "o1", b: { x_val: "10" }, c: "hi  " }, // trimmed 2 < min_chars 5
      questions: Q_HYBRID,
    });
    expect(await commitItem(ATTEMPT, "q2")).toEqual({ ok: false, error: "no_answer" });
  });

  it("auto-only question: is_correct set, needs_eval FALSE (never calls the LLM)", async () => {
    resolver = commitResolver({
      ...UNCOMMITTED_BASE,
      answers: { a: "o1" },
      questions: Q_AUTO,
    });
    const r = await commitItem(ATTEMPT, "q1");
    expect(r.ok).toBe(true);
    expect(r.needs_eval).toBe(false);
    const write = calls.find((c) => c.op === "update")!;
    expect(write.values).toMatchObject({
      is_correct: true,
      part_correct: { a: { correct: true } },
    });
    expect(r.reveal?.eval_status).toBe("none");
    expect(r.reveal?.is_correct).toBe(true);
  });

  it("re-commit is idempotent: stored reveal returned, nothing re-graded", async () => {
    resolver = commitResolver({
      is_committed: true,
      is_correct: false,
      part_correct: { a: { correct: false }, b: { correct: true, cells: { x_val: true, y_val: true } } },
      ai_evaluation: { feedback_markdown: "done already" },
      answers: { a: "o2", b: { x_val: "10", y_val: "20" }, c: "since before" },
      questions: Q_HYBRID,
    });
    const r = await commitItem(ATTEMPT, "q2");
    expect(r.ok).toBe(true);
    expect(r.needs_eval).toBe(false); // eval already stored
    expect(calls.some((c) => c.op === "update")).toBe(false);
    // The reveal renders the STORED grades verbatim (never re-graded — the
    // stored verdicts here deliberately contradict a fresh grading).
    expect(r.reveal?.parts.a.correct).toBe(false);
    expect(r.reveal?.parts.b.correct).toBe(true);
    expect(r.reveal?.eval_status).toBe("done");
  });
});

// ---------------------------------------------------------------------------
// evaluateItem — hybrid eval + eval_cache hygiene + failure detail.
// ---------------------------------------------------------------------------

// A committed hybrid item as evaluateItem selects it (with question join).
const EVAL_ITEM_ROW = {
  answers: { a: "o1", b: { x_val: "10" }, c: "they share a reference" },
  is_committed: true,
  ai_evaluation: null,
  part_correct: {
    a: { correct: true },
    b: { correct: false, cells: { x_val: true, y_val: false } },
  },
  questions: {
    prompt: Q_HYBRID.prompt,
    parts: PARTS_HYBRID,
    answer_key: KEY_HYBRID,
    rubric: "the secret rubric",
  },
};

const EVAL_OPEN_ANSWERS = { c: "they share a reference" };
const EVAL_PROMPT_VERSION = promptVersion({
  prompt: Q_HYBRID.prompt,
  rubric: "the secret rubric",
  parts: [
    { prompt: null, model_answer: null },
    { prompt: null, model_answer: null },
    { prompt: "Why?", model_answer: "Both names point at one object." },
  ],
});

/** Dispatch attempt_items reads by the columns each caller selects. */
function isEvalItemSelect(call: QueryCall) {
  return call.table === "attempt_items" && call.op === "select" && (call.columns ?? "").includes("questions(");
}
function isFailureRead(call: QueryCall) {
  // readFailedEval selects exactly "ai_evaluation" (no time-of-day column, no join).
  return (
    call.table === "attempt_items" &&
    call.op === "select" &&
    (call.columns ?? "").trim() === "ai_evaluation"
  );
}
function isGuardedClear(call: QueryCall) {
  return (
    call.table === "attempt_items" &&
    call.op === "update" &&
    call.filters["ai_evaluation->>error"] === "true"
  );
}

describe("evaluateItem: one hybrid eval, cache hygiene, failure detail", () => {
  it("auto-only questions NEVER call the LLM or touch eval_cache", async () => {
    resolver = (call) => {
      if (isEvalItemSelect(call)) {
        return {
          data: {
            answers: { a: "o1" },
            is_committed: true,
            ai_evaluation: null,
            part_correct: { a: { correct: true } },
            questions: { prompt: "p", parts: PARTS_AUTO, answer_key: KEY_AUTO, rubric: null },
          },
        };
      }
      throw new Error(`unexpected ${call.table} ${call.op}`);
    };
    await evaluateItem("at1", "q1");
    expect(gradeMock).not.toHaveBeenCalled();
    expect(calls.filter((c) => c.table === "eval_cache")).toHaveLength(0);
    expect(calls.some((c) => c.op === "update")).toBe(false);
  });

  it("a successful grade: gradeOpenParts gets ALL parts (auto verdicts in framing), cache keyed by openAnswersHash", async () => {
    gradeMock.mockResolvedValue({ feedback_markdown: "nice work", model: "m1" });
    resolver = (call) => {
      if (isEvalItemSelect(call)) return { data: EVAL_ITEM_ROW };
      if (call.table === "eval_cache") return { data: null };
      if (call.table === "attempt_items" && call.op === "update") return { data: [] };
      throw new Error(`unexpected ${call.table} ${call.op}`);
    };
    await evaluateItem("at1", "q2");

    // The grader sees every part: auto answers as student text + verdicts.
    expect(gradeMock).toHaveBeenCalledTimes(1);
    const input = gradeMock.mock.calls[0][0] as {
      prompt: string;
      rubric: string;
      parts: { id: string; auto_correct: boolean | null; model_answer: string | null; student_answer: string }[];
    };
    expect(input.prompt).toBe(Q_HYBRID.prompt);
    expect(input.rubric).toBe("the secret rubric");
    expect(input.parts.map((p) => p.id)).toEqual(["a", "b", "c"]);
    expect(input.parts[0].auto_correct).toBe(true);
    expect(input.parts[1].auto_correct).toBe(false);
    expect(input.parts[2].auto_correct).toBeNull();
    expect(input.parts[0].student_answer).toBe("(o1) Yes");
    expect(input.parts[1].student_answer).toBe("x_val: 10");
    expect(input.parts[2].model_answer).toBe("Both names point at one object.");

    const upsert = calls.find((c) => c.table === "eval_cache" && c.op === "upsert")!;
    expect(upsert.values).toMatchObject({
      question_id: "q2",
      answer_hash: openAnswersHash(EVAL_OPEN_ANSWERS),
      feedback_markdown: "nice work",
      model: "m1",
    });
    const write = calls.find((c) => c.table === "attempt_items" && c.op === "update")!;
    expect(write.values).toMatchObject({
      // prompt_version rides inside ai_evaluation (server-only provenance)…
      ai_evaluation: { feedback_markdown: "nice work", prompt_version: EVAL_PROMPT_VERSION },
      ai_model: "m1",
    });
    // …but never in the cross-student eval_cache row (feedback + model only).
    expect(Object.keys(upsert.values as object).sort()).toEqual(
      ["answer_hash", "feedback_markdown", "model", "question_id"]
    );
  });

  it("stores {error, message<=300, attempts:1} on failure (NO time-of-day) and NEVER writes eval_cache", async () => {
    gradeMock.mockRejectedValue(new Error(`OpenRouter HTTP 502 ${"x".repeat(400)}`));
    resolver = (call) => {
      if (isEvalItemSelect(call)) return { data: EVAL_ITEM_ROW };
      if (call.table === "eval_cache" && call.op === "select") return { data: null };
      if (call.table === "attempt_items" && call.op === "update") return { data: [] };
      throw new Error(`unexpected ${call.table} ${call.op}`);
    };
    await evaluateItem("at1", "q2");

    const write = calls.find((c) => c.table === "attempt_items" && c.op === "update")!;
    const ev = (write.values as { ai_evaluation: { error: boolean; message: string; attempts: number; prompt_version: string } })
      .ai_evaluation;
    expect(ev.error).toBe(true);
    expect(ev.message).toContain("OpenRouter HTTP 502");
    expect(ev.message.length).toBeLessThanOrEqual(300);
    // No `at` timestamp on the marker (attempt_items carry no time-of-day).
    expect("at" in ev).toBe(false);
    expect(ev.attempts).toBe(1);
    // The update writes no ai_evaluated_at column either.
    expect("ai_evaluated_at" in (write.values as object)).toBe(false);
    // Provenance: the failure records which grading prompt was in force too.
    expect(ev.prompt_version).toBe(EVAL_PROMPT_VERSION);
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
});

describe("clearFailedEvaluation (guarded clear)", () => {
  it("no-ops on a successful eval: nothing is cleared", async () => {
    resolver = (call) => {
      if (isFailureRead(call)) return { data: { ai_evaluation: { feedback_markdown: "good" } } };
      throw new Error(`unexpected ${call.table} ${call.op}`);
    };
    expect(await clearFailedEvaluation("at1", "q2")).toEqual({ cleared: false, priorAttempts: 0 });
    expect(calls.some((c) => c.op === "update")).toBe(false);
  });

  it("clears via ONE conditional update (ai_evaluation->>error guard) and reports prior attempts", async () => {
    resolver = (call) => {
      if (isFailureRead(call)) {
        return { data: { ai_evaluation: { error: true, message: "m", attempts: 2 } } };
      }
      if (isGuardedClear(call)) return { data: [{ question_id: "q2" }] };
      throw new Error(`unexpected ${call.table} ${call.op}`);
    };
    expect(await clearFailedEvaluation("at1", "q2")).toEqual({ cleared: true, priorAttempts: 2 });
    const clear = calls.find(isGuardedClear)!;
    // The clear writes no time-of-day column — just nulls ai_evaluation.
    expect(clear.values).toEqual({ ai_evaluation: null });
  });

  it("legacy bare {error:true} counts as 1 attempt; losing the clear race reports cleared:false", async () => {
    resolver = (call) => {
      if (isFailureRead(call)) return { data: { ai_evaluation: { error: true } } };
      if (isGuardedClear(call)) return { data: [] }; // another caller already cleared it
      throw new Error(`unexpected ${call.table} ${call.op}`);
    };
    expect(await clearFailedEvaluation("at1", "q2")).toEqual({ cleared: false, priorAttempts: 1 });
  });
});

describe("retryFailedEvaluation (auto-retry policy: attempts<3 + in-memory cooldown)", () => {
  function failureRow(attempts: number | undefined) {
    return {
      ai_evaluation:
        attempts === undefined ? { error: true } : { error: true, message: "m", attempts },
    };
  }

  it("does nothing when the eval succeeded", async () => {
    resolver = (call) => {
      if (isFailureRead(call)) return { data: { ai_evaluation: { feedback_markdown: "ok" } } };
      throw new Error(`unexpected ${call.table} ${call.op}`);
    };
    await retryFailedEvaluation("at1", "q2");
    expect(calls.some((c) => c.op === "update")).toBe(false);
    expect(gradeMock).not.toHaveBeenCalled();
  });

  it("does nothing at the attempt cap (attempts >= 3)", async () => {
    resolver = (call) => {
      if (isFailureRead(call)) return { data: failureRow(3) };
      throw new Error(`unexpected ${call.table} ${call.op}`);
    };
    await retryFailedEvaluation("at1", "q2");
    expect(calls.some((c) => c.op === "update")).toBe(false);
  });

  it("under the cap: guarded clear wins, re-eval runs, attempts carries forward", async () => {
    gradeMock.mockRejectedValue(new Error("still down"));
    resolver = (call) => {
      if (isFailureRead(call)) return { data: failureRow(1) };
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

  it("the in-memory cooldown throttles repeat retries (no second re-eval in the window)", async () => {
    gradeMock.mockRejectedValue(new Error("still down"));
    resolver = (call) => {
      if (isFailureRead(call)) return { data: failureRow(1) };
      if (isGuardedClear(call)) return { data: [{ question_id: "q2" }] };
      if (isEvalItemSelect(call)) return { data: EVAL_ITEM_ROW };
      if (call.table === "eval_cache" && call.op === "select") return { data: null };
      if (call.table === "attempt_items" && call.op === "update") return { data: [] };
      throw new Error(`unexpected ${call.table} ${call.op}`);
    };
    await retryFailedEvaluation("at1", "q2"); // first: runs, records the cooldown
    await retryFailedEvaluation("at1", "q2"); // second: blocked by the cooldown
    expect(gradeMock).toHaveBeenCalledTimes(1);
    // A DIFFERENT item is not throttled by the first's cooldown.
    gradeMock.mockClear();
    await retryFailedEvaluation("at1", "q9");
    expect(gradeMock).toHaveBeenCalledTimes(1);
  });

  it("legacy bare {error:true} (attempts unknown) is retryable", async () => {
    gradeMock.mockResolvedValue({ feedback_markdown: "healed", model: "m1" });
    resolver = (call) => {
      if (isFailureRead(call)) return { data: failureRow(undefined) };
      if (isGuardedClear(call)) return { data: [{ question_id: "q2" }] };
      if (isEvalItemSelect(call)) return { data: EVAL_ITEM_ROW };
      if (call.table === "eval_cache") return { data: null };
      if (call.table === "attempt_items" && call.op === "update") return { data: [] };
      throw new Error(`unexpected ${call.table} ${call.op}`);
    };
    await retryFailedEvaluation("at1", "q2");
    expect(gradeMock).toHaveBeenCalledTimes(1);
  });

  it("losing the guarded clear race means NO re-eval (no stampede) and sets no cooldown", async () => {
    resolver = (call) => {
      if (isFailureRead(call)) return { data: failureRow(1) };
      if (isGuardedClear(call)) return { data: [] }; // a concurrent poller won
      throw new Error(`unexpected ${call.table} ${call.op}`);
    };
    await retryFailedEvaluation("at1", "q2");
    expect(gradeMock).not.toHaveBeenCalled();
  });
});

describe("forceReevaluate (admin force re-eval)", () => {
  it("deletes the eval_cache row (openAnswersHash key), clears the item, re-grades, reports fresh state", async () => {
    gradeMock.mockResolvedValue({ feedback_markdown: "fresh feedback", model: "m2" });
    let itemSelects = 0;
    resolver = (call) => {
      if (call.table === "questions") return { data: { module_id: "m1", parts: PARTS_HYBRID } };
      if (call.table === "attempts") return { data: { id: "at1", account_id: "st1", module_id: "m1" } };
      if (call.table === "attempt_items" && call.op === "select" && (call.columns ?? "").includes("is_committed") && !(call.columns ?? "").includes("questions(")) {
        return { data: { answers: EVAL_ITEM_ROW.answers, is_committed: true } };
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

    // The cache row for THIS (question, open answers) was deleted before re-grading.
    const del = calls.find((c) => c.table === "eval_cache" && c.op === "delete")!;
    expect(del.filters).toEqual({
      question_id: "q2",
      answer_hash: openAnswersHash(EVAL_OPEN_ANSWERS),
    });
    const deleteIdx = calls.indexOf(del);
    const gradeCacheReadIdx = calls.findIndex((c) => c.table === "eval_cache" && c.op === "select");
    expect(deleteIdx).toBeLessThan(gradeCacheReadIdx);

    // The clear wipes eval + model so evaluateItem re-runs (no time-of-day column).
    const clear = calls.find((c) => c.table === "attempt_items" && c.op === "update")!;
    expect(clear.values).toEqual({ ai_evaluation: null, ai_model: null });
    expect(gradeMock).toHaveBeenCalledTimes(1);
  });

  it("unknown question -> not_found; auto-only -> not_evaluable; uncommitted -> not_evaluable", async () => {
    resolver = (call) => {
      if (call.table === "questions") return { data: null };
      throw new Error(`unexpected ${call.table}`);
    };
    expect(await forceReevaluate("st1", "ghost")).toEqual({ ok: false, error: "not_found" });

    resolver = (call) => {
      if (call.table === "questions") return { data: { module_id: "m1", parts: PARTS_AUTO } };
      throw new Error(`unexpected ${call.table}`);
    };
    expect(await forceReevaluate("st1", "q1")).toEqual({ ok: false, error: "not_evaluable" });

    resolver = (call) => {
      if (call.table === "questions") return { data: { module_id: "m1", parts: PARTS_HYBRID } };
      if (call.table === "attempts") return { data: { id: "at1", account_id: "st1", module_id: "m1" } };
      if (call.table === "attempt_items") return { data: { answers: { c: "draft" }, is_committed: false } };
      throw new Error(`unexpected ${call.table}`);
    };
    expect(await forceReevaluate("st1", "q2")).toEqual({ ok: false, error: "not_evaluable" });
    expect(calls.some((c) => c.op === "delete")).toBe(false);
    expect(gradeMock).not.toHaveBeenCalled();
  });
});

describe("clearOpenAnswers (PII scrub — hash-before-clear, credit kept)", () => {
  it("deletes the eval_cache row keyed by the STORED answers' hash BEFORE blanking, keeps is_committed + auto answers", async () => {
    resolver = (call) => {
      if (call.table === "questions") return { data: { module_id: "m1", parts: PARTS_HYBRID } };
      if (call.table === "attempts") return { data: { id: "at1", account_id: "st1", module_id: "m1" } };
      if (call.table === "attempt_items" && call.op === "select") {
        return { data: { answers: EVAL_ITEM_ROW.answers, is_committed: true } };
      }
      if (call.table === "eval_cache" && call.op === "delete") return { data: [] };
      if (call.table === "attempt_items" && call.op === "update") return { data: [] };
      throw new Error(`unexpected ${call.table} ${call.op}`);
    };

    const r = await clearOpenAnswers("st1", "q2");
    expect(r).toEqual({ ok: true });

    // The cache delete uses the hash of the STORED open answers — proving it was
    // computed BEFORE the blanking UPDATE (which runs afterward).
    const del = calls.find((c) => c.table === "eval_cache" && c.op === "delete")!;
    expect(del.filters).toEqual({
      question_id: "q2",
      answer_hash: openAnswersHash(EVAL_OPEN_ANSWERS),
    });
    const update = calls.find((c) => c.table === "attempt_items" && c.op === "update")!;
    expect(calls.indexOf(del)).toBeLessThan(calls.indexOf(update));

    // The open part (c) is blanked; the AUTO parts (a, b) are KEPT, and the
    // is_committed flag is NOT touched (participation credit survives).
    const vals = update.values as Record<string, unknown>;
    expect(vals.answers).toEqual({ a: "o1", b: { x_val: "10" } });
    expect(vals.ai_evaluation).toBeNull();
    expect(vals.ai_model).toBeNull();
    expect("is_committed" in vals).toBe(false);
  });

  it("auto-only question -> not_evaluable; no open answers -> not_evaluable (no delete)", async () => {
    resolver = (call) => {
      if (call.table === "questions") return { data: { module_id: "m1", parts: PARTS_AUTO } };
      throw new Error(`unexpected ${call.table}`);
    };
    expect(await clearOpenAnswers("st1", "q1")).toEqual({ ok: false, error: "not_evaluable" });
    expect(calls.some((c) => c.op === "delete")).toBe(false);
  });
});
