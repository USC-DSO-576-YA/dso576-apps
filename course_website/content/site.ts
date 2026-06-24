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
