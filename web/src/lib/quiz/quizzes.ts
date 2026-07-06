// Canonical quiz table: quiz_number <-> slug <-> unit. One home for the mapping
// (derived from tools/build_syllabi.py SECTIONS + the 4-unit course structure).
// Used by the admin section-switcher dropdown and the student landing copy.

export interface UnitInfo {
  unit: number;
  name: string;
}

export const QUIZ_COUNT = 13;

/** quiz_number (1..13) -> unit. Q1-2 U1, Q3-6 U2, Q7-10 U3, Q11-13 U4. */
export function unitForQuiz(quizNumber: number): UnitInfo {
  if (quizNumber <= 2) return { unit: 1, name: "Envision" };
  if (quizNumber <= 6) return { unit: 2, name: "Decompose" };
  if (quizNumber <= 10) return { unit: 3, name: "Validate" };
  return { unit: 4, name: "Refine" };
}

/** Zero-padded slug for a quiz number: 1 -> "quiz-01", 13 -> "quiz-13". */
export function slugForQuiz(quizNumber: number): string {
  return `quiz-${String(quizNumber).padStart(2, "0")}`;
}

/**
 * Heading for a quiz: "Quiz N — Title". De-duplicates a label that already
 * begins with "Quiz N —" (the seed `data/quiz-NN.json` labels do) so callers
 * can safely prepend the quiz number without doubling it.
 */
export function quizHeading(quizNumber: number, label: string): string {
  const title = label.replace(/^\s*Quiz\s+\d+\s*[—–-]\s*/i, "").trim();
  return `Quiz ${quizNumber} — ${title}`;
}

/** Parse a quiz number out of a slug; null if it isn't a quiz-NN slug. */
export function quizNumberForSlug(slug: string): number | null {
  const m = /^quiz-(\d{2})$/.exec(slug);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 1 && n <= QUIZ_COUNT ? n : null;
}

/** Full list, handy for admin dropdowns. */
export const QUIZZES = Array.from({ length: QUIZ_COUNT }, (_, i) => {
  const quizNumber = i + 1;
  return {
    quiz_number: quizNumber,
    slug: slugForQuiz(quizNumber),
    ...unitForQuiz(quizNumber),
  };
});
