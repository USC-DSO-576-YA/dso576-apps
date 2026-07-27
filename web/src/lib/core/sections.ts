import { getServiceClient } from "../db";

// Data-driven sections + admin scoping — the ONE home for reading the section
// list and enforcing per-instructor scope. Merges practice_quiz_demo
// sections.ts (loadRealSections / loadSectionsForApi / scope predicates) with
// in_class_work_app adminScope.ts (scopedSections / canActOnSection), now
// DB-direct — the old cross-app HTTP hop is gone.
//
// Section ids are opaque strings; meaning lives in the columns
// (instructor_id / meeting_days / meeting_time).

export interface RealSection {
  id: string;
  label: string;
  instructor_id: string | null; // null = shared (e.g. debug)
  instructor_name: string | null;
  github_org: string | null; // joined from instructors
  meeting_days: string | null; // e.g. 'mon_wed'; null for shared/debug
  meeting_time: string | null; // 'HH:MM' Pacific
}

interface SectionJoinRow {
  id: string;
  label: string;
  instructor_id: string | null;
  meeting_days: string | null;
  meeting_time: string | null;
  instructors: { name: string | null; github_org: string | null } | null;
}

// Sections carry no signup/enrollment state — the app is pre-assigned, not
// self-serve (plan §4.8); this list is read for admin pickers + scoping only.
const SECTION_SELECT =
  "id, label, instructor_id, meeting_days, meeting_time, instructors(name, github_org)";

function mapSectionRow(s: SectionJoinRow): RealSection {
  return {
    id: s.id,
    label: s.label,
    instructor_id: s.instructor_id ?? null,
    instructor_name: s.instructors?.name ?? null,
    github_org: s.instructors?.github_org ?? null,
    meeting_days: s.meeting_days ?? null,
    meeting_time: s.meeting_time ?? null,
  };
}

/**
 * All REAL sections (is_real=true), joined to their instructor.
 *
 * REAL-ONLY on purpose: the cron/schedule auto-advance loops these, so the
 * shared `debug` section (instructor_id IS NULL, is_real=false) must NOT appear
 * here — it must never be auto-advanced. For reads that also need the shared
 * bucket, use `loadSectionsForApi()`.
 */
export async function loadRealSections(): Promise<RealSection[]> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("sections")
    .select(SECTION_SELECT)
    .eq("is_real", true)
    .order("instructor_id", { ascending: true, nullsFirst: false })
    .order("id", { ascending: true });
  if (error) throw error;
  const rows = (data ?? []) as unknown as SectionJoinRow[];
  return rows.map(mapSectionRow);
}

/**
 * The REAL sections (is_real=true) PLUS the SHARED bucket (instructor_id IS
 * NULL, e.g. debug). Admin scoping resolves section ownership from this list —
 * the shared section is actionable by any instructor. Do NOT wire this into the
 * cron/advance path (see `loadRealSections`).
 */
export async function loadSectionsForApi(): Promise<RealSection[]> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("sections")
    .select(SECTION_SELECT)
    .or("is_real.eq.true,instructor_id.is.null")
    .order("instructor_id", { ascending: true, nullsFirst: false })
    .order("id", { ascending: true });
  if (error) throw error;
  const rows = (data ?? []) as unknown as SectionJoinRow[];
  return rows.map(mapSectionRow);
}

/** The instructors list (for GET /api/sections). */
export async function loadInstructors(): Promise<{ id: string; name: string }[]> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("instructors")
    .select("id, name")
    .order("sort_order", { ascending: true });
  if (error) throw error;
  return (data ?? []).map((r) => ({ id: r.id as string, name: r.name as string }));
}

/** One section's display label (e.g. for the top-bar menu). Null if unknown. */
export async function getSectionLabel(sectionId: string): Promise<string | null> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("sections")
    .select("label")
    .eq("id", sectionId)
    .maybeSingle();
  if (error) throw error;
  return (data?.label as string | undefined) ?? null;
}

// ---------------------------------------------------------------------------
// Admin scope. The super-admin scope (SUPER_ADMIN) sees every section;
// otherwise a scoped instructor sees their own sections PLUS the shared bucket
// (instructor_id IS NULL, e.g. debug). The SAME predicate governs
// section-targeted WRITES: allowed iff in scope.
// ---------------------------------------------------------------------------

/** The super-admin scope: the ADMIN_PASSWORD login, sees/writes everything. */
export const SUPER_ADMIN = "all";
export type AdminScope = typeof SUPER_ADMIN | string; // 'all' | instructor_id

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

/** The sections this admin may see/act on (super-admin sees all). */
export async function scopedSections(scope: AdminScope): Promise<RealSection[]> {
  return sectionsInScope(scope, await loadSectionsForApi());
}

/** The ids of this admin's in-scope sections, or `null` for the super-admin (all). */
export async function scopedSectionIds(scope: AdminScope): Promise<string[] | null> {
  if (scope === SUPER_ADMIN) return null;
  return (await scopedSections(scope)).map((s) => s.id);
}

/**
 * May this admin act on `sectionId`? The section must EXIST (even for the
 * super-admin — a garbage id should read as forbidden/404 at the route, not
 * surface later as an FK 500); then super-admin: always, otherwise it must be
 * owned by the caller (instructor_id === scope) OR shared (instructor_id IS
 * NULL). Unknown sections are rejected.
 *
 * The existence check queries the sections TABLE directly — any row counts,
 * including retired (is_real=false) sections. Resolving via
 * loadSectionsForApi() would hide retired sections and 403 historical
 * exports/dossiers even for the super-admin or the owning instructor.
 */
export async function canActOnSection(
  scope: AdminScope,
  sectionId: string
): Promise<boolean> {
  if (!sectionId) return false;
  const db = getServiceClient();
  const { data, error } = await db
    .from("sections")
    .select("id, instructor_id")
    .eq("id", sectionId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return false;
  if (scope === SUPER_ADMIN) return true;
  // Owned (retired or not) or shared (instructor_id IS NULL) → actionable.
  return isInScope(scope, { instructor_id: (data.instructor_id as string | null) ?? null });
}
