export type LessonSlug =
  | "1-4-values"
  | "1-4-comparisons"
  | "1-4-precedence"
  | "1-5-functions"
  | "1-5-conditionals";

export interface LessonInfo {
  slug: LessonSlug;
  number: string;
  title: string;
  minutes: string;
}

export const LESSONS: LessonInfo[] = [
  { slug: "1-4-values", number: "1", title: "Values and types", minutes: "4 min" },
  { slug: "1-4-comparisons", number: "2", title: "Comparisons", minutes: "3 min" },
  {
    slug: "1-4-precedence",
    number: "3",
    title: "Order of operations",
    minutes: "5 min",
  },
  { slug: "1-5-functions", number: "4", title: "Functions", minutes: "5 min" },
  {
    slug: "1-5-conditionals",
    number: "5",
    title: "Conditionals",
    minutes: "5 min",
  },
];

export function isLessonSlug(value: string): value is LessonSlug {
  return LESSONS.some((lesson) => lesson.slug === value);
}
