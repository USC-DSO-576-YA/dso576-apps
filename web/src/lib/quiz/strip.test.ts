import { describe, it, expect } from "vitest";
import {
  toClientQuestion,
  buildReveal,
  assertNoNeverClient,
  assertNoPreCommitLeaks,
  NEVER_CLIENT,
  REVEAL_ONLY,
} from "./strip";
import type { QuestionRow } from "./types";
import type { ClientItem } from "./types";

// The strip boundary, parts edition. The load-bearing test is the SENTINEL
// FIXTURE (plan §11): a question with a unique secret string planted in EVERY
// key slot, then a VALUE scan of the serialized pre-commit payload — not just
// a key-name scan — so any new leak path fails loudly.

const S = {
  choice_expl_right: "SENTINEL_choice_right_3f1",
  choice_expl_wrong: "SENTINEL_choice_wrong_9b2",
  choice_part_expl: "SENTINEL_choice_walkthrough_5c7",
  table_accept_a: "SENTINEL_accept_a_1d4",
  table_accept_b: "SENTINEL_accept_b_8e6",
  table_part_expl: "SENTINEL_table_walkthrough_2a9",
  model_answer: "SENTINEL_model_answer_7f0",
  open_part_expl: "SENTINEL_open_walkthrough_4b3",
  question_expl: "SENTINEL_question_walkthrough_6d8",
  rubric: "SENTINEL_rubric_0c5",
} as const;

/** A hybrid question with a sentinel in every single key slot. */
const row: QuestionRow = {
  id: "q1",
  module_id: "m1",
  source: "01-Q04",
  route: "A",
  title: "Value and type after conversion",
  prompt: "```python\na = 10\n```\nGive the exact value and type.",
  parts: [
    {
      id: "a",
      kind: "choice",
      prompt: "Does it run?",
      options: [
        { id: "o1", text: "Yes" },
        { id: "o2", text: "No" },
      ],
    },
    {
      id: "b",
      kind: "table",
      columns: [{ header: "Name" }, { header: "Value", align: "right" }],
      rows: [
        [{ text: "`a`" }, { blank: "a_val" }],
        [{ text: "`b`" }, { blank: "b_val" }],
      ],
      pool: ["10", "20", "does not appear"],
    },
    { id: "c", kind: "text", prompt: "Why?", min_chars: 5 },
  ],
  answer_key: {
    parts: {
      a: {
        kind: "choice",
        correct: "o1",
        explanations: { o1: S.choice_expl_right, o2: S.choice_expl_wrong },
        explanation: S.choice_part_expl,
      },
      b: {
        kind: "table",
        blanks: { a_val: S.table_accept_a, b_val: S.table_accept_b },
        explanation: S.table_part_expl,
      },
      c: {
        kind: "text",
        model_answer: S.model_answer,
        explanation: S.open_part_expl,
      },
    },
    explanation: S.question_expl,
  },
  rubric: S.rubric,
};

const AUTO_ONLY_ROW: Pick<QuestionRow, "parts" | "answer_key"> = {
  parts: [row.parts[0]],
  answer_key: { parts: { a: row.answer_key.parts.a } },
};

