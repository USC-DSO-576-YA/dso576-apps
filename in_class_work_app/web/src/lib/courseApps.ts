// CANONICAL COPY — keep in sync by hand across the 3 apps.
export const COURSE_APPS = [
  { key: "setup", label: "Setup", href: "https://dso576-setup.vercel.app", sso: false },
  { key: "practice", label: "Practice Quiz", href: "https://dso576-practice-quiz.vercel.app", sso: true },
  { key: "inclass", label: "In-Class Work", href: "https://dso576-in-class-work.vercel.app", sso: true },
] as const;

export type CourseAppKey = (typeof COURSE_APPS)[number]["key"];
