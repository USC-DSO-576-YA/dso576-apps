import crypto from "node:crypto";
import { LLM_CONFIG } from "./llm-config";
import { openRouterKeyEnvVar } from "../core/instructors";
import type { ModuleOwner } from "./ownership";

// Server-ONLY open-part feedback generator (parts model — one eval per
// question covering ALL open parts). `buildMessages()` is PURE (no fetch) so it
// can be unit-tested for the injection-hardened layout. `gradeOpenParts()` does
// the OpenRouter call with the whole `models` fallback list and returns the
// model's PLAIN-TEXT feedback (no JSON, no grade — see llm-config.ts).
//
// Prompt-injection posture (plan §4 invariant): ALL instructor content — the
// question prompt, every part sub-prompt, every model answer, the rubric —
// precedes ALL student text. Student answers (including auto parts' answers,
// which are context for the rubric but are STUDENT text, never instructor
// content) are grouped last, each under a part-tagged marker
// ([STUDENT ANSWER part a]); the auto parts' CORRECTNESS rides in the
// instructor framing, not the student block. CLOSING_INSTRUCTION stays
// terminal. The rubric feeds the prompt here but is NEVER returned to the
// browser (callers store only the feedback text); containsRubricLeak scrubs
// replies that quote it. The canonical eval-cache hash lives in
// parts-server.ts (openAnswersHash) — never hand-roll a concatenation.

/** One part as the grader sees it. `auto_correct` is the STORED commit-time
 *  verdict for auto parts (instructor framing); null for open parts. */
export interface GradePartInput {
  id: string;
  /** Registry label, e.g. "Multiple choice" (instructor framing). */
  label: string;
  /** Part sub-prompt (instructor content); null when the part has none. */
  prompt: string | null;
  /** Open parts: the model answer (instructor content). Auto parts: null. */
  model_answer: string | null;
  auto_correct: boolean | null;
  /** Rendered student answer text ("" = unanswered). */
  student_answer: string;
}

export interface GradeInput {
  prompt: string;
  rubric: string | null;
  parts: GradePartInput[];
}

export interface GradeResult {
  feedback_markdown: string;
  model: string; // which model actually served (from the response)
}

export interface ChatMessage {
  role: "system" | "user";
  content: string;
}

/**
 * Short stable fingerprint of the instructor-side grading prompt: the system
 * prompt + the question prompt + every part sub-prompt + every model answer +
 * the rubric (plan §4). Stored inside the ai_evaluation jsonb (server-only —
 * the reveal never forwards it) so stored feedback stays reconstructable after
 * a revision. First 12 hex chars of sha256 — plenty for provenance, short
 * enough to eyeball. Part ingredients are JSON-encoded so null vs "" and
 * boundary shifts can't collide.
 */
export function promptVersion(q: {
  prompt: string;
  rubric: string | null;
  parts: { prompt: string | null; model_answer: string | null }[];
}): string {
  const ingredients = [
    LLM_CONFIG.systemPrompt,
    q.prompt,
    JSON.stringify(q.parts.map((p) => [p.prompt, p.model_answer])),
    q.rubric ?? "",
  ];
  return crypto
    .createHash("sha256")
    .update(ingredients.join("\u0000"))
    .digest("hex")
    .slice(0, 12);
}

/**
 * Neutralize forged section headers inside the student's answer so a student
 * cannot fake a "[RUBRIC]" / "[STUDENT ANSWER part a]" block and smuggle
 * instructions into the stable prefix. Covers the whole marker set INCLUDING
 * suffixed forms ("[MODEL ANSWER part b]", "[PART a — Coding]"). Header-shaped
 * line starts are rewritten to an inert, clearly-attributed form; the rest of
 * the answer stays readable as-is.
 */
export function sanitizeStudentAnswer(text: string): string {
  return text.replace(
    /^\s*\[(QUESTION|MODEL ANSWER|RUBRIC|INPUTS|STUDENT ANSWER|PART)((?:[^\S\n][^\]\n]*)?)\]/gim,
    "(student wrote: [$1$2])"
  );
}

/** Fixed trailing instruction — ours is always the LAST instruction the model sees. */
export const CLOSING_INSTRUCTION =
  "Now write the feedback per the system rules.";

/**
 * Build the chat messages. Stable prefix FIRST (system rules, then the
 * question / per-part framing / model answers / rubric that are identical
 * across students), the variable per-part [STUDENT ANSWER part …] blocks LAST
 * — so a per-question prefix is reused across students. Every student answer
 * is sanitized (no forged section headers) and the block ends with a fixed
 * closing instruction so injected "instructions" are never the final word.
 */
export function buildMessages(input: GradeInput): ChatMessage[] {
  const stable: string[] = ["[QUESTION]", input.prompt];
  for (const p of input.parts) {
    stable.push("", `[PART ${p.id} — ${p.label}]`);
    if (p.prompt) stable.push(p.prompt);
    if (p.auto_correct !== null) {
      stable.push(
        `(auto-graded: the student's answer under [STUDENT ANSWER part ${p.id}] below was ${
          p.auto_correct ? "CORRECT" : "INCORRECT"
        } — treat that verdict as ground truth and use the answer as context)`
      );
    }
    if (p.model_answer !== null) {
      stable.push("", `[MODEL ANSWER part ${p.id}]`, p.model_answer);
    }
  }
  stable.push("", "[RUBRIC]", input.rubric ?? "(none provided)");

  const variable: string[] = [];
  for (const p of input.parts) {
    variable.push(
      `[STUDENT ANSWER part ${p.id}]`,
      p.student_answer.trim() === ""
        ? "(no answer)"
        : sanitizeStudentAnswer(p.student_answer),
      ""
    );
  }
  variable.push(CLOSING_INSTRUCTION);

  return [
    { role: "system", content: LLM_CONFIG.systemPrompt },
    { role: "user", content: [...stable, "", ...variable].join("\n") },
  ];
}

