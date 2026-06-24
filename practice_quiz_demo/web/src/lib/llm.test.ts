import { describe, it, expect } from "vitest";
import { buildMessages, extractJson, normalizeAnswer, answerHash } from "./llm";
import { LLM_CONFIG } from "../data/llm-config";

const base = {
  prompt: "What does list aliasing do?",
  idealAnswer: "Both names point at one object.",
  rubric: "Award correct if they mention shared reference.",
  inputs: null,
  studentAnswer: "They share the same underlying list.",
};

describe("buildMessages: stable prefix first, student answer last", () => {
  it("starts with the system rules, ends with the student answer", () => {
    const msgs = buildMessages(base);
    expect(msgs[0].role).toBe("system");
    expect(msgs[0].content).toBe(LLM_CONFIG.systemPrompt);

    const user = msgs[1].content;
    const qIdx = user.indexOf("[QUESTION]");
    const rIdx = user.indexOf("[RUBRIC]");
    const sIdx = user.indexOf("[STUDENT ANSWER]");
    // The variable student answer must come AFTER every stable section.
    expect(qIdx).toBeGreaterThanOrEqual(0);
    expect(rIdx).toBeGreaterThan(qIdx);
    expect(sIdx).toBeGreaterThan(rIdx);
    expect(user.trimEnd().endsWith(base.studentAnswer)).toBe(true);
  });

  it("includes an [INPUTS] block only when inputs are present", () => {
    expect(buildMessages(base)[1].content).not.toContain("[INPUTS]");
    expect(
      buildMessages({ ...base, inputs: "data = [1,2,3]" })[1].content
    ).toContain("[INPUTS]");
  });
});

describe("extractJson tolerates wrapped / lightly malformed output", () => {
  it("parses clean JSON", () => {
    expect(extractJson('{"verdict":"correct","feedback_markdown":"yes"}')).toEqual({
      verdict: "correct",
      feedback_markdown: "yes",
    });
  });
  it("parses JSON wrapped in prose or fences", () => {
    const wrapped = 'Sure!\n```json\n{"verdict":"partial","feedback_markdown":"close"}\n```';
    expect(extractJson(wrapped)?.verdict).toBe("partial");
  });
  it("returns null when there is no object", () => {
    expect(extractJson("no json here")).toBeNull();
  });
});

describe("answer hashing for eval_cache", () => {
  it("normalizes whitespace + case so equivalent answers collide", () => {
    expect(normalizeAnswer("  Hello   World ")).toBe("hello world");
    expect(answerHash("Hello world")).toBe(answerHash("hello   world"));
    expect(answerHash("a")).not.toBe(answerHash("b"));
  });
});
