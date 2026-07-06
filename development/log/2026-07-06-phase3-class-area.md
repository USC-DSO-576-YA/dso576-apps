# 2026-07-06 — Consolidation phase 3: class area

Plan §10.3. Suite: **174 passed + 1 skipped** (19 files; class area adds 55
tests over phase 2's 119), tsc clean, build clean (`/class` + 4 `/api/class/*`
routes in the route table). `in_class_work_app/` DELETED (its 78-test suite
retires with it); the old quiz suite trimmed to **84 passed + 1 skipped** after
`copySync.test.ts` died (it read the now-deleted sibling folder).

**DB note:** all new code targets the NEW `icw_submissions` shape from
`db/migrations/202610_consolidation.sql` (submissions keyed
`(session_id, student_id)`; name_key/identity_key/cohort/email columns gone).
The migration is written but NOT yet applied — pending the permission gate.
Unit tests are fully mocked; nothing here touched the live DB.

## Ported (proven code, not rewritten)

- `lib/class/`: `live.ts` (server-authoritative liveness + submit validation)
  and `strip.ts` (correct_choice guard) verbatim; `questions.ts` (bank CRUD +
  pure validation/stripping/scoring) verbatim with the DB import re-pointed at
  `lib/db`; `types.ts` with `SubmissionRow` rebuilt on the new shape;
  `sessions.ts` with `upsertSubmission` keyed on student_id,
  `getSubmissionByStudent`, NEW `listSubmissionsWithStudents` (students join —
  submissions no longer denormalize name/email), NEW `exportSessionCsv`
  (submission → session → section_id → sections via core/sections) and NEW
  `listStudentHistory` (client-safe, effective submitted_at) for /me in
  phase 6; `csv.ts` EXTENDED — legacy `cohort` column replaced by explicit
  `section` + `instructor` columns. `questions.seed.json` copied for the
  phase-7 bank import.
- API: `GET /api/class/live` (polled; strips instructor fields;
  section_known flag), `POST /api/class/submit` (16 KB body cap + burst
  ratelimit as before; upsert keyed student_id), `GET /api/class/my-submission`,
  NEW `GET /api/class/history`. `requireStudent` first line everywhere;
  `assertNoInstructorFields` on live + history payloads. Admin class routes are
  phase 7 (open/close/extend/tally/CSV already covered by lib/class).
- /class UI: `StudentLive` (487→~380 lines: autosave/debounce/sendBeacon,
  countdown with server clock offset, anti-copy deterrents, repopulate — all
  kept), `QuestionField`, `SaveIndicator`; `PromptView` + `InputsBox` moved
  from `components/quiz/` to `components/shared/` (one copy for both areas —
  they were already byte-identical minus comments). `styles/class.css` scoped
  under `.class-area`, imported after quiz.css.
- Tests ported/adapted: live (19, verbatim), questions+strip (20, verbatim),
  csv (10, incl. new section/instructor-column cases), sessions (6 —
  section-isolation trio + NEW upsert-by-student_id trio: one row per
  (session, student), separate rows per student, later autosave never clobbers
  an earlier finalize). Layer guard green: class/ imports core/foundations
  only, never quiz/.

## Died (by design)

- Anonymous gate + cached-code login (`icw_code` localStorage) + silent SSO
  bounce in StudentLive → the shared inline `SignInCard` + `dso_session`
  cookie; per-app brand bar → shared TopBar.
- `quizClient.ts` (cross-app HTTP resolve-code/sections/code-by-id) → direct
  `core/identity` / `core/sections` imports.
- `adminScope.ts`, app-local `ratelimit.ts`, `maskCode.ts`, `cookies.ts`,
  `auth.ts`, `sso.ts`, `courseApps.ts` — already absorbed into core/foundations
  in phase 1.
- AdminLive / QuestionManager UI (QR overlay dies with them) — NOT ported;
  phase 7 rebuilds the admin console on lib/class.
- Legacy submission identity columns (student_name/name_key/identity_key/
  email/cohort) — replaced by the student_id FK + joins.

## Deletions

- `git rm -r in_class_work_app/` (untracked node_modules/.next/.env.local
  subset wiped too; canonical secrets remain `practice_quiz_demo/.env`).
- `git rm practice_quiz_demo/web/src/lib/copySync.test.ts`.
- `.github/workflows/ci.yml`: `in_class_work_app/web` matrix entry removed
  (web, practice_quiz_demo/web, course_website, scripts remain).

## Deviations from the letter of the plan

- `PromptView`/`InputsBox` promoted to `components/shared/` instead of
  duplicating into `components/class/` — consolidation exists to kill hand-
  synced copies; quiz imports updated.
- `SaveIndicator`'s Retry button uses the standard `secondary small-btn`
  styling (the old app borrowed the quiz `copy-btn` class, which is
  quiz-scoped now).
