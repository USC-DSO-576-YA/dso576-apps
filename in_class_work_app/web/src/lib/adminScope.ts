// Server-side admin scoping helpers (§3.2/D2). Bridges the admin cookie scope to
// the quiz app's section data (fetched over HTTP) and enforces per-instructor
// ownership on section-targeted admin actions.
import { fetchSections } from "./quizClient";
import { sectionsInScope, isInScope, type SectionInfo } from "./sections";
import { SUPER_ADMIN, type AdminScope } from "./auth";

/** The sections this admin may see/act on (super-admin sees all). */
export async function scopedSections(scope: AdminScope): Promise<SectionInfo[]> {
  return sectionsInScope(scope, await fetchSections());
}

/** The ids of this admin's in-scope sections, or `null` for the super-admin (all). */
export async function scopedSectionIds(scope: AdminScope): Promise<string[] | null> {
  if (scope === SUPER_ADMIN) return null;
  return (await scopedSections(scope)).map((s) => s.id);
}

/**
 * May this admin act on `sectionId`? Super-admin: always. Otherwise the section
 * must exist and be owned by the caller (instructor_id === scope) OR be shared
 * (instructor_id IS NULL). Unknown sections are rejected.
 */
export async function canActOnSection(scope: AdminScope, sectionId: string): Promise<boolean> {
  if (!sectionId) return false;
  if (scope === SUPER_ADMIN) return true;
  const all = await fetchSections();
  const target = all.find((s) => s.id === sectionId);
  if (!target) return false;
  return isInScope(scope, target);
}
