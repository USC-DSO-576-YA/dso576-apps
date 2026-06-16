import { describe, it, expect } from "vitest";
import { isAnswered, countAnswered } from "./answered";
import type { ClientResponse } from "./types";

describe("answered definition + submit gate (PRD §5, §16)", () => {
  it("short_answer needs >=1 non-whitespace char", () => {
    expect(isAnswered("short_answer", { answer_text: "" })).toBe(false);
    expect(isAnswered("short_answer", { answer_text: "   " })).toBe(false);
    expect(isAnswered("short_answer", { answer_text: "x" })).toBe(true);
    expect(isAnswered("short_answer", { answer_text: "  hi  " })).toBe(true);
    expect(isAnswered("short_answer", null)).toBe(false);
  });

  it("a very short answer still counts (warning is UI-only)", () => {
    expect(isAnswered("short_answer", { answer_text: "no" })).toBe(true);
  });

  it("mcq needs a selected_choice present", () => {
    expect(isAnswered("mcq", { selected_choice: "" })).toBe(false);
    expect(isAnswered("mcq", { selected_choice: null })).toBe(false);
    expect(isAnswered("mcq", { selected_choice: "a" })).toBe(true);
    expect(isAnswered("mcq", null)).toBe(false);
  });

  it("countAnswered counts only answered graded questions", () => {
    const graded = [
      { question_id: "q1", type: "mcq" as const },
      { question_id: "q2", type: "short_answer" as const },
      { question_id: "q3", type: "short_answer" as const },
    ];
    const resp = new Map<string, ClientResponse>([
      ["q1", { question_id: "q1", answer_text: null, selected_choice: "b" }],
      ["q2", { question_id: "q2", answer_text: "real answer", selected_choice: null }],
      ["q3", { question_id: "q3", answer_text: "   ", selected_choice: null }],
    ]);
    expect(countAnswered(graded, resp)).toBe(2);

    // submit gate: ready only when all 3 answered
    expect(countAnswered(graded, resp) >= graded.length).toBe(false);
    resp.set("q3", { question_id: "q3", answer_text: "now answered", selected_choice: null });
    expect(countAnswered(graded, resp) >= graded.length).toBe(true);
  });
});
