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

// Class sections — ids match the shared Supabase `sections` table the other two
// course apps use ('mon_wed' | 'tue_thu'). Labels match those rows.
export type SectionId = "mon_wed" | "tue_thu";

export const SECTIONS: { id: SectionId; label: string }[] = [
  { id: "mon_wed", label: "Mon/Wed 12:30 pm" },
  { id: "tue_thu", label: "Tue/Thu 9:30 am" },
];

export function isSection(value: string): value is SectionId {
  return value === "mon_wed" || value === "tue_thu";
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
  { key: "setup", label: "Setup", href: "https://dso576-setup.vercel.app" },
  { key: "practice", label: "Practice Quiz", href: "https://dso576-practice-quiz.vercel.app" },
  { key: "inclass", label: "In-Class Work", href: "https://dso576-in-class-work.vercel.app" },
] as const;

export type CourseAppKey = (typeof COURSE_APPS)[number]["key"];
