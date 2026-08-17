// The ONE place instructor ids are hardcoded in code. The DB `instructors`
// table is generic; this array mirrors its ids for everything that must be
// known at build time: the admin scope union, the ADMIN_PASSWORD_<ID> login
// mapping, and the preview-owner picker. Adding an instructor = append the id
// here + set ADMIN_PASSWORD_<ID> in Vercel + add the `instructors` DB row
// (docs/EXTENDING.md §2, docs/OPERATIONS.md §14).
//
// Pure constants — no db/env reads at module scope — so this is safe to import
// from client components and foundations alike.

export const INSTRUCTOR_IDS = ["ps", "ya"] as const;

export type InstructorId = (typeof INSTRUCTOR_IDS)[number];

/**
 * Whose quiz content is the course DEFAULT (migration 202620).
 *
 * Every `modules` row is owned by an instructor and prefixed accordingly
 * (`ps-quiz-05`, `ya-quiz-05`) — there is no unowned "shared" tier. A section
 * prefers its OWN instructor's variant and falls back to this owner's, so an
 * instructor who has not authored week N still serves a real quiz instead of a
 * blank one. Deliberately asymmetric: the default banks are the ones authored
 * in this repo's data/, which is Peng's.
 */
export const DEFAULT_CONTENT_OWNER: InstructorId = "ps";

export function isInstructorId(v: unknown): v is InstructorId {
  return typeof v === "string" && (INSTRUCTOR_IDS as readonly string[]).includes(v);
}

/** Env var holding this instructor's admin password (e.g. ADMIN_PASSWORD_PS). */
export function adminPasswordEnvVar(id: InstructorId): string {
  return `ADMIN_PASSWORD_${id.toUpperCase()}`;
}

/**
 * Env var holding this instructor's OpenRouter key (e.g. OPENROUTER_API_KEY_YA)
 * — so each instructor's sections bill their OWN LLM account for practice-quiz
 * feedback. UNSET IS NORMAL AND SAFE: quiz/llm.ts falls back to the shared
 * OPENROUTER_API_KEY, so adding an instructor never breaks grading and setting
 * the var is what cuts their sections over. Same shape as the admin-password
 * mapping above; adding an instructor = append the id to INSTRUCTOR_IDS and
 * (optionally) set this var in Vercel.
 */
export function openRouterKeyEnvVar(id: InstructorId): string {
  return `OPENROUTER_API_KEY_${id.toUpperCase()}`;
}
