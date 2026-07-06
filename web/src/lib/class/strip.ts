// Ported verbatim from in_class_work_app/web/src/lib/strip.ts (itself adapted
// from the quiz app strip.ts — the quiz area keeps its own NEVER_CLIENT guard).
// The instructor-field-stripping boundary. NOTHING that reaches the client may
// contain an MCQ `correct_choice`. The per-field allow-list lives in
// questions.ts (toClientQuestion); this module is the defensive guard run on
// every outbound payload that carries question data.

export const INSTRUCTOR_ONLY_FIELDS = ["correct_choice"] as const;

/**
 * Defensive guard: assert an outbound payload contains none of the
 * instructor-only fields, at any depth. Throws if a leak is detected. Used by
 * route handlers right before responding (cheap insurance against regressions).
 */
export function assertNoInstructorFields(payload: unknown): void {
  const seen = new Set<unknown>();
  const walk = (v: unknown): void => {
    if (v === null || typeof v !== "object") return;
    if (seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) {
      v.forEach(walk);
      return;
    }
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      if ((INSTRUCTOR_ONLY_FIELDS as readonly string[]).includes(k)) {
        throw new Error(`Instructor-only field "${k}" leaked into client payload`);
      }
      walk(val);
    }
  };
  walk(payload);
}
