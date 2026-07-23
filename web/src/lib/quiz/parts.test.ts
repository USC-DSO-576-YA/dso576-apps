import { describe, it, expect } from "vitest";
import {
  PART_KINDS,
  PART_KIND_IDS,
  isPartKind,
  partKindSpec,
  isAutoOnly,
  hasAsyncEval,
  isCoding,
  normalizeCellAnswer,
  matchesAccept,
  canonicalAccept,
  assertStudentSafeParts,
  assertNoAnswerKeyPreCommit,
  PRE_COMMIT_BANNED_KEYS,
  TEXT_ANSWER_MAX_CHARS,
  CELL_ANSWER_MAX_CHARS,
  DEFAULT_MIN_CHARS,
  type PartConfig,
  type PartAnswer,
  type PartKey,
  type ChoicePartConfig,
  type MultiSelectPartConfig,
  type TablePartConfig,
  type BlanksPartConfig,
  type TextPartConfig,
  type CodePartConfig,
  type ChoicePartKey,
  type MultiSelectPartKey,
  type CellsPartKey,
  type OpenPartKey,
} from "./parts";
import { openAnswersHash } from "./parts-server";
import fixturesJson from "./fixtures/answered-fixtures.json";

// The part-kind registry: rejection matrix, strict normalization, the
// soft-complete gate (shared fixtures — see fixtures/answered-fixtures.json),
// the student-safe guards, and the canonical open-answers hash.

// --- shared fixtures -------------------------------------------------------

const choiceCfg: ChoicePartConfig = {
  id: "a",
  kind: "choice",
  prompt: "Pick one.",
  options: [
    { id: "o1", text: "Yes" },
    { id: "o2", text: "No" },
  ],
};
const choiceKey: ChoicePartKey = {
  kind: "choice",
  correct: "o1",
  explanations: { o1: "right because", o2: "wrong because" },
  explanation: "walkthrough",
};

const multiCfg: MultiSelectPartConfig = {
  id: "b",
  kind: "multi_select",
  options: [
    { id: "o1", text: "A" },
    { id: "o2", text: "B" },
    { id: "o3", text: "C" },
  ],
  select_count: 2,
};

const tableCfg: TablePartConfig = {
  id: "c",
  kind: "table",
  columns: [{ header: "Name" }, { header: "Exact value", align: "right" }],
  rows: [
    [{ text: "`a`" }, { blank: "a_val" }],
    [{ text: "`b`" }, { blank: "b_val" }],
  ],
};
const tableKey: CellsPartKey = {
  kind: "table",
  blanks: { a_val: "10", b_val: ["int", "`int`"] },
};

const blanksCfg: BlanksPartConfig = {
  id: "d",
  kind: "blanks",
  template: "x = {{b1}}\ny = {{b2}}",
  language: "python",
};

const textCfg: TextPartConfig = { id: "e", kind: "text", min_chars: 5 };
const codeCfg: CodePartConfig = {
  id: "f",
  kind: "code",
  starter: "def f(x):\n    ...",
  inputs: "`[1, 2, 3]`",
};
const openKey: OpenPartKey = { kind: "text", model_answer: "the model answer" };

const ALL_PARTS: PartConfig[] = [choiceCfg, multiCfg, tableCfg, blanksCfg, textCfg, codeCfg];

// --- registry shape --------------------------------------------------------

describe("registry keys == the schema kind enum", () => {
  it("PART_KIND_IDS is the sorted six-kind set", () => {
    // Mirror: data/quiz.schema.json kind enum (pinned at switchover).
    expect(PART_KIND_IDS).toEqual([
      "blanks",
      "choice",
      "code",
      "multi_select",
      "table",
      "text",
    ]);
  });

  it("isPartKind / partKindSpec guard unknown jsonb strings", () => {
    expect(isPartKind("table")).toBe(true);
    expect(isPartKind("mcq")).toBe(false);
    expect(isPartKind("hasOwnProperty")).toBe(false); // prototype-safe
    expect(() => partKindSpec("mcq")).toThrow(/unknown part kind/);
    expect(partKindSpec("choice")).toBe(PART_KINDS.choice);
  });

  it("auto is derived from grade presence: exactly text/code are open", () => {
    const open = PART_KIND_IDS.filter((k) => PART_KINDS[k].grade === undefined);
    expect(open).toEqual(["code", "text"]);
  });

  it("every entry has a non-empty label", () => {
    for (const k of PART_KIND_IDS) expect(PART_KINDS[k].label.length).toBeGreaterThan(0);
  });
});

