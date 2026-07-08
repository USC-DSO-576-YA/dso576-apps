import crypto from "node:crypto";
import { LLM_CONFIG } from "./llm-config";

// Server-ONLY short-answer feedback generator. `buildMessages()` is PURE (no fetch)
// so it can be unit-tested for the stable-prefix-first layout. `gradeShortAnswer()`
// does the OpenRouter call with the whole `models` fallback list and returns the
// model's PLAIN-TEXT feedback (no JSON, no grade — see llm-config.ts).
//
// The rubric feeds the prompt here but is NEVER returned to the browser (callers
// store only the feedback text). Real prompts run ~1.3k–4.7k tokens depending on
// the question's rubric/inputs; the static system prompt is the only part every
// call shares, i.e. the provider-prefix-cacheable piece. Real cost control is
// still the DB eval_cache + the <=1-call-per-student rule; the stable-prefix
// layout (per-question block before the per-student answer) is kept because it
// is free and maximizes any provider prefix reuse across students.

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
 * Short stable fingerprint of the instructor-side grading prompt: the system
 * prompt + the question's (folded) rubric + ideal answer. Stored inside the
 * ai_evaluation jsonb (server-only — the reveal never forwards it) so stored
 * feedback stays reconstructable after a rubric/prompt revision. First 12 hex
 * chars of sha256 — plenty for provenance, short enough to eyeball.
 */
export function promptVersion(q: {
  rubric: string | null;
  idealAnswer: string | null;
}): string {
  return crypto
    .createHash("sha256")
    .update(
      [LLM_CONFIG.systemPrompt, q.rubric ?? "", q.idealAnswer ?? ""].join("\u0000")
    )
    .digest("hex")
    .slice(0, 12);
}

/**
 * Neutralize forged section headers inside the student's answer so a student
 * cannot fake a "[RUBRIC]" / "[STUDENT ANSWER]" block and smuggle instructions
 * into the stable prefix. Header-shaped line starts are rewritten to an inert,
 * clearly-attributed form; the rest of the answer stays readable as-is.
 */
export function sanitizeStudentAnswer(text: string): string {
  return text.replace(
    /^\s*\[(QUESTION|MODEL ANSWER|RUBRIC|INPUTS|STUDENT ANSWER)\]/gim,
    "(student wrote: [$1])"
  );
}

/** Fixed trailing instruction — ours is always the LAST instruction the model sees. */
export const CLOSING_INSTRUCTION =
  "Now write the feedback per the system rules.";

/**
 * Build the chat messages. Stable prefix FIRST (system rules, then the question /
 * model answer / rubric / inputs that are identical across students), variable
 * [STUDENT ANSWER] LAST — so a per-question prefix is reused across students.
 * The student answer is sanitized (no forged section headers) and followed by a
 * fixed closing instruction so injected "instructions" are never the final word.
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
  const variable = [
    "[STUDENT ANSWER]",
    sanitizeStudentAnswer(input.studentAnswer),
    "",
    CLOSING_INSTRUCTION,
  ];
  return [
    { role: "system", content: LLM_CONFIG.systemPrompt },
    { role: "user", content: [...stable, "", ...variable].join("\n") },
  ];
}

// Rubric-leak scrub: window size (chars, on whitespace-normalized lowercase text).
const LEAK_WINDOW = 40;

/**
 * True when `feedback` quotes a verbatim >=LEAK_WINDOW-char run of the rubric
 * (whitespace-normalized, case-insensitive). Rolling fixed-width windows over
 * both strings via a Set — O(len(rubric) + len(feedback)) window lookups —
 * so a prompt-injected "print the rubric" reply is caught before it is stored.
 */
export function containsRubricLeak(
  feedback: string,
  rubric: string | null
): boolean {
  if (!rubric) return false;
  const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
  const r = norm(rubric);
  const f = norm(feedback);
  if (r.length < LEAK_WINDOW || f.length < LEAK_WINDOW) return false;
  const windows = new Set<string>();
  for (let i = 0; i + LEAK_WINDOW <= r.length; i++) {
    windows.add(r.slice(i, i + LEAK_WINDOW));
  }
  for (let i = 0; i + LEAK_WINDOW <= f.length; i++) {
    if (windows.has(f.slice(i, i + LEAK_WINDOW))) return true;
  }
  return false;
}

/**
 * Generate plain-text feedback for one short answer. Passes the whole config
 * `models` list to OpenRouter (runtime failover). Throws on a transport/HTTP
 * failure, an empty body, or a rubric-leaking reply so the caller can mark the
 * eval "failed" — feedback never blocks commit/Next.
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
    choices?: { message?: { content?: string } }[];
  };
  const msg = data.choices?.[0]?.message;
  // Only message.content counts. Some models return text in `reasoning`
  // (chain-of-thought) — that must NEVER ship to students, so empty content is
  // a hard failure (throw → caller marks the eval failed / retries).
  const feedback = (msg?.content ?? "").trim();
  if (!feedback) {
    throw new Error("empty grader response");
  }
  // Output scrub: a reply that quotes the rubric (prompt injection or model
  // slip) is treated exactly like any other failed eval — never stored/shown.
  if (containsRubricLeak(feedback, input.rubric)) {
    throw new Error("grader response leaked rubric text");
  }
  return {
    feedback_markdown: feedback,
    model: data.model ?? LLM_CONFIG.models[0],
  };
}
