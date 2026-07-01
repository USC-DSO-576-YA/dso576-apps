// Site-wide constants. Edit these in one place.

export const COURSE = "DSO-576";
export const COURSE_TITLE = "Algorithmic Thinking with Python";

// The public course repo students clone in Stage 5.
export const REPO_URL = "https://github.com/pengshi-usc/dso576-unit1-envision-read";
export const REPO_CLONE = "https://github.com/pengshi-usc/dso576-unit1-envision-read.git";
export const REPO_FOLDER = "dso576-unit1-envision-read";

// Help / escalation contacts (from the syllabus).
export const HELPDESK_PHONE = "(213) 740-3000";
export const HELPDESK_EMAIL = "HelpDesk@marshall.usc.edu";

// Class sections are DATA-DRIVEN now: the canonical list lives in the shared
// Supabase `sections`/`instructors` tables and is served by the quiz app at
// `GET /api/sections` (the single `loadRealSections()` home — see MIGRATION_PLAN
// §1/§3.1/§3.4). This site consumes that contract over HTTP via its own thin
// same-origin `/api/sections` proxy; it does NOT keep a hardcoded section array.
// A section id is therefore just an opaque string.

/** One instructor (professor) as returned by the quiz app's `/api/sections`. */
export interface Instructor {
  id: string;
  name: string;
}

/**
 * One real section as returned by the quiz app's `/api/sections`. Day/time are
 * separate columns (`meeting_days` + `meeting_time`); the human-facing label is
 * RENDERED from them via `formatMeeting`, never baked into `label` (§2.2).
 */
export interface RealSection {
  id: string;
  label: string;
  instructor_id: string | null;
  instructor_name: string | null;
  github_org: string | null;
  meeting_days: string | null;
  meeting_time: string | null;
  enrollment_open: boolean;
}

export interface SectionsResponse {
  instructors: Instructor[];
  sections: RealSection[];
}

const DAYS_LABEL: Record<string, string> = {
  mon_wed: "Mon/Wed",
  tue_thu: "Tue/Thu",
};

/**
 * Render the human-facing "Mon/Wed 12:30 pm" display string from the section's
 * `meeting_days` + `meeting_time` columns (shared by the setup form's option
 * labels and any other display, §2.2). `meeting_time` is 24h "HH:MM" Pacific.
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
export function sectionDisplay(s: RealSection): string {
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

// CANONICAL COPY — keep in sync by hand across the 3 apps.
export const COURSE_APPS = [
  { key: "setup", label: "Setup", href: "https://dso576-setup.vercel.app", sso: false },
  { key: "practice", label: "Practice Quiz", href: "https://dso576-practice-quiz.vercel.app", sso: true },
  { key: "inclass", label: "In-Class Work", href: "https://dso576-in-class-work.vercel.app", sso: true },
] as const;

export type CourseAppKey = (typeof COURSE_APPS)[number]["key"];

/**
 * Base URL of the quiz app (the owner of `sections`/`access_codes`). Cross-app
 * reads (`GET /api/sections`, `POST /api/ensure-code`) hit this origin. Defaults
 * to the canonical `practice` entry in COURSE_APPS; `QUIZ_APP_URL` overrides it
 * (e.g. for a local/preview backend). Server-side only in practice.
 */
export function quizAppUrl(): string {
  const env = process.env.QUIZ_APP_URL?.trim();
  if (env) return env.replace(/\/+$/, "");
  const app = COURSE_APPS.find((a) => a.key === "practice");
  return (app?.href ?? "https://dso576-practice-quiz.vercel.app").replace(/\/+$/, "");
}