describe("derived question facets", () => {
  it("isAutoOnly / hasAsyncEval / isCoding derive from parts", () => {
    expect(isAutoOnly([choiceCfg, tableCfg])).toBe(true);
    expect(hasAsyncEval([choiceCfg, tableCfg])).toBe(false);
    expect(isAutoOnly([choiceCfg, textCfg])).toBe(false);
    expect(hasAsyncEval([choiceCfg, textCfg])).toBe(true);
    expect(isCoding([textCfg])).toBe(false);
    expect(isCoding([choiceCfg, codeCfg])).toBe(true);
  });
});

// --- parseAnswer: the §5 rejection matrix ----------------------------------

describe("parseAnswer: choice", () => {
  const p = PART_KINDS.choice.parseAnswer;
  it("accepts a known option id; empty/null clears", () => {
    expect(p("o2", choiceCfg)).toEqual({ ok: true, answer: "o2" });
    expect(p("  o2  ", choiceCfg)).toEqual({ ok: true, answer: "o2" });
    expect(p("", choiceCfg)).toEqual({ ok: true, answer: null });
    expect(p(null, choiceCfg)).toEqual({ ok: true, answer: null });
  });
  it("rejects unknown ids and non-string shapes", () => {
    expect(p("o9", choiceCfg)).toEqual({ ok: false, error: "bad_option" });
    expect(p(5, choiceCfg)).toEqual({ ok: false, error: "bad_shape" });
    expect(p(["o1"], choiceCfg)).toEqual({ ok: false, error: "bad_shape" });
  });
});

describe("parseAnswer: multi_select", () => {
  const p = PART_KINDS.multi_select.parseAnswer;
  it("accepts a unique subset of known ids; empty/null clears", () => {
    expect(p(["o1", "o3"], multiCfg)).toEqual({ ok: true, answer: ["o1", "o3"] });
    expect(p([], multiCfg)).toEqual({ ok: true, answer: null });
    expect(p(null, multiCfg)).toEqual({ ok: true, answer: null });
  });
  it("rejects unknown ids, duplicates, and non-array shapes", () => {
    expect(p(["o1", "o9"], multiCfg)).toEqual({ ok: false, error: "bad_option" });
    expect(p(["o1", "o1"], multiCfg)).toEqual({ ok: false, error: "duplicate_option" });
    expect(p("o1", multiCfg)).toEqual({ ok: false, error: "bad_shape" });
    expect(p([1], multiCfg)).toEqual({ ok: false, error: "bad_shape" });
  });
});

describe("parseAnswer: table / blanks cells", () => {
  it("accepts a partial map of known blanks; drops empties (the convention)", () => {
    expect(PART_KINDS.table.parseAnswer({ a_val: "10" }, tableCfg)).toEqual({
      ok: true,
      answer: { a_val: "10" },
    });
    // Empty / whitespace-only / per-cell-null entries are dropped, not stored.
    expect(
      PART_KINDS.table.parseAnswer({ a_val: "", b_val: "  ", }, tableCfg)
    ).toEqual({ ok: true, answer: null });
    expect(PART_KINDS.table.parseAnswer({ a_val: null }, tableCfg)).toEqual({
      ok: true,
      answer: null,
    });
    expect(PART_KINDS.table.parseAnswer(null, tableCfg)).toEqual({ ok: true, answer: null });
  });
  it("blanks kind derives its blank ids from {{…}} placeholders", () => {
    expect(PART_KINDS.blanks.parseAnswer({ b1: "3", b2: "4" }, blanksCfg)).toEqual({
      ok: true,
      answer: { b1: "3", b2: "4" },
    });
    expect(PART_KINDS.blanks.parseAnswer({ zz: "3" }, blanksCfg)).toEqual({
      ok: false,
      error: "unknown_blank",
    });
  });
  it("rejects unknown blanks, non-string values, wrong shapes", () => {
    expect(PART_KINDS.table.parseAnswer({ zz: "x" }, tableCfg)).toEqual({
      ok: false,
      error: "unknown_blank",
    });
    expect(PART_KINDS.table.parseAnswer({ a_val: 3 }, tableCfg)).toEqual({
      ok: false,
      error: "bad_shape",
    });
    expect(PART_KINDS.table.parseAnswer("10", tableCfg)).toEqual({
      ok: false,
      error: "bad_shape",
    });
    expect(PART_KINDS.table.parseAnswer(["10"], tableCfg)).toEqual({
      ok: false,
      error: "bad_shape",
    });
  });
  it("caps a cell at CELL_ANSWER_MAX_CHARS", () => {
    const atCap = "x".repeat(CELL_ANSWER_MAX_CHARS);
    expect(PART_KINDS.table.parseAnswer({ a_val: atCap }, tableCfg)).toEqual({
      ok: true,
      answer: { a_val: atCap },
    });
    expect(
      PART_KINDS.table.parseAnswer({ a_val: atCap + "x" }, tableCfg)
    ).toEqual({ ok: false, error: "oversize" });
  });
});