describe("strip boundary: pre-commit hides ALL key material AND the rubric", () => {
  it("toClientQuestion drops both tiers and rebuilds parts via the allowlist", () => {
    const c = toClientQuestion(row, { order_index: 0, is_homework: true });
    const keys = Object.keys(c);
    for (const f of [...REVEAL_ONLY, ...NEVER_CLIENT]) {
      expect(keys).not.toContain(f);
    }
    expect(c.parts.map((p) => p.id)).toEqual(["a", "b", "c"]);
    expect(c.route).toBe("A");
    expect(c.is_coding).toBe(false);
    expect(c.has_open_parts).toBe(true);
  });

  it("SENTINEL VALUE SCAN: no key-slot value survives into the pre-commit payload", () => {
    const item: ClientItem = {
      question: toClientQuestion(row, { order_index: 0, is_homework: true }),
      answers: { a: "o2", b: { a_val: "10" }, c: "because" },
      is_committed: false,
      reveal: null,
    };
    const serialized = JSON.stringify({ ok: true, items: [item] });
    for (const sentinel of Object.values(S)) {
      expect(serialized).not.toContain(sentinel);
    }
    // …and the payload passes both runtime guards.
    expect(() => assertNoNeverClient(item)).not.toThrow();
    expect(() => assertNoPreCommitLeaks([item])).not.toThrow();
  });

  it("seeder residue in a stored part throws at serve time (allowlist walk)", () => {
    const dirty = {
      ...row,
      parts: [
        { ...row.parts[0], key: { correct: "o1" } } as unknown as (typeof row.parts)[0],
      ],
    };
    expect(() =>
      toClientQuestion(dirty, { order_index: 0, is_homework: true })
    ).toThrow(/unsafe key "key"/);
  });

  it("assertNoPreCommitLeaks bites a pre-commit item smuggling key material", () => {
    const bad = {
      question: { id: "q1", parts: [] },
      answers: {},
      is_committed: false,
      reveal: null,
      answer_key: { parts: {} }, // planted
    } as unknown as ClientItem;
    expect(() => assertNoPreCommitLeaks([bad])).toThrow(/answer_key/);
  });

  it("committed items are exempt (their reveal legitimately carries key fields)", () => {
    const committed: ClientItem = {
      question: toClientQuestion(row, { order_index: 0, is_homework: true }),
      answers: { a: "o1", b: { a_val: "10" }, c: "because" },
      is_committed: true,
      reveal: buildReveal(row, {
        part_correct: { a: { correct: true }, b: { correct: false, cells: { a_val: true, b_val: false } } },
        is_correct: false,
        ai_evaluation: null,
        ai_evaluated_at: null,
      }),
    };
    expect(() => assertNoPreCommitLeaks([committed])).not.toThrow();
    expect(() => assertNoNeverClient(committed)).not.toThrow(); // still no rubric
    expect(JSON.stringify(committed)).not.toContain(S.rubric);
  });
});

