// Admin scope helper — kept name/signature-IDENTICAL to the quiz + in-class apps
// (practice_quiz_demo/web/src/lib/sections.ts, in_class_work_app/web/src/lib/*).
// The super-admin scope (SUPER_ADMIN) sees every section; a scoped instructor
// sees their own sections PLUS the shared bucket (instructor_id IS NULL). The
// same predicate governs which sections a scoped admin may read/edit here.

/** The super-admin scope: the ADMIN_PASSWORD login, sees/writes everything. */
export const SUPER_ADMIN = "all";
export type AdminScope = typeof SUPER_ADMIN | string; // 'all' (super-admin) | instructor_id

/** Is `section` visible/writable under `scope`? */
export function isInScope(
  scope: AdminScope,
  section: { instructor_id: string | null }
): boolean {
  return (
    scope === SUPER_ADMIN ||
    section.instructor_id === scope ||
    section.instructor_id === null
  );
}

/** Filter a section list to the caller's scope. */
export function sectionsInScope<T extends { instructor_id: string | null }>(
  scope: AdminScope,
  sections: T[]
): T[] {
  return sections.filter((s) => isInScope(scope, s));
}
