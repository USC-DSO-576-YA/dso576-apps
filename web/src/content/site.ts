// Site-wide constants for the setup/help content. Edit these in one place.
// Ported from course_website content/site.ts. The COURSE_APPS nav literal and
// quizAppUrl() are DELETED — one app, one origin (consolidation plan §3).

export const COURSE = "DSO-576";
export const COURSE_TITLE = "Python and Agentic Coding for Business Analytics";

// The shared, week-1 PUBLIC course repo students clone in the setup account
// step (weekly course repos live in hw_weeks.clone_repo and show on /hw). This
// is the ONE repo used before /hw is unlocked, so it must be PUBLIC for the
// first two weeks (plan §2.3) — a student without an access code still clones it.
// CONFIRM/UPDATE these THREE constants before the term starts: point them at
// the real week-1 onboarding repo (e.g. "USC-DSO-576-PS/01-onboard"). The
// values below are a placeholder from the prior term.
export const REPO_URL = "https://github.com/pengshi-usc/dso576-unit1-envision-read";
export const REPO_CLONE = "https://github.com/pengshi-usc/dso576-unit1-envision-read.git";
export const REPO_FOLDER = "dso576-unit1-envision-read";

// USC Brightspace — home of the Pre-Course Survey (preferred name, background,
// project preferences, GitHub username; plan §6). Deep-linking the survey is
// per-term/per-instance, so we link the stable Brightspace home and tell the
// student to open "the Pre-Course Survey" there. CONFIRM before term.
export const BRIGHTSPACE_URL = "https://brightspace.usc.edu";

// Help / escalation contacts (from the syllabus).
export const HELPDESK_PHONE = "(213) 740-3000";
export const HELPDESK_EMAIL = "HelpDesk@marshall.usc.edu";

// Sections are DATA-DRIVEN: the canonical list lives in the sections/
// instructors tables and is served by GET /api/sections (core/sections). A
// section id is an opaque string; the human-facing label is RENDERED from the
// meeting_days + meeting_time columns via formatMeeting, never baked in.

/** One instructor (professor) as returned by GET /api/sections. */
export interface Instructor {
  id: string;
  name: string;
}

/** One section as returned by GET /api/sections. */
export interface SectionInfo {
  id: string;
  label: string;
  instructor_id: string | null;
  instructor_name: string | null;
  github_org: string | null;
  meeting_days: string | null;
  meeting_time: string | null;
}

const DAYS_LABEL: Record<string, string> = {
  mon_wed: "Mon/Wed",
  tue_thu: "Tue/Thu",
};

/**
 * Render the human-facing "Mon/Wed 12:30 pm" display string from the section's
 * `meeting_days` + `meeting_time` columns. `meeting_time` is 24h "HH:MM" Pacific.
 */
export function formatMeeting(meetingDays: string | null, meetingTime: string | null): string {
  const days = meetingDays ? DAYS_LABEL[meetingDays] ?? meetingDays : "";
  let time = "";
  if (meetingTime && /^\d{1,2}:\d{2}$/.test(meetingTime)) {
    const [hStr, m] = meetingTime.split(":");
    const h = Number(hStr);
    const ampm = h < 12 ? "am" : "pm";
    const h12 = h % 12 === 0 ? 12 : h % 12;
    time = `${h12}:${m} ${ampm}`;
  } else if (meetingTime) {
    time = meetingTime;
  }
  return [days, time].filter(Boolean).join(" ");
}

/** A section's full display label: its name plus the rendered day/time. */
export function sectionDisplay(s: SectionInfo): string {
  const meeting = formatMeeting(s.meeting_days, s.meeting_time);
  if (s.label && meeting) return `${s.label} — ${meeting}`;
  return s.label || meeting || s.id;
}

export type OS = "mac" | "windows" | "linux";

export const OS_LABEL: Record<OS, string> = {
  mac: "macOS",
  windows: "Windows",
  linux: "Linux",
};

export const OS_LIST: OS[] = ["mac", "windows", "linux"];

export function isOS(value: string): value is OS {
  return value === "mac" || value === "windows" || value === "linux";
}
