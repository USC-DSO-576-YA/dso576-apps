// Pure section helpers for the multi-instructor model. The section DATA is owned
// by the quiz app and fetched over HTTP (see quizClient.ts); these functions are
// the pure, unit-testable logic that runs over it — scope filtering (§3.2/D2)
// and the human-readable display label (§2.2/§2.4) shared by the admin picker,
// the student header, and the CSV `cohort` value.
import { SUPER_ADMIN, type AdminScope } from "./auth";

// The section shape as returned by the quiz app's GET /api/sections.
export interface SectionInfo {
  id: string;
  label: string;
  instructor_id: string | null; // null = shared (e.g. the `debug` section)
  instructor_name: string | null;
  meeting_days: string | null; // 'mon_wed' | 'tue_thu' | null (shared/debug)
  meeting_time: string | null; // 'HH:MM' Pacific, or null
  enrollment_open?: boolean;
}

const DAY_LABELS: Record<string, string> = {
  mon_wed: "Mon/Wed",
  tue_thu: "Tue/Thu",
};

/**
 * Format 'HH:MM' (24h) into a friendly '11:00 am' / '2:00 pm'. R4: the space
 * before am/pm is intentional — it makes this output IDENTICAL to the setup
 * site's `formatMeeting` (course_website/content/site.ts) so the same section
 * renders the same string in both apps.
 */
function fmtTime(hhmm: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return hhmm;
  let h = Number(m[1]);
  const min = m[2];
  const ampm = h >= 12 ? "pm" : "am";
  h = h % 12;
  if (h === 0) h = 12;
  return `${h}:${min} ${ampm}`;
}

/**
 * The human-readable "Mon/Wed 11:00am" display string, rendered from
 * meeting_days + meeting_time (NOT the bare `label`, which is now just a name).
 * This is the shared formatter used for the admin picker, the student header,
 * and the backfilled `icw_submissions.cohort` value (§2.2/§2.4). Falls back to
 * the section label when day/time are unset (e.g. the `debug` section).
 */
export function sectionDisplayLabel(section: Pick<SectionInfo, "label" | "meeting_days" | "meeting_time">): string {
  const day = section.meeting_days ? DAY_LABELS[section.meeting_days] ?? section.meeting_days : null;
  const time = section.meeting_time ? fmtTime(section.meeting_time) : null;
  if (day && time) return `${day} ${time}`;
  if (day) return day;
  return section.label || "Section";
}

/**
 * Is `section` within the admin's scope? Super-admin (SUPER_ADMIN) sees every
 * section; a scoped instructor sees their own sections PLUS the shared bucket
 * (instructor_id IS NULL — keyed on ownership, not is_real, per §2.2).
 *
 * R1: name + arg order are kept IDENTICAL to the quiz app's `isInScope`
 * (scope first, then section) so the two apps' scope helpers never diverge.
 */
export function isInScope(scope: AdminScope, section: Pick<SectionInfo, "instructor_id">): boolean {
  return scope === SUPER_ADMIN || section.instructor_id === scope || section.instructor_id == null;
}

/** Filter a section list to those in the admin's scope (scope-first, per R1). */
export function sectionsInScope(scope: AdminScope, sections: SectionInfo[]): SectionInfo[] {
  return sections.filter((s) => isInScope(scope, s));
}