describe("parseAnswer: text / code", () => {
  it("stores the raw string verbatim (code indentation matters)", () => {
    const src = "def f(x):\n    return x  ";
    expect(PART_KINDS.code.parseAnswer(src, codeCfg)).toEqual({ ok: true, answer: src });
  });
  it("whitespace-only and null clear", () => {
    expect(PART_KINDS.text.parseAnswer("  \n ", textCfg)).toEqual({ ok: true, answer: null });
    expect(PART_KINDS.text.parseAnswer(null, textCfg)).toEqual({ ok: true, answer: null });
  });
  it("rejects non-strings and oversize", () => {
    expect(PART_KINDS.text.parseAnswer(42, textCfg)).toEqual({ ok: false, error: "bad_shape" });
    const atCap = "x".repeat(TEXT_ANSWER_MAX_CHARS);
    expect(PART_KINDS.text.parseAnswer(atCap, textCfg)).toEqual({ ok: true, answer: atCap });
    expect(PART_KINDS.text.parseAnswer(atCap + "x", textCfg)).toEqual({
      ok: false,
      error: "oversize",
    });
  });
});

// --- normalization + Accept semantics (strict by default) -------------------

describe("normalizeCellAnswer: trim → collapse → backtick-strip, nothing else", () => {
  it("trims and collapses internal whitespace", () => {
    expect(normalizeCellAnswer("  does  not \t appear ")).toBe("does not appear");
  });
  it("strips one pair of surrounding backticks", () => {
    expect(normalizeCellAnswer("`int`")).toBe("int");
    expect(normalizeCellAnswer("` int `")).toBe("int");
  });
  it("preserves case and quotes", () => {
    expect(normalizeCellAnswer("'abc'")).toBe("'abc'");
    expect(normalizeCellAnswer("True")).toBe("True");
  });
});

describe("Accept matching: the Python-course strictness table", () => {
  it("'abc' ≠ abc by default; strip_quotes opts in", () => {
    expect(matchesAccept("abc", "'abc'")).toBe(false);
    expect(matchesAccept("'abc'", "'abc'")).toBe(true);
    const relaxed = { equals: ["'abc'"], strip_quotes: true };
    expect(matchesAccept("abc", relaxed)).toBe(true);
    expect(matchesAccept('"abc"', relaxed)).toBe(true);
  });
  it("True ≠ true and None ≠ none by default; ci opts in", () => {
    expect(matchesAccept("true", "True")).toBe(false);
    expect(matchesAccept("True", "True")).toBe(true);
    expect(matchesAccept("none", "None")).toBe(false);
    expect(matchesAccept("none", { equals: ["None"], ci: true })).toBe(true);
    expect(matchesAccept("TRUE", { equals: ["True"], ci: true })).toBe(true);
  });
  it("4.5 / 4.50 ride explicit alternates; 6 vs 6.0 MUST differ", () => {
    const alternates = ["4.5", "4.50"];
    expect(matchesAccept("4.5", alternates)).toBe(true);
    expect(matchesAccept("4.50", alternates)).toBe(true);
    expect(matchesAccept("4.500", alternates)).toBe(false);
    expect(matchesAccept("6.0", "6")).toBe(false);
    expect(matchesAccept("6", "6.0")).toBe(false);
  });
  it("backticks are stripped on BOTH sides (authors may backtick accepts)", () => {
    expect(matchesAccept("`int`", "int")).toBe(true);
    expect(matchesAccept("int", "`int`")).toBe(true);
    expect(matchesAccept("  int ", "int")).toBe(true);
  });
  it("an empty answer never matches", () => {
    expect(matchesAccept("", "x")).toBe(false);
    expect(matchesAccept("   ", "x")).toBe(false);
  });
  it("canonicalAccept is the first alternate", () => {
    expect(canonicalAccept("10")).toBe("10");
    expect(canonicalAccept(["int", "`int`"])).toBe("int");
    expect(canonicalAccept({ equals: ["None"], ci: true })).toBe("None");
  });
});

