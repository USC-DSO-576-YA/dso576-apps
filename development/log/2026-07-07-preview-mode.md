# 2026-07-07 — Instructor preview mode (per PREVIEW_MODE_PLAN.md, post-cutover)

Implements the APPROVED preview design (`development/shared/PREVIEW_MODE_PLAN.md`,
locked with Peng 2026-07-06): two persistent per-instructor **preview
students** replace the 13 hard-coded debug students + the `debug` section.
Code-only session: the migration piece is WRITTEN but not applied to live; no
deploy, no commit (orchestrator does those). Tests fully mocked, live DB
untouched.

## DEVIATION from the plan doc (deliberate)

The plan doc specified `students.is_preview boolean`. Implemented instead as
**ONE column `preview_owner text unique references instructors(id)`** — NULL
for everyone, `'ps'`/`'ya'` on the two preview rows. Code derives
`is_preview = (preview_owner IS NOT NULL)` and exposes `is_preview: boolean`
in every payload (`StudentIdentity`, `/api/auth/me`, the monitor join).

Rationale: an admin scope maps to its preview row by an **unambiguous key
lookup** (`where preview_owner = 'ps'`) instead of a name-convention scan over
`is_preview` rows ("which of the flagged rows is mine?" has no principled
answer with a bare boolean, and matching on `name like '%(preview)%'` is
fragile). The unique constraint also makes "exactly one preview student per
instructor" a DB invariant rather than a seeding convention.

## Migration (PREVIEW MODE piece appended to `db/migrations/202610_consolidation.sql`)

- `alter table students add column preview_owner text unique references instructors(id);`
- Insert `('Peng (preview)', null, null, 'ps')` and
  `('Yeganeh (preview)', null, null, 'ya')` (NULL email → non-provisionable;
  codes minted lazily by `ensurePersonalCode` on first Start preview).
- **Delete the `debug` section's 13 students, then the `debug` section row**
  (cascades clean codes/attempts/items/submissions/profiles/check-ins). The
  2026-07-06 scripts-audit **§5c KEEP verdict on `seed_debug_codes.py` is
  superseded** — the script is `git rm`'d, the `debug` entry removed from
  `data/sections.json` (so `seed_core.py`/`import_core.py` never recreate it),
  and `db/reset_test_data.sql` now keeps `preview_owner is not null` rows
  instead of debug students. Audit log annotated in place.
- Down-migration (`202610_consolidation_down.sql`, revert FIRST): delete the
  two preview rows, drop the column. The debug section/students are NOT
  restored (test data, accepted; recoverable from git history if ever needed).
- `db/schema.sql` updated to the post-piece shape (column + retired-debug
  comments).

## What landed (all in `web/` unless noted)

- **core/identity**: `IDENTITY_SELECT`/`toIdentity` carry `preview_owner` →
  `StudentIdentity.is_preview`. `resolveStudentByEmailGithub` ASSERTS it never
  resolves a preview row (their NULL email already can't match — the guard
  makes it explicit); `signupStudent` can never create/relink one.
- **NEW core/preview.ts**: `getPreviewStudent(owner)` (missing row = 500,
  broken deployment), `configurePreview(owner, {section_id, module_id})`
  (validates the section EXISTS; **deliberately NO scope restriction** — either
  instructor may preview ANY section, per Peng; null section legal; null
  module clears the pin), `resetPreviewAttempt(owner, module_id)` (deletes
  only that student+module attempt; cascade cleans items).
- **Admin API** (requireAdmin first line; route-guard scan green):
  - `GET /api/admin/preview` — current state (section label + pinned/section/
    effective quiz numbers). Scoping: `ps`/`ya` → own row (an `as` naming the
    other instructor is 403); `all` → `?as=ps|ya`, default ps.
  - `POST /api/admin/preview` — "Start preview": configure + `ensurePersonalCode`
    → `resolveStudentByCode` → `setStudentSessionCookie` (route-layer
    composition; the browser's next student-page load IS the preview student;
    `dso_admin` untouched). `quiz_number` resolved via the new
    `lib/quiz/attempt.getModuleByQuizNumber` (+ `QUIZ_COUNT` bounds).
  - `POST /api/admin/preview/reset` — `{quiz_number, as?}` → attempt delete.
