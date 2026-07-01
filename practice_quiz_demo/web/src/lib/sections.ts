import { getServiceClient } from "./supabase";
import type { MeetingDays } from "@/data/schedule";

// Data-driven sections (multi-instructor). This is the ONE home for reading the
// real section list from the DB (owner of `instructors`/`sections`). The quiz
// app's own call sites import this directly; cross-app consumers (in-class app,
// setup site) read it over HTTP via GET /api/sections — they do NOT copy it.
//
// Section ids are opaque `string`s now; meaning lives in the columns
// (instructor_id / meeting_days / meeting_time). `MeetingDays` (data/schedule.ts)
// only keys the schedule.

export interface RealSection {
  id: string;
  label: string;
  instructor_id: string | null; // null = shared (e.g. debug)
  instructor_name: string | null;
  github_org: string | null; // joined from instructors
  meeting_days: MeetingDays | null; // null for shared/debug
  meeting_time: string | null; // 'HH:MM' Pacific
  enrollment_open: boolean;
}

interface SectionJoinRow {
  id: string;
  label: string;
  instructor_id: string | null;
  meeting_days: string | null;
  meeting_time: string | null;
  enrollment_open: boolean | null;
  instructors: { name: string | null; github_org: string | null } | null;
}

const SECTION_SELECT =
  "id, label, instructor_id, meeting_days, meeting_time, enrollment_open, instructors(name, github_org)";

function mapSectionRow(s: SectionJoinRow): RealSection {
  return {
    id: s.id,
    label: s.label,
    instructor_id: s.instructor_id ?? null,
    instructor_name: s.instructors?.name ?? null,
    github_org: s.instructors?.github_org ?? null,
    meeting_days: (s.meeting_days as MeetingDays | null) ?? null,
    meeting_time: s.meeting_time ?? null,
    enrollment_open: s.enrollment_open ?? true,
  };
}

/**
 * All REAL sections (is_real=true), joined to their instructor.
 *
 * REAL-ONLY on purpose: the cron/schedule auto-advance (`advanceSectionsBySchedule`
 * in admin.ts) loops these, so the shared `debug` section (instructor_id IS NULL,
 * is_real=false) must NOT appear here — it must never be auto-advanced. For the
 * cross-app read that also needs the shared bucket, use `loadSectionsForApi()`.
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
 * Sections for the cross-app read served by GET /api/sections: the REAL sections
 * (is_real=true) PLUS the SHARED bucket (instructor_id IS NULL, e.g. debug). The
 * in-class app resolves section ownership (`canActOnSection`) from this list, and
 * the shared section is actionable by any instructor in BOTH apps — so it must be
 * present here even though it is not a real, schedule-driven section. Do NOT wire
 * this into the cron/advance path (see `loadRealSections`).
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

// ---------------------------------------------------------------------------
// Admin scope helper (plan §2.2/§3.2/D2). The super-admin scope (SUPER_ADMIN)
// sees every section; otherwise a scoped instructor sees their own sections PLUS
// the shared bucket (instructor_id IS NULL, e.g. debug). The SAME predicate
// governs section-targeted WRITES (setSectionQuiz, enrollment): allowed iff in
// scope. Helper name + signature are kept IDENTICAL to the in-class app (R1).
// ---------------------------------------------------------------------------

/** The super-admin scope: the legacy ADMIN_PASSWORD login, sees/writes everything. */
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