// --- grading ---------------------------------------------------------------

describe("grade: choice / multi_select id(-set) exactness", () => {
  it("choice compares the option id; unanswered grades incorrect", () => {
    expect(PART_KINDS.choice.grade!("o1", choiceKey)).toEqual({ correct: true });
    expect(PART_KINDS.choice.grade!("o2", choiceKey)).toEqual({ correct: false });
    expect(PART_KINDS.choice.grade!(null, choiceKey)).toEqual({ correct: false });
  });
  it("multi_select is set-equality: order-free, no partial credit", () => {
    const key: MultiSelectPartKey = {
      kind: "multi_select",
      correct: ["o1", "o3"],
      explanations: { o1: "", o2: "", o3: "" },
    };
    const g = PART_KINDS.multi_select.grade!;
    expect(g(["o3", "o1"], key)).toEqual({ correct: true });
    expect(g(["o1"], key)).toEqual({ correct: false }); // missing pick = wrong
    expect(g(["o1", "o2", "o3"], key)).toEqual({ correct: false });
    expect(g(null, key)).toEqual({ correct: false });
  });
});

describe("grade: table/blanks per-cell marks", () => {
  const g = PART_KINDS.table.grade!;
  it("marks each keyed cell; part correct = all cells correct", () => {
    expect(g({ a_val: "10", b_val: "`int`" }, tableKey)).toEqual({
      correct: true,
      cells: { a_val: true, b_val: true },
    });
    expect(g({ a_val: "10", b_val: "str" }, tableKey)).toEqual({
      correct: false,
      cells: { a_val: true, b_val: false },
    });
  });
  it("missing and empty cells grade incorrect (never crash)", () => {
    expect(g({ a_val: "10" }, tableKey)).toEqual({
      correct: false,
      cells: { a_val: true, b_val: false },
    });
    expect(g(null, tableKey)).toEqual({
      correct: false,
      cells: { a_val: false, b_val: false },
    });
  });
});

// --- isAnswered: the shared soft-complete fixtures --------------------------

interface AnsweredCase {
  name: string;
  part: PartConfig;
  answer: PartAnswer | null;
  answered: boolean;
}
const CASES = fixturesJson.cases as unknown as AnsweredCase[];

describe("isAnswered: shared fixtures (one source of truth with answered.py)", () => {
  it("fixtures cover every kind", () => {
    expect([...new Set(CASES.map((c) => c.part.kind))].sort()).toEqual(PART_KIND_IDS);
  });
  it("fixture parts are themselves student-safe", () => {
    assertStudentSafeParts(CASES.map((c) => c.part));
  });
  for (const c of CASES) {
    it(c.name, () => {
      expect(partKindSpec(c.part.kind).isAnswered(c.answer, c.part)).toBe(c.answered);
    });
  }
  it("the default gate constant the fixtures assume is 40", () => {
    expect(DEFAULT_MIN_CHARS).toBe(40);
  });
});

// --- clientConfig: the pre-commit boundary ---------------------------------

describe("clientConfig: cannot receive or emit key material", () => {
  it("type-level: PartKey is not passable (structural rule)", () => {
    const key: PartKey = choiceKey;
    // @ts-expect-error — clientConfig(cfg) takes config ONLY; a PartKey is
    // not a PartConfig. If this line ever compiles, the boundary regressed.
    const bad = () => PART_KINDS.choice.clientConfig(key);
    // @ts-expect-error — same via the erased registry lookup.
    const bad2 = () => partKindSpec("choice").clientConfig(choiceKey);
    expect(typeof bad).toBe("function"); // compile-time assertions only
    expect(typeof bad2).toBe("function");
  });

  it("sentinel: seeder residue planted in a stored part never survives", () => {
    const SENTINEL = "SENTINEL_leak_9f3a";
    for (const cfg of ALL_PARTS) {
      // Simulate a buggy seeder leaving key material inside the part config.
      const dirty = {
        ...cfg,
        key: { blanks: { a_val: SENTINEL } },
        model_answer: SENTINEL,
        explanation: SENTINEL,
        accept: SENTINEL,
      } as unknown as PartConfig;
      const out = partKindSpec(cfg.kind).clientConfig(dirty);
      const serialized = JSON.stringify(out);
      expect(serialized).not.toContain(SENTINEL); // value scan, not key scan
      // The allowlist rebuild also passes both guards.
      assertStudentSafeParts([out]);
      assertNoAnswerKeyPreCommit(out);
    }
  });

  it("round-trips the clean config (nothing legitimate is dropped)", () => {
    for (const cfg of ALL_PARTS) {
      expect(partKindSpec(cfg.kind).clientConfig(cfg)).toEqual(cfg);
    }
  });
});

