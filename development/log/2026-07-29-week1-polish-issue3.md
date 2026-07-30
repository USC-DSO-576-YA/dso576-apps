# 2026-07-29 — Week-1 polish (issue #3): honor line on /quiz + calendar/schedule drift guard

Issue #3's four small week-1 items. Two fixed in code, two are Peng-decision
items left unchanged and framed below. No commit yet (working session).

## 1. Honor / no-AI statement on /quiz — FIXED

The QuizRunner title card now carries ONE muted line under the stakes
signpost:

> Typed by hand, no pasting, and on your honour without AI — this is your
> training for the in-class quiz. Tutoring with your agent outside the quiz is
> separate, and encouraged.

Source wording: `course_contents/modules/01-onboard/01-handout.md` ("typed by
hand, no pasting, and on your honour without AI" + the "read `tutor.md` and
tutor me" agent-tutoring pointer) and the syllabus AI Policy ("The practice
quiz is on your honor… never use AI to generate your answers"). Constant
`HONOR_TEXT` lives in `web/src/components/quiz/sampleState.ts`; rendered in
`QuizRunner.tsx`; asserted in `QuizRunner.test.tsx`.

## 2. BRIGHTSPACE_URL "CONFIRM before term" — NEEDS PENG

`web/src/content/site.ts:23` still points at https://brightspace.usc.edu with
the CONFIRM marker left in place. Nothing in-repo can prove an external URL;
Peng must load it once before term (and decide whether to deep-link the
Pre-Course Survey or keep the stable home link).

## 3. SETUP_LANDING_UNTIL_ISO = 2026-08-30 — NEEDS PENG

The signed-out landing flips /setup → /hw on Mon 8/31 — the very day of the
Mon/Wed Quiz 1 (Tue/Thu Quiz 1 is 9/1). Tradeoff: flip 8/30 = setup stragglers
in quiz week land on /hw and must find /setup themselves; extending to 9/2
keeps /setup the landing through both sections' Quiz 1 at the cost of
hw-focused students landing on setup two extra days. The 8/30 value was Peng's
2026-07-27 "week 1 only" call — left unchanged pending his confirmation.

## 4. calendar.csv ⇄ quiz_schedule.csv drift guard — FIXED

New `web/src/lib/quiz/schedule-calendar.test.ts` (colocated with the existing
quiz_schedule.csv well-formedness guard in `schedule.test.ts`): for every real
section in `data/sections.json` it maps section → (instructor, meeting_days)
track, then asserts every "Quiz N" note in `data/calendar.csv` falls on that
track's `quiz_schedule.csv` date — parsed with the same `parseDateText` year
inference /calendar renders with — with matching weekday word, each quiz noted
exactly once, both directions. Verified it fails loudly on a seeded divergence
(Quiz 3→4 note flip) and passes today.

`cd web && npx tsc --noEmit` clean; `npx vitest run` 92 files / 906 passed.
