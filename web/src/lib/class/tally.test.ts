import { describe, it, expect } from "vitest";
import { computeFieldTallies, countedSubmissions } from "./tally";
import type { QuestionField } from "./types";

// Projector tally math: anonymous per-choice counts for MCQs, answered counts
// for text fields, preview submissions excluded from EVERY number (the live
// monitor's rule), and invalid/blank picks never counted.

const FIELDS: QuestionField[] = [
  {
    id: "pick",
    type: "mcq",
    label: "Pick one",
    required: true,
    choices: [
      { id: "a", text: "Yes" },
      { id: "b", text: "No" },
      { id: "c", text: "Maybe" },
    ],
    correct_choice: "b",
  },
  { id: "why", type: "text", label: "Why?", required: false },
];

function sub(responses: Record<string, string>, is_preview = false) {
  return { responses, is_preview };
}

describe("countedSubmissions", () => {
  it("keeps drafts and finalized rows alike but drops preview rows", () => {
    const subs = [sub({ pick: "a" }), sub({ pick: "b" }, true), sub({})];
    expect(countedSubmissions(subs)).toHaveLength(2);
  });
});

describe("computeFieldTallies", () => {
  it("counts MCQ picks per choice in authored order and sums answered", () => {
    const tallies = computeFieldTallies(FIELDS, [
      sub({ pick: "a", why: "because" }),
      sub({ pick: "a" }),
      sub({ pick: "b" }),
      sub({}), // responded to nothing yet
    ]);
    const mcq = tallies[0];
    expect(mcq.choices).toEqual([
      { id: "a", text: "Yes", count: 2 },
      { id: "b", text: "No", count: 1 },
      { id: "c", text: "Maybe", count: 0 },
    ]);
    expect(mcq.answered).toBe(3);
    expect(mcq.correct_choice).toBe("b");
  });

  it("text fields count non-blank responses only and never carry correct_choice", () => {
    const tallies = computeFieldTallies(FIELDS, [
      sub({ why: "solid reason" }),
      sub({ why: "   " }), // whitespace = not answered
      sub({ why: "" }),
      sub({ pick: "a" }), // no text response at all
    ]);
    const text = tallies[1];
    expect(text.type).toBe("text");
    expect(text.answered).toBe(1);
    expect(text.choices).toBeNull();
    expect(text.correct_choice).toBeNull();
  });

  it("code fields tally exactly like text (non-blank answered count, no choices)", () => {
    const fields: QuestionField[] = [
      { id: "draft", type: "code", label: "Your Python draft", required: true },
    ];
    const tallies = computeFieldTallies(fields, [
      sub({ draft: "def f(x):\n    return x" }),
      sub({ draft: "   " }), // whitespace = not answered
      sub({}),
      sub({ draft: "print(1)" }, true), // preview never counts
    ]);
    expect(tallies[0]).toEqual({
      id: "draft",
      label: "Your Python draft",
      type: "code",
      answered: 1,
      choices: null,
      correct_choice: null,
    });
  });

  it("EXCLUDES preview submissions from every count (monitor rule)", () => {
    const tallies = computeFieldTallies(FIELDS, [
      sub({ pick: "b", why: "real" }),
      sub({ pick: "b", why: "instructor testing" }, true),
      sub({ pick: "a" }, true),
    ]);
    expect(tallies[0].answered).toBe(1);
    expect(tallies[0].choices).toEqual([
      { id: "a", text: "Yes", count: 0 },
      { id: "b", text: "No", count: 1 },
      { id: "c", text: "Maybe", count: 0 },
    ]);
    expect(tallies[1].answered).toBe(1);
  });

  it("ignores stale/invalid choice ids (e.g. a pick not in the snapshot)", () => {
    const tallies = computeFieldTallies(FIELDS, [sub({ pick: "zz" }), sub({ pick: "" })]);
    expect(tallies[0].answered).toBe(0);
    expect(tallies[0].choices!.every((c) => c.count === 0)).toBe(true);
  });

  it("an MCQ field without correct_choice tallies fine (nothing to reveal)", () => {
    const fields: QuestionField[] = [
      {
        id: "vote",
        type: "mcq",
        label: "Class vote",
        choices: [
          { id: "x", text: "Option X" },
          { id: "y", text: "Option Y" },
        ],
      },
    ];
    const tallies = computeFieldTallies(fields, [sub({ vote: "x" })]);
    expect(tallies[0].correct_choice).toBeNull();
    expect(tallies[0].choices).toEqual([
      { id: "x", text: "Option X", count: 1 },
      { id: "y", text: "Option Y", count: 0 },
    ]);
  });
});
