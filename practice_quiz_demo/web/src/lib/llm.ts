import crypto from "node:crypto";
import { LLM_CONFIG } from "@/data/llm-config";

// Server-ONLY short-answer feedback generator. `buildMessages()` is PURE (no fetch)
// so it can be unit-tested for the stable-prefix-first layout. `gradeShortAnswer()`
// does the OpenRouter call with the whole `models` fallback list and returns the
// model's PLAIN-TEXT feedback (no JSON, no grade — see llm-config.ts).
//
// The rubric feeds the prompt here but is NEVER returned to the browser (callers
// store only the feedback text). Provider prefix-caching did not fire on short
// (~235-token) prompts in testing, so real cost control is the DB eval_cache + the
// <=1-call-per-student rule; the stable-prefix layout is kept because it is free
// and helps if prompts grow.

export interface GradeInput {
  prompt: string;
  idealAnswer: string | null;
  rubric: string | null;
  inputs: string | null;
  studentAnswer: string;
}

export interface GradeResult {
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
 * Generate plain-text feedback for one short answer. Passes the whole config
 * `models` list to OpenRouter (runtime failover). Throws on a transport/HTTP
 * failure or an empty body so the caller can mark eval "failed" — feedback never
 * blocks commit/Next.
 */
export async function gradeShortAnswer(input: GradeInput): Promise<GradeResult> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error("OPENROUTER_API_KEY is not set");

  let res: Response;
  try {
    res = await fetch(LLM_CONFIG.baseUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        models: LLM_CONFIG.models,
        temperature: LLM_CONFIG.temperature,
        max_tokens: LLM_CONFIG.maxTokens,
        // Off by default: feedback is short prose, and a primary silently
        // enabling extended thinking turned ~2.5s calls into ~23s hangs.
        ...(LLM_CONFIG.disableReasoning ? { reasoning: { enabled: false } } : {}),
        messages: buildMessages(input),
      }),
      // Hard cap so a stalled upstream can't hang the background grade forever.
      signal: AbortSignal.timeout(LLM_CONFIG.timeoutMs),
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === "TimeoutError") {
      throw new Error(`OpenRouter timed out after ${LLM_CONFIG.timeoutMs}ms`);
    }
    throw e;
  }

  if (!res.ok) {
    throw new Error(`OpenRouter HTTP ${res.status}`);
  }
  const data = (await res.json()) as {
    model?: string;
    choices?: { message?: { content?: string; reasoning?: string } }[];
  };
  const msg = data.choices?.[0]?.message;
  const feedback = (msg?.content ?? msg?.reasoning ?? "").trim();
  if (!feedback) {
    throw new Error("empty grader response");
  }
  return {
    feedback_markdown: feedback,
    model: data.model ?? LLM_CONFIG.models[0],
  };
}