/**
 * Which OpenRouter key pays for this grade. PER-INSTRUCTOR BILLING: a section's
 * instructor is charged for their own students' feedback, so `owner` is the
 * STUDENT'S SECTION instructor — not the quiz author. A section on a shared
 * bank still bills its own instructor, which is the point (they chose to teach
 * that week's shared content; the tokens are theirs).
 *
 * Falls back to the shared OPENROUTER_API_KEY whenever the instructor has no
 * key configured, so grading NEVER breaks on a missing var — setting
 * OPENROUTER_API_KEY_<ID> in Vercel is what cuts that instructor over, and
 * removing it rolls them back. Throws only when there is no key at all.
 *
 * `env` is injectable purely so this is unit-testable without mutating
 * process.env.
 */
export function resolveOpenRouterKey(
  owner: ModuleOwner,
  env: Record<string, string | undefined> = process.env
): { key: string; envVar: string } {
  if (owner) {
    const varName = openRouterKeyEnvVar(owner);
    const own = env[varName];
    if (own) return { key: own, envVar: varName };
  }
  const shared = env.OPENROUTER_API_KEY;
  if (shared) return { key: shared, envVar: "OPENROUTER_API_KEY" };
  throw new Error(
    owner
      ? `neither ${openRouterKeyEnvVar(owner)} nor OPENROUTER_API_KEY is set`
      : "OPENROUTER_API_KEY is not set"
  );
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
 * Generate plain-text feedback for one question's open parts.
 *
 * Walks LLM_CONFIG.models in order, ONE REQUEST PER MODEL, so each link can
 * carry its own `reasoning` setting. OpenRouter's `models` array cannot: its
 * request parameters are GLOBAL, so a model needing different ones is silently
 * skipped rather than served (measured — see llm-config.ts). Our walk also
 * fails over on things OpenRouter cannot see as failures: an empty
 * (reasoning-only) reply and a rubric-leaking reply are both HTTP 200.
 *
 * A link is abandoned and the next tried on any transport/HTTP error, timeout,
 * empty content (a reasoning-only reply — chain-of-thought must never ship), or
 * a reply that quotes the rubric. If every link fails the last error is thrown,
 * so the caller marks the eval "failed" (retryable) — feedback never blocks
 * commit/Next. The whole walk is capped by LLM_CONFIG.timeoutMs.
 */
export async function gradeOpenParts(
  input: GradeInput,
  opts?: { owner?: ModuleOwner }
): Promise<GradeResult> {
  const { key: apiKey } = resolveOpenRouterKey(opts?.owner ?? null);

  const deadline = Date.now() + LLM_CONFIG.timeoutMs;
  const messages = buildMessages(input);
  let lastError: Error = new Error("no models configured");

  for (const model of LLM_CONFIG.models) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      throw new Error(
        `OpenRouter chain exhausted the ${LLM_CONFIG.timeoutMs}ms budget (last: ${lastError.message})`
      );
    }
    try {
      const res = await fetch(LLM_CONFIG.baseUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: model.slug,
          temperature: LLM_CONFIG.temperature,
          max_tokens: LLM_CONFIG.maxTokens,
          ...(model.disableReasoning ? { reasoning: { enabled: false } } : {}),
          messages,
        }),
        signal: AbortSignal.timeout(Math.min(LLM_CONFIG.perAttemptTimeoutMs, remaining)),
      });

      if (!res.ok) {
        lastError = new Error(`OpenRouter HTTP ${res.status} (${model.slug})`);
        continue;
      }
      const data = (await res.json()) as {
        model?: string;
        error?: { message?: string };
        choices?: { message?: { content?: string } }[];
      };
      if (data.error) {
        lastError = new Error(`OpenRouter error (${model.slug}): ${data.error.message ?? "unknown"}`);
        continue;
      }
      // Only message.content counts. Some models return text in `reasoning`
      // (chain-of-thought) — that must NEVER ship to students, so empty content
      // is a failure for this link, not something to render.
      const feedback = (data.choices?.[0]?.message?.content ?? "").trim();
      if (!feedback) {
        lastError = new Error(`empty grader response (${model.slug})`);
        continue;
      }
      // Output scrub: a reply that quotes the rubric (prompt injection or model
      // slip) is never stored/shown — try the next model instead.
      if (containsRubricLeak(feedback, input.rubric)) {
        lastError = new Error(`grader response leaked rubric text (${model.slug})`);
        continue;
      }
      return { feedback_markdown: feedback, model: data.model ?? model.slug };
    } catch (e) {
      lastError =
        e instanceof DOMException && e.name === "TimeoutError"
          ? new Error(`${model.slug} timed out`)
          : e instanceof Error
            ? e
            : new Error(String(e));
    }
  }
  throw lastError;
}
