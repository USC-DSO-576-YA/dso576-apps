import { isInstructorId, type InstructorId } from "../core/instructors";

// Homework deadlines can differ from the quiz/class start time that supplies
// their date. Yeganeh's sections share one deadline across all meeting times:
// 11:00 am on the day of the quiz that closes the module.
const HOMEWORK_DUE_TIME_BY_INSTRUCTOR: Partial<Record<InstructorId, string>> = {
  ya: "11:00",
};

/**
 * Apply an instructor's homework deadline policy to a quiz-day Pacific wall
 * clock ("YYYY-MM-DDTHH:MM"). Instructors without an override keep the quiz
 * start time. Malformed input passes through so the UI's formatter can fail
 * soft to its static fallback copy.
 */
export function applyHomeworkDeadline(
  quizStartsAt: string | null,
  instructorId: string | null
): string | null {
  if (!quizStartsAt) return null;
  const dueTime = isInstructorId(instructorId)
    ? HOMEWORK_DUE_TIME_BY_INSTRUCTOR[instructorId]
    : undefined;
  if (!dueTime) return quizStartsAt;
  const match = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}$/.exec(quizStartsAt);
  return match ? `${match[1]}T${dueTime}` : quizStartsAt;
}