// --- guards ----------------------------------------------------------------

describe("assertStudentSafeParts: per-kind allowlist walk", () => {
  it("accepts the full six-kind clean fixture", () => {
    expect(() => assertStudentSafeParts(ALL_PARTS)).not.toThrow();
  });
  it("throws on seeder residue at the part level", () => {
    const dirty = [{ ...choiceCfg, key: { correct: "o1" } }];
    expect(() => assertStudentSafeParts(dirty)).toThrow(/unsafe key "key"/);
    expect(() => assertStudentSafeParts([{ ...textCfg, explanation: "x" }])).toThrow(
      /unsafe key "explanation"/
    );
  });
  it("throws on residue nested in options / columns / cells", () => {
    const dirtyOption = [
      { ...choiceCfg, options: [{ id: "o1", text: "Yes", correct: true }] },
    ];
    expect(() => assertStudentSafeParts(dirtyOption)).toThrow(/unsafe key "correct"/);
    const dirtyCell = [
      { ...tableCfg, rows: [[{ text: "`a`" }, { blank: "a_val", accept: "10" }]] },
    ];
    expect(() => assertStudentSafeParts(dirtyCell)).toThrow(/unsafe key "accept"/);
    const dirtyColumn = [{ ...tableCfg, columns: [{ header: "H", width: 3 }] }];
    expect(() => assertStudentSafeParts(dirtyColumn)).toThrow(/unsafe key "width"/);
  });
  it("throws on unknown kinds and non-object shapes", () => {
    expect(() => assertStudentSafeParts([{ id: "a", kind: "mcq" }])).toThrow(
      /unknown kind "mcq"/
    );
    expect(() => assertStudentSafeParts({ not: "an array" })).toThrow(/not an array/);
    expect(() => assertStudentSafeParts(["nope"])).toThrow(/not an object/);
  });
});

describe("assertNoAnswerKeyPreCommit: banned-key deep walk", () => {
  it("passes a clean pre-commit payload (parts + answers by part id)", () => {
    const payload = {
      question: { id: "q1", prompt: "p", parts: ALL_PARTS.map((p) => partKindSpec(p.kind).clientConfig(p)) },
      answers: { a: "o1", c: { a_val: "10" } },
      reveal: null,
    };
    expect(() => assertNoAnswerKeyPreCommit(payload)).not.toThrow();
  });
  it("throws on every banned key, arbitrarily deep", () => {
    for (const banned of PRE_COMMIT_BANNED_KEYS) {
      const payload = { outer: [{ inner: { [banned]: "x" } }] };
      expect(() => assertNoAnswerKeyPreCommit(payload)).toThrow(
        new RegExp(`"${banned}"`)
      );
    }
  });
  it("is cycle-safe", () => {
    const a: Record<string, unknown> = { safe: 1 };
    a.self = a;
    expect(() => assertNoAnswerKeyPreCommit(a)).not.toThrow();
    const b: Record<string, unknown> = { nested: { rubric: "leak" } };
    b.self = b;
    expect(() => assertNoAnswerKeyPreCommit(b)).toThrow(/"rubric"/);
  });
});

// --- reveal + renderMd -----------------------------------------------------

