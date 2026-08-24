// Site-wide constants for the setup/help content. Edit these in one place.
// Ported from course_website content/site.ts. The COURSE_APPS nav literal and
// quizAppUrl() are DELETED — one app, one origin (consolidation plan §3).

export const COURSE = "DSO-576";
export const COURSE_TITLE = "Python and Agentic Coding for Business Analytics";

// The EXACT subject line of the one email that carries a student's handle +
// access code. Quoted verbatim on the sign-in card, /me, /setup, /help and the
// glossary, so students can search their inbox for it — ONE constant, because
// this string lived in 11 places and drifted the first time it changed
// (2026-08-17). Change it here, and change the subject you actually send to
// match (docs/OPERATIONS.md §4.2).
export const CODE_EMAIL_SUBJECT = "DSO-576 Setup and Access Code";

// The PUBLIC setup TEST repo students clone during setup (the "Set up Python
// and your AI tools" chapter — named, not numbered: chapters get reordered) to prove
// their toolchain works: clone → `uv sync` → `uv run hello.py` (prints the
// SUCCESS line) → `bash check_setup.sh` (PASS/FAIL per tool). It exists ONLY to
// test the toolchain — it carries NO course material. Real course material is
// per-section and comes from the HW page (hw_weeks.clone_repo), never here.
// This repo is verified working; no per-term "CONFIRM" step remains.
export const SETUP_TEST_REPO = "pengshi-usc/00-setup";
export const SETUP_TEST_REPO_URL = `https://github.com/${SETUP_TEST_REPO}`;
export const SETUP_TEST_REPO_CLONE = `${SETUP_TEST_REPO_URL}.git`;
export const SETUP_TEST_FOLDER = "00-setup";

// The Pre-Course Survey — a USC Qualtrics form (preferred name, background,
// project preferences, GitHub username; plan §6). Moved OFF Brightspace to
// Qualtrics 2026-08-14 (Peng): USC Qualtrics is a USC system, so this is a
// channel change, not a FERPA question — the survey data still never enters
// this app. Unlike the old Brightspace home link, this deep-links the form
// itself, so the setup guide sends students straight to it.
// PER-TERM: reissue the form each term and update this URL (OPERATIONS.md §4.5).
export const PRE_COURSE_SURVEY_URL =
  "https://usc.qualtrics.com/jfe/form/SV_9RFWer8kWbr5SK2";

// Help / escalation contacts (from the syllabus).
export const HELPDESK_PHONE = "(213) 740-3000";
export const HELPDESK_EMAIL = "HelpDesk@marshall.usc.edu";

// Student-facing syllabus PDFs for Yeganeh's three Fall 2026 sections. The
// calendar API chooses by the signed-in student's opaque section id, so one
// student never has to choose among near-identical section numbers.
const SYLLABUS_URL_BY_SECTION: Readonly<Record<string, string>> = {
  ya_a: "/syllabi/dso576-fall-2026-section-16315.pdf",
  ya_b: "/syllabi/dso576-fall-2026-section-16316.pdf",
  ya_c: "/syllabi/dso576-fall-2026-section-16317.pdf",
};

/** The public syllabus PDF for a section, or null when none is published. */
export function syllabusUrlForSection(sectionId: string | null): string | null {
  return sectionId ? SYLLABUS_URL_BY_SECTION[sectionId] ?? null : null;
}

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