describe("buildReveal: STORED grades, §4 semantics, eval lifecycle", () => {
  const storedGrades = {
    a: { correct: true },
    b: { correct: false, cells: { a_val: true, b_val: false } },
  };

  it("renders per-part reveals from the STORED part_correct — never re-grades", () => {
    // The stored grade says a_val was CORRECT even though "999" would grade
    // wrong against the key — the reveal must show the stored verdict (the
    // seeder re-grade path is the only thing allowed to change stored marks).
    const r = buildReveal(row, {
      part_correct: { a: { correct: false }, b: { correct: true, cells: { a_val: true, b_val: true } } },
      is_correct: false,
      ai_evaluation: null,
      ai_evaluated_at: null,
    });
    expect(r.parts.a.correct).toBe(false);
    expect(r.parts.b.correct).toBe(true);
    expect(r.parts.b.cells).toEqual({ a_val: true, b_val: true });
    // Key material is now legitimately present:
    expect(r.parts.a.correct_option).toBe("o1");
    expect(r.parts.a.option_explanations).toEqual({
      o1: S.choice_expl_right,
      o2: S.choice_expl_wrong,
    });
    expect(r.parts.b.expected).toEqual({ a_val: S.table_accept_a, b_val: S.table_accept_b });
    expect(r.parts.c.model_answer).toBe(S.model_answer);
    expect(r.explanation).toBe(S.question_expl);
  });

  it("auto_parts_correct/total + has_open_parts + stored is_correct (§4)", () => {
    const r = buildReveal(row, {
      part_correct: storedGrades,
      is_correct: false,
      ai_evaluation: null,
      ai_evaluated_at: null,
    });
    expect(r.auto_parts_total).toBe(2); // choice + table; text is open
    expect(r.auto_parts_correct).toBe(1);
    expect(r.has_open_parts).toBe(true);
    expect(r.is_correct).toBe(false); // stored, not recomputed
  });

  it("eval lifecycle: open parts pending → done; auto-only always none", () => {
    const pending = buildReveal(row, {
      part_correct: storedGrades,
      is_correct: false,
      ai_evaluation: null,
      ai_evaluated_at: null,
    });
    expect(pending.eval_status).toBe("pending");

    const done = buildReveal(row, {
      part_correct: storedGrades,
      is_correct: false,
      ai_evaluation: { feedback_markdown: "close!", prompt_version: "abc123def456" },
      ai_evaluated_at: "2026-09-01T00:00:00Z",
    });
    expect(done.eval_status).toBe("done");
    expect(done.ai_evaluation).toEqual({ feedback_markdown: "close!" });
    // prompt_version is server-only provenance.
    expect(JSON.stringify(done)).not.toContain("prompt_version");
    expect(JSON.stringify(done)).not.toContain("abc123def456");

    const autoOnly = buildReveal(AUTO_ONLY_ROW, {
      part_correct: { a: { correct: true } },
      is_correct: true,
      ai_evaluation: null,
      ai_evaluated_at: null,
    });
    expect(autoOnly.eval_status).toBe("none");
    expect(autoOnly.has_open_parts).toBe(false);
    expect(autoOnly.is_correct).toBe(true);
  });

  it("a failure marker maps to 'failed' with NO body — diagnostics never leave", () => {
    const failed = buildReveal(row, {
      part_correct: storedGrades,
      is_correct: false,
      ai_evaluation: {
        error: true,
        message: "OpenRouter HTTP 502 secret-provider-detail",
        at: "2026-07-07T00:00:00.000Z",
        attempts: 2,
        prompt_version: "abc123def456",
      },
      ai_evaluated_at: "2026-07-07T00:00:00.000Z",
    });
    expect(failed.eval_status).toBe("failed");
    expect(failed.ai_evaluation).toBeNull();
    const s = JSON.stringify(failed);
    expect(s).not.toContain("secret-provider-detail");
    expect(s).not.toContain("attempts");
    expect(s).not.toContain("2026-07-07T00:00:00.000Z");
  });

  it("legacy bare {error:true} still reads as 'failed'", () => {
    const legacy = buildReveal(row, {
      part_correct: storedGrades,
      is_correct: false,
      ai_evaluation: { error: true },
      ai_evaluated_at: "2026-06-01T00:00:00Z",
    });
    expect(legacy.eval_status).toBe("failed");
    expect(legacy.ai_evaluation).toBeNull();
  });

  it("throws on an answer_key hole (data bug, never a silent skip)", () => {
    const holed = { ...row, answer_key: { parts: { a: row.answer_key.parts.a } } };
    expect(() =>
      buildReveal(holed, {
        part_correct: null,
        is_correct: null,
        ai_evaluation: null,
        ai_evaluated_at: null,
      })
    ).toThrow(/no entry for part "b"/);
  });

  it("the reveal never names the rubric (structurally unreachable)", () => {
    const r = buildReveal(row, {
      part_correct: storedGrades,
      is_correct: false,
      ai_evaluation: { feedback_markdown: "good" },
      ai_evaluated_at: "2026-09-01T00:00:00Z",
    });
    expect(JSON.stringify(r)).not.toContain(S.rubric);
    expect(() => assertNoNeverClient(r)).not.toThrow();
  });
});

describe("assertNoNeverClient", () => {
  it("throws only if the rubric leaks, at any depth", () => {
    expect(() => assertNoNeverClient({ a: { b: [{ rubric: "x" }] } })).toThrow();
    expect(() => assertNoNeverClient({ deep: { rubric: "x" } })).toThrow();
    // reveal-tier keys do NOT trip this guard (they're legal post-commit):
    expect(() => assertNoNeverClient({ answer_key: { parts: {} } })).not.toThrow();
    expect(() => assertNoNeverClient({ explanation: "x" })).not.toThrow();
  });
});