describe("reveal: per-kind payloads from STORED grades", () => {
  it("choice: correct option + full option explanations + walkthrough", () => {
    expect(PART_KINDS.choice.reveal(choiceCfg, choiceKey, { correct: false })).toEqual({
      kind: "choice",
      correct: false,
      correct_option: "o1",
      option_explanations: choiceKey.explanations,
      explanation: "walkthrough",
    });
  });
  it("table: expected canonical values, per-cell marks, unused pool", () => {
    const pooled: TablePartConfig = {
      ...tableCfg,
      pool: ["10", "20", "does not appear"],
    };
    const poolKey: CellsPartKey = {
      kind: "table",
      blanks: { a_val: "10", b_val: "does not appear" },
    };
    const r = PART_KINDS.table.reveal(pooled, poolKey, {
      correct: false,
      cells: { a_val: true, b_val: false },
    });
    expect(r.expected).toEqual({ a_val: "10", b_val: "does not appear" });
    expect(r.cells).toEqual({ a_val: true, b_val: false });
    expect(r.unused_pool).toEqual(["20"]); // pool − assigned
    expect(r.correct).toBe(false);
  });
  it("open kinds: model answer, correct stays null (AI feedback is separate)", () => {
    const r = PART_KINDS.text.reveal(textCfg, openKey, null);
    expect(r).toEqual({
      kind: "text",
      correct: null,
      model_answer: "the model answer",
      explanation: null,
    });
  });
});

describe("renderMd: markdown seam", () => {
  it("choice: options listed; key material only when the key is given", () => {
    const bare = PART_KINDS.choice.renderMd(choiceCfg);
    expect(bare).toContain("- Yes");
    expect(bare).not.toContain("correct");
    const keyed = PART_KINDS.choice.renderMd(choiceCfg, choiceKey, "o2");
    expect(keyed).toContain("_(your answer)_");
    expect(keyed).toContain("_(correct)_");
  });
  it("table: GFM grid; blanks render ____ without key, canonical with key", () => {
    const bare = PART_KINDS.table.renderMd(tableCfg);
    expect(bare).toContain("| Name | Exact value |");
    expect(bare).toContain("---:");
    expect(bare).toContain("\\_\\_\\_\\_");
    expect(bare).not.toContain("10");
    const keyed = PART_KINDS.table.renderMd(tableCfg, tableKey);
    expect(keyed).toContain("| `a` | 10 |");
    const answered = PART_KINDS.table.renderMd(tableCfg, tableKey, {
      a_val: "10",
      b_val: "str",
    });
    expect(answered).toContain("str (expected: int)");
  });
  it("blanks: fenced when language is code, filled from ans/key", () => {
    const bare = PART_KINDS.blanks.renderMd(blanksCfg);
    expect(bare).toContain("```python");
    expect(bare).toContain("x = ____");
    const keyed = PART_KINDS.blanks.renderMd(
      blanksCfg,
      { kind: "blanks", blanks: { b1: "3", b2: "4" } },
      { b1: "9" }
    );
    expect(keyed).toContain("x = 9"); // student answer wins the slot
    expect(keyed).toContain("y = 4"); // unanswered slot shows the key
  });
  it("code: starter/inputs shown; model answer only with the key", () => {
    const bare = PART_KINDS.code.renderMd(codeCfg);
    expect(bare).toContain("def f(x):");
    expect(bare).toContain("**Inputs:**");
    expect(bare).not.toContain("Model answer");
    const keyed = PART_KINDS.code.renderMd(codeCfg, {
      kind: "code",
      model_answer: "return 42",
    });
    expect(keyed).toContain("**Model answer:**");
    expect(keyed).toContain("return 42");
  });
});

// --- openAnswersHash -------------------------------------------------------

describe("openAnswersHash: canonical, collision-proof, order-free", () => {
  it("is not fooled by delimiter collisions", () => {
    expect(openAnswersHash({ a: "ab", b: "c" })).not.toBe(
      openAnswersHash({ a: "a", b: "bc" })
    );
  });
  it("is insertion-order independent", () => {
    expect(openAnswersHash({ a: "1", b: "2" })).toBe(openAnswersHash({ b: "2", a: "1" }));
  });
  it("normalizes each part's answer like the legacy cache key", () => {
    expect(openAnswersHash({ a: "  Hello   World " })).toBe(
      openAnswersHash({ a: "hello world" })
    );
  });
  it("distinguishes part ids and answer content", () => {
    expect(openAnswersHash({ a: "x" })).not.toBe(openAnswersHash({ b: "x" }));
    expect(openAnswersHash({ a: "x" })).not.toBe(openAnswersHash({ a: "y" }));
  });
  it("emits sha256 hex", () => {
    expect(openAnswersHash({})).toMatch(/^[0-9a-f]{64}$/);
  });
});
