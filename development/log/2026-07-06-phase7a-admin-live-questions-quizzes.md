# 2026-07-06 — Phase 7a: admin console Live Class · Questions · Quizzes tabs

Plan §6 (console rows for these tabs), §4 (API namespaces), §12 (port map).
Live Class is now the console's **default tab** (plan §6 / decision record).

## What shipped

### Live Class tab (`web/src/components/admin/LiveClassTab.tsx`) — DEFAULT
Ported from `in_class_work_app AdminLive.tsx` (via git history, `98e0ea2`):
scope-filtered section picker → question picker from the bank (plus the blank
ad-hoc box) → student-view preview (reuses the /class `QuestionField` +
`PromptView` + `InputsBox` inside a `.class-area` wrapper, so the preview IS
the student rendering) → "Open N minutes". Live monitor: server-offset
countdown, MCQ tally (correct choice marked), per-field response list
(4s auto-refresh), extend +1/+2/+5, close-now, **non-submitters** (section
roster minus submitters — new; possible now that students are roster rows) and
"N of M responded". Sessions table (scoped, newest first, counts, live pill)
with per-session CSV download.

**Died in the port:** the QR/join overlay + `qrcode` dependency (plan §3 — one
domain, students already signed in), the component-local admin login and
`CourseNav`/brandbar chrome (AdminShell owns auth + chrome), the legacy
`student_id`/`cohort` monitor identity (now name + email from the students join).

### Questions tab (`QuestionsTab.tsx`)
Ported from `QuestionManager.tsx`: bank list (reorder/edit/archive/restore),
create/edit editor with a **live student-view preview panel** (side-by-side,
same /class components), JSON import/export (upsert on slug; replace-all
archives absent slugs), and a new **"Import starter bank (seed)"** button that
imports `web/src/lib/class/questions.seed.json` server-side
(`POST …/questions/import { seed: true }`).

### Quizzes tab (`QuizzesTab.tsx`)
Ported from `practice_quiz_demo AdminApp.tsx` (SectionSwitcher + ScheduleView):
per-section **Current vs *Schedule says*** with ⚠ on divergence, one-click
**"Set to scheduled"** (only shown when diverging), manual override picker
(Quiz 1–13), and the read-only advance schedule per section (advance_at =
quiz_date @ meeting_time, Pacific; past rows dimmed). Every set flows through
`setSectionQuiz` → `quiz_change_log` (trigger `manual`, actor = admin scope).
The UI states that the homework week follows automatically (it keys off the
same `current_module_id`).

### API routes (all: `requireAdmin` first line; section scope enforced)
- `GET  /api/admin/class/state?section=` — scoped sections + bank + live session
- `POST /api/admin/class/open|extend|close` — section-targeted lifecycle
- `GET  /api/admin/class/sessions` — scoped session list + counts
- `GET  /api/admin/class/submissions?session=` — monitor + non_submitters
  (scope checked against the SESSION's section — id guessing is blocked)
- `GET  /api/admin/class/export?session=` — CSV (`exportSessionCsv`; filename
  from the run label, else date+slug)
- `GET/POST/PATCH/DELETE /api/admin/class/questions` — bank CRUD (soft archive)
- `GET/POST /api/admin/class/questions/import` — export JSON / import (+seed)
- `GET  /api/admin/quiz/status` — Current-vs-scheduled rows + schedule view
- `POST /api/admin/quiz/set` — manual override / set-to-scheduled

### Lib
- `lib/quiz/adminStatus.ts` (NEW): pure `buildQuizStatusRows` (divergence
  computation) + `loadQuizStatus(scope)`; `currentQuizBySection` exported from
  `advance.ts`.
- `lib/class/sessions.ts`: + `listSectionStudents(sectionId)` (roster read for
  non-submitters; full roster management stays in 7b).

### Shell + styles
`AdminShell.tsx`: default tab → **Live Class**; Questions/Quizzes/Homework
wired; Roster/Overview remain phase-7b stubs. `styles/admin.css` extended
(scoped `.admin-area` utilities, live banner/timer/tally/monitor, editor split
with preview panel, tables, pills, divergence highlight).

## Tests (mocked only; no live DB)
- `app/api/admin/class/route.test.ts` (17): 401-first-line across all 7
  handlers; ps↔ya scope rejection (incl. session-id guessing on
  submissions/export); `all` allowed; open→extend→close flow incl. blank box,
  bad minutes, 404s, `already_open` 409; sessions live-flag; monitor
  non-submitters; CSV content + filenames.
- `app/api/admin/class/questions/route.test.ts` (12): 401 everywhere; REAL
  validation on create/edit/import (bad slug / no title / <2 MCQ choices /
  duplicate slugs → 400, nothing written); seed import (validated, counts);
  export attachment.
- `app/api/admin/quiz/route.test.ts` (7): 401; ya→ps 403 (setSectionQuiz never
  called); `all` allowed; trigger `manual` + actor=scope; body validation;
  lib error surfacing.
- `lib/quiz/adminStatus.test.ts` (6): divergence pure function — in-sync,
  behind, ahead, floor-at-1, no-schedule (never diverges), missing current.

## Verification
- `npx vitest run`: **332 passed | 1 skipped** (was 290+1; +42, incl. the
  layer guard — routes compose lib/class + lib/quiz; libs stay disjoint).
- `npx tsc --noEmit`: clean.
- `npm run build`: green; all 11 new `/api/admin/{class,quiz}/*` routes emitted.

No commits, no schema changes, no live-DB access. `practice_quiz_demo` left in
place (deleted in 7c). Next: 7b (Roster + Overview tabs, participation columns).
