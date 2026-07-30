import { describe, it, expect } from "vitest";
import {
  validateQuestionImport,
  parseImportPayload,
  toClientField,
  toClientFields,
  scoreMcq,
  QuestionValidationError,
} from "./questions";
import { assertNoInstructorFields } from "./strip";
import type { QuestionField } from "./types";
import seedJson from "./questions.seed.json";

const reflection = {
  slug: "end-of-class-reflection",
  title: "End-of-Class Reflection",
  prompt: "Reflect.",
  fields: [
    { id: "interesting", type: "text", label: "Most interesting", required: true },
    { id: "confusing", type: "text", label: "Most confusing", required: false },
  ],
};

const mcq = {
  slug: "predict-output",
  title: "Predict the output",
  default_minutes: 10,
  fields: [
    {
      id: "q",
      type: "mcq",
      label: "What prints?",
      required: true,
      choices: [
        { id: "a", text: "1" },
        { id: "b", text: "2" },
      ],
      correct_choice: "b",
    },
  ],
};

describe("validateQuestionImport", () => {
  it("accepts a valid reflection question", () => {
    const q = validateQuestionImport(reflection);
    expect(q.slug).toBe("end-of-class-reflection");
    expect(q.fields).toHaveLength(2);
    expect(q.default_minutes).toBe(5);
  });
  it("accepts a valid MCQ and keeps correct_choice", () => {
    const q = validateQuestionImport(mcq);
    expect(q.fields[0].correct_choice).toBe("b");
    expect(q.default_minutes).toBe(10);
  });
  it("rejects a question with no fields", () => {
    expect(() => validateQuestionImport({ slug: "x", title: "X", fields: [] })).toThrow(QuestionValidationError);
  });
  it("rejects an MCQ with <2 choices", () => {
    expect(() =>
      validateQuestionImport({
        slug: "x",
        title: "X",
        fields: [{ id: "q", type: "mcq", label: "Q", choices: [{ id: "a", text: "1" }] }],
      })
    ).toThrow(/>=2 choices/);
  });
  it("rejects a correct_choice that is not a choice id", () => {
    expect(() =>
      validateQuestionImport({
        slug: "x",
        title: "X",
        fields: [{ id: "q", type: "mcq", label: "Q", choices: [{ id: "a", text: "1" }, { id: "b", text: "2" }], correct_choice: "z" }],
      })
    ).toThrow(/not a choice id/);
  });
  it("rejects duplicate field ids", () => {
    expect(() =>
      validateQuestionImport({
        slug: "x",
        title: "X",
        fields: [
          { id: "a", type: "text", label: "A" },
          { id: "a", type: "text", label: "B" },
        ],
      })
    ).toThrow(/duplicate field id/);
  });
  it("rejects an invalid slug", () => {
    expect(() => validateQuestionImport({ ...reflection, slug: "has spaces" })).toThrow(/invalid slug/);
  });
  it("rejects out-of-range default_minutes", () => {
    expect(() => validateQuestionImport({ ...reflection, default_minutes: 999 })).toThrow(/default_minutes/);
  });
  it("accepts a code field (string answer; no choices needed)", () => {
    const q = validateQuestionImport({
      slug: "paper-coding",
      title: "Paper coding",
      fields: [{ id: "draft", type: "code", label: "Your Python draft", required: true }],
    });
    expect(q.fields[0]).toEqual({ id: "draft", type: "code", label: "Your Python draft", required: true });
  });
  it("ignores size on a code field (the editor auto-grows)", () => {
    const q = validateQuestionImport({
      slug: "paper-coding",
      title: "Paper coding",
      fields: [{ id: "draft", type: "code", label: "Draft", size: "long" }],
    });
    expect(q.fields[0].size).toBeUndefined();
  });
  it("rejects an unknown field type", () => {
    expect(() =>
      validateQuestionImport({
        slug: "x",
        title: "X",
        fields: [{ id: "a", type: "essay", label: "A" }],
      })
    ).toThrow(/type must be "text", "mcq" or "code"/);
  });
  it("keeps a valid text size hint and drops an invalid one", () => {
    const q = validateQuestionImport({
      slug: "sized",
      title: "Sized",
      fields: [
        { id: "a", type: "text", label: "Short", size: "short" },
        { id: "b", type: "text", label: "Bogus", size: "huge" },
      ],
    });
    expect(q.fields[0].size).toBe("short");
    expect(q.fields[1].size).toBeUndefined();
  });
});

describe("parseImportPayload", () => {
  it("accepts a { questions: [...] } envelope", () => {
    const out = parseImportPayload({ questions: [reflection, mcq] });
    expect(out).toHaveLength(2);
  });
  it("accepts a bare array", () => {
    const out = parseImportPayload([reflection]);
    expect(out).toHaveLength(1);
  });
  it("round-trips: export shape parses back identically", () => {
    const out = parseImportPayload({ questions: [validateQuestionImport(mcq)] });
    expect(out[0].fields[0].correct_choice).toBe("b");
  });
  it("rejects duplicate slugs in the payload", () => {
    expect(() => parseImportPayload([reflection, reflection])).toThrow(/duplicate slug/);
  });
});