- **Admin UI**: `components/admin/PreviewBar.tsx` in `AdminShell` above the
  tabs (every tab): section dropdown (ALL sections from `/api/sections`,
  labels carry the instructor), quiz dropdown (13 + "Follow section"),
  **Start preview** (opens `/` in a NEW tab after the POST), **Reset quiz N
  attempt** (confirm-gated), current-state line, ps/ya picker for the `all`
  scope. Styles in `styles/admin.css` (`.admin-previewbar`, `.admin-pill.preview`).
- **Student-side banner**: `components/shared/PreviewBanner.tsx`, rendered by
  `TopBar` whenever `/api/auth/me` says `identity.is_preview` (and not on
  `/admin*`): fixed bottom bar "PREVIEW — viewing <section|no section> ·
  <Quiz N|section quiz> — [Back to admin] [Exit preview]". Exit = `DELETE
  /api/auth/login` then `/admin`. `/api/auth/me` carries `is_preview` via the
  identity object. Styles in `styles/chrome.css`.
- **Exclusions (Peng's rule: counted NOWHERE, shown "(preview)" where a
  monitor deliberately shows them)**:
  - `core/roster.listRosterStudents` filters preview rows → Roster tab, roster
    CSV export, overview student counts, and both participation columns (which
    key off this list's ids) all exclude them.
  - Both participation loaders (`lib/quiz/participation.committedByStudentModule`,
    `lib/class/participation.loadClassParticipation`) additionally carry a
    join-side guard (`students(preview_owner)`) so a directly-passed preview id
    still counts nothing.
  - `lib/class/sessions.listSectionStudents` (non-submitters + roster_count)
    excludes; `listSubmissionsWithStudents` carries `is_preview`;
    `exportSessionCsv` drops preview rows; the monitor route excludes preview
    from `submitted_count` and the client tally, and renders a "(preview)"
    pill on the shown row.
  - `lib/me/profile.latestCheckins` (Overview feed) drops preview check-ins.
  - Provisioning: `core/github.provisionRepo` refuses `is_preview` students
    (`not_provisionable`, belt over the NULL-email suspenders — covers
    `/api/setup/provision`); `hw/homework.provisionSectionWeek` excludes them
    from the batch entirely.
  - `scripts/`: `pull_responses.py` (grading copies AND `--participation`),
    `export_students.py`, `export_grades.py` (via the shared
    `iter_student_grading`) all add `preview_owner is null`.
  - Dossier stays accessible (fine as-is, per plan).
- **Docs**: DATA_MODEL.md (column + exclusion rule + debug removal + applied
  status corrected), OPERATIONS.md §11 (preview/reset/exit runbook),
  ANALYTICS.md (exclusion note), OVERVIEW.md routing row, scripts/README.md.

## Verification (2026-07-07)

- `cd web && npx vitest run` — **459 passed + 1 skipped** (baseline 420+1;
  +39: core/preview, preview routes, per-site exclusion suites
  `roster.preview` / `participation.preview` ×2 / sessions + monitor +
  check-ins feed + provisioning additions, `/api/auth/me` is_preview). Layer
  guard + route-guard static scan green (new routes are requireAdmin-first,
  core/preview imports foundations only).
- `npx tsc --noEmit` clean; `npm run build` clean (both preview routes emit).
- `scripts`: `uv run pytest test_answered.py` (1 passed); `--help` smokes on
  the three touched exporters; `seed_core.py --dry-run` / `import_core.py
  --dry-run` validate the debug-less `sections.json` (5 sections).

## For the orchestrator (not done here, by instruction)

1. Apply the PREVIEW MODE piece of `202610_consolidation.sql` to live, then
   `uv run check_rls.py` (no new tables, but the habit stands).
2. Deploy; verify in Chrome: Start preview from each scope, banner + exit,
   monitor pill, tally/roster counts unchanged by preview activity, reset.
3. Commit (this session touched `db/`, `data/`, `scripts/`, `web/`, `docs/`,
   `development/`; `scripts/seed_debug_codes.py` is a staged `git rm`).
