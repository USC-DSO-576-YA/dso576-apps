import crypto from "node:crypto";

// Server-ONLY companion to parts.ts (split deliberately: parts.ts must stay
// importable from client components, and this file needs node:crypto — the
// same primitive llm.ts uses for answerHash/promptVersion). Consumers:
// evaluateItem, forceReevaluate, and the eval_cache key path must all call
// openAnswersHash — never a hand-rolled concatenation.

/**
 * Normalize ONE open answer for cache keying: trim, collapse whitespace,
 * lowercase. MUST match llm.ts normalizeAnswer — the eval cache treats
 * whitespace/case near-duplicates as the same answer today; the multi-part
 * hash keeps that behavior per part.
 */
function normalizeOpenAnswer(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * Canonical hash over a question's OPEN parts' answers ({partId: text}).
 * sha256 of canonical JSON: partIds sorted, each answer normalized, encoded
 * as an array of [partId, answer] pairs — JSON quoting makes it delimiter-
 * collision-proof ({a:"ab",b:"c"} ≠ {a:"a",b:"bc"}), pair-array encoding
 * makes it insertion-order-independent AND immune to JS numeric-string key
 * reordering. Naive concatenation was rejected in review for exactly those
 * collisions.
 */
export function openAnswersHash(answers: Record<string, string>): string {
  const canonical = JSON.stringify(
    Object.keys(answers)
      .sort()
      .map((partId) => [partId, normalizeOpenAnswer(answers[partId])])
  );
  return crypto.createHash("sha256").update(canonical).digest("hex");
}
