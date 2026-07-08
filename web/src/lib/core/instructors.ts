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

export function isInstructorId(v: unknown): v is InstructorId {
  return typeof v === "string" && (INSTRUCTOR_IDS as readonly string[]).includes(v);
}

/** Env var holding this instructor's admin password (e.g. ADMIN_PASSWORD_PS). */
export function adminPasswordEnvVar(id: InstructorId): string {
  return `ADMIN_PASSWORD_${id.toUpperCase()}`;
}
