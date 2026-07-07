import { describe, it, expect } from "vitest";
import { quizHeading } from "./quizzes";

// quizHeading is THE composition point for "Quiz N — Title" headings. Every UI
// that prepends a quiz number (QuizApp, /me history, admin dossier, the
// /api/auth/me active_quiz heading) must call it, because seed module labels
// ALREADY start with "Quiz N — " — composing by hand doubles the prefix
// ("Quiz 1 — Quiz 1 — …", the live bug this pins down).

describe("quizHeading", () => {
  it("de-duplicates a label that already starts with 'Quiz N —'", () => {
    expect(quizHeading(1, "Quiz 1 — Python & AI Orchestration Foundations")).toBe(
      "Quiz 1 — Python & AI Orchestration Foundations"
    );
  });

  it("accepts hyphen/en-dash variants and stray spacing", () => {
    expect(quizHeading(2, "Quiz 2 - Decomposition")).toBe("Quiz 2 — Decomposition");
    expect(quizHeading(3, "  quiz 3 – Validation ")).toBe("Quiz 3 — Validation");
  });

  it("prepends the number to a bare title", () => {
    expect(quizHeading(4, "Refinement")).toBe("Quiz 4 — Refinement");
  });
});
