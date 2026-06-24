import crypto from "node:crypto";
import { LLM_CONFIG } from "@/data/llm-config";
import type { Verdict } from "./types";

// Server-ONLY short-answer grader. `buildMessages()` is PURE (no fetch) so it can
// be unit-tested for the stable-prefix-first layout. `gradeShortAnswer()` does the
// OpenRouter call with the whole `models` fallback list and a tolerant JSON parse.
//
// The rubric feeds the prompt here but is NEVER returned to the browser (callers
// store only {verdict, feedback_markdown}). Provider prefix-caching did not fire
// on short (~235-token) prompts in testing, so real cost control is the DB
// eval_cache + the <=1-call-per-student rule; the stable-prefix layout is kept
// because it is free and helps if prompts grow.

export interface GradeInput {
  prompt: string;
  idealAnswer: string | null;
  rubric: string | null;
  inputs: string | null;
  studentAnswer: string;
}

export interface GradeResult {
  verdict: Verdict;
  feedback_markdown: string;
  model: string; // which model actually served (from the response)
}

export interface ChatMessage {
  role: "system" | "user";
  content: string;
}

/** Normalize an answer for cache keying: trim, collapse whitespace, lowercase. */
export function normalizeAnswer(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

/** Stable cache key for (question, answer). */
export function answerHash(text: string): string {
  return crypto.createHash("sha256").update(normalizeAnswer(text)).digest("hex");
}

/**
 * Build the chat messages. Stable prefix FIRST (system rules, then the question /
 * model answer / rubric / inputs that are identical across students), variable
 * [STUDENT ANSWER] LAST — so a per-question prefix is reused across students.
 */
export function buildMessages(input: GradeInput): ChatMessage[] {
  const stable = [
    "[QUESTION]",
    input.prompt,
    "",
    "[MODEL ANSWER]",
    input.idealAnswer ?? "(none provided)",
    "",
    "[RUBRIC]",
    input.rubric ?? "(none provided)",
  ];
  if (input.inputs) {
    stable.push("", "[INPUTS]", input.inputs);
  }
  const variable = ["[STUDENT ANSWER]", input.studentAnswer];
  return [
    { role: "system", content: LLM_CONFIG.systemPrompt },
    { role: "user", content: [...stable, "", ...variable].join("\n") },
  ];
}

/**
 * Tolerant JSON extractor: models occasionally wrap or lightly malform the JSON
 * (GLM did in testing), so we grab the first '{' .. last '}' and parse that.
 * Returns null if nothing parses.
 */
export function extractJson(text: string): { verdict?: string; feedback_markdown?: string } | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

function coerceVerdict(v: unknown): Verdict {
  return v === "correct" || v === "partial" || v === "incorrect" ? v : "partial";
}

/**
 * Grade one short answer. Passes the whole config `models` list to OpenRouter
 * (runtime failover). Throws on a transport/HTTP failure or unparseable body so
 * the caller can mark eval "failed" — grading never blocks commit/Next.
 */
export async function gradeShortAnswer(input: GradeInput): Promise<GradeResult> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error("OPENROUTER_API_KEY is not set");

  const res = await fetch(LLM_CONFIG.baseUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      models: LLM_CONFIG.models,
      temperature: LLM_CONFIG.temperature,
      max_tokens: LLM_CONFIG.maxTokens,
      messages: buildMessages(input),
    }),
  });

  if (!res.ok) {
    throw new Error(`OpenRouter HTTP ${res.status}`);
  }
  const data = (await res.json()) as {
    model?: string;
    choices?: { message?: { content?: string } }[];
  };
  const content = data.choices?.[0]?.message?.content ?? "";
  const parsed = extractJson(content);
  if (!parsed) {
    throw new Error("could not parse grader response");
  }
  return {
    verdict: coerceVerdict(parsed.verdict),
    feedback_markdown:
      typeof parsed.feedback_markdown === "string"
        ? parsed.feedback_markdown
        : content.trim(),
    model: data.model ?? LLM_CONFIG.models[0],
  };
}