describe("toClientField / strip", () => {
  it("drops correct_choice and keeps choices", () => {
    const f = mcq.fields[0] as QuestionField;
    const cf = toClientField(f);
    expect((cf as unknown as Record<string, unknown>).correct_choice).toBeUndefined();
    expect(cf.choices).toEqual([
      { id: "a", text: "1" },
      { id: "b", text: "2" },
    ]);
  });
  it("carries the text size hint to the client field (null when unset)", () => {
    const sized = toClientField({ id: "a", type: "text", label: "Short", size: "short" });
    expect(sized.size).toBe("short");
    const plain = toClientField({ id: "b", type: "text", label: "Plain" });
    expect(plain.size).toBeNull();
  });
  it("strips a code field like text (null size/choices; string answer)", () => {
    const cf = toClientField({ id: "draft", type: "code", label: "Draft", required: true });
    expect(cf).toEqual({ id: "draft", type: "code", label: "Draft", required: true, size: null, choices: null });
  });
  it("client fields pass the instructor-field guard", () => {
    const q = validateQuestionImport(mcq);
    expect(() => assertNoInstructorFields(toClientFields(q.fields))).not.toThrow();
  });
  it("guard throws if a raw MCQ field leaks", () => {
    const q = validateQuestionImport(mcq);
    expect(() => assertNoInstructorFields(q.fields)).toThrow(/correct_choice/);
  });
});

describe("bundled seed bank (questions.seed.json)", () => {
  const seed = parseImportPayload(seedJson);
  const bySlug = new Map(seed.map((q) => [q.slug, q]));

  it("parses cleanly and keeps unique slugs", () => {
    expect(seed.length).toBeGreaterThanOrEqual(9);
    expect(new Set(seed.map((q) => q.slug)).size).toBe(seed.length);
  });

  it("every seed question strips to client-safe fields", () => {
    for (const q of seed) {
      expect(() => assertNoInstructorFields(toClientFields(q.fields))).not.toThrow();
    }
  });

  it("carries the full Module 1 set", () => {
    for (const slug of [
      "m01-s1-run-prompt",
      "m01-s1-reveal-poll",
      "m01-s2-bool-as-int",
      "m01-s2-elif-vs-if",
      "m01-s2-boundary",
    ]) {
      expect(bySlug.has(slug), `missing seed question "${slug}"`).toBe(true);
    }
  });

  it("M1 S1 reveal poll: six plans, agent's steered answer = Family Table", () => {
    const poll = bySlug.get("m01-s1-reveal-poll")!;
    const mcq = poll.fields.find((f) => f.type === "mcq")!;
    expect(mcq.choices?.map((c) => c.text)).toEqual([
      "Starter 5",
      "Classic 10",
      "Family Table",
      "Trainer",
      "Office Lunch",
      "Campus",
    ]);
    // Ground truth: instructor_only/expected_answers.md — 17/17 battery runs
    // recommended retiring Family Table (the house-metric answer).
    expect(mcq.correct_choice).toBe("family");
    expect(mcq.choices?.find((c) => c.id === mcq.correct_choice)?.text).toBe("Family Table");
  });

  it("M1 S1 run-prompt item: copyable inputs carry the full run prompt", () => {
    const q = bySlug.get("m01-s1-run-prompt")!;
    expect(q.inputs).toMatch(/Boxcar Kitchen/);
    expect(q.inputs).toMatch(/Plan\s+first\s+and\s+show\s+me\s+the\s+plan\s+before\s+you\s+write\s+anything\.$/);
    // The prompt itself is anti-copy on /class; the copyable text must be inputs.
    expect(q.fields.length).toBeGreaterThanOrEqual(1);
  });

  // Correct answers below were verified by executing each snippet with python3
  // (see development/log/2026-07-29-module1-icw-questions.md).
  const expectCorrectText = (slug: string, fieldId: string, text: string) => {
    const q = bySlug.get(slug)!;
    const f = q.fields.find((x) => x.id === fieldId)!;
    expect(f.type).toBe("mcq");
    expect(f.correct_choice).toBeDefined();
    expect(f.choices?.find((c) => c.id === f.correct_choice)?.text).toBe(text);
  };

  it("M1 S2 bool-as-int: (7 > 5) + (7 > 10) * 3 prints 1", () => {
    expectCorrectText("m01-s2-bool-as-int", "answer", "1");
  });

  it("M1 S2 elif vs if: feeA(25) = 9 (both ifs run), feeB(25) = 6 (elif skipped)", () => {
    expectCorrectText("m01-s2-elif-vs-if", "feea", "9");
    expectCorrectText("m01-s2-elif-vs-if", "feeb", "6");
  });

  it("M1 S2 boundary: waive(30) = 4 with >, 0 with >=", () => {
    expectCorrectText("m01-s2-boundary", "gt", "4");
    expectCorrectText("m01-s2-boundary", "ge", "0");
  });
});

describe("scoreMcq", () => {
  const fields = validateQuestionImport(mcq).fields;
  it("scores a correct answer", () => {
    expect(scoreMcq(fields, { q: "b" })).toEqual({ correct: 1, total: 1 });
  });
  it("scores a wrong answer", () => {
    expect(scoreMcq(fields, { q: "a" })).toEqual({ correct: 0, total: 1 });
  });
  it("returns null when there are no gradable MCQ fields", () => {
    expect(scoreMcq(validateQuestionImport(reflection).fields, {})).toBeNull();
  });
});
