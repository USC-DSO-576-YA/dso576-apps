# YA homework deadline — 2026-08-24

## Decision

Every Yeganeh (`ya`) section uses **11:00 am** as the homework deadline on the
date of the quiz that closes the module. This includes the 11:00 am, 12:30 pm,
and 2:00 pm sections.

## Implementation

- Added a pure instructor-level deadline policy in
  `web/src/lib/hw/deadline.ts`.
- `/api/hw` still gets the deadline date from the current module's quiz row,
  then applies the instructor's deadline time.
- The quiz schedule and automatic quiz advance remain unchanged; the 2:00 pm
  section still takes and advances quizzes at 2:00 pm.
- The student page now says `Due before <date and time>` and no longer labels
  the deadline as “start of class,” which is not true for the later YA sections.

## Regression coverage

- A `ya_c` (2:00 pm) route case must return `11:00` on the same quiz date.
- A PS section must retain its scheduled quiz-start deadline.
- The homework view must show the exact deadline without “start of class.”
