# 2026-07-06 — Phase 7b: admin console Roster · Overview tabs + participation

Plan §6 (Roster + check-in console rows; **participation decision: two plain
sortable columns, NO composite score**), §3 (two-phase rules — the enrollment
lock toggle; GitHub username changes are ADMIN-ONLY and live here), §4
(`/api/admin/roster/*`, `POST /api/admin/enrollment`), §5c (`pull_responses.py`
gains participation counts, replacing the separately-planned
`export_participation.py`). All six console tabs are now live.

## What shipped

### Participation (the locked decision, both surfaces)
Two plain columns, formula identical in the Roster tab and the offline CSV:

- **In-class** = the student's `icw_submissions` whose SESSION belongs to
  their CURRENT section ÷ sessions ever held for that section (whole term).
  **Zero-sessions guard**: no sessions held → rate is `null`/blank ("—"),
  never NaN/0%-by-division.
- **Quiz** = committed `attempt_items` on the section's CURRENT quiz
  (`sections.current_module_id`), shown against the module's `required_count`.

Layering (dossier pattern from phase 6 — composition in ROUTES, the layer
guard stays green):
- `web/src/lib/class/participation.ts` — sessions-held / submissions grouping
  + `inClassRate` (class-area-pure).
- `web/src/lib/quiz/participation.ts` — `currentModuleBySection` +
  committed-per-(student,module) grouping, chunked `.in()` reads
  (quiz-area-pure; ported from old `course_website lib/adminRoster.ts`
  `loadQuizParticipation`, keyed by module_id).
- `web/src/app/api/admin/roster/assemble.ts` — the ROUTE-layer composition:
  core roster + class + quiz + me (latest check-ins) merged by the pure
  `buildRosterRows` (unit-tested).

### `web/src/lib/core/roster.ts` (core — students/codes/enrollment)
Ported/merged from old `course_website lib/adminRoster.ts` + the phase-2-
deferred `practice_quiz_demo lib/admin.ts` roster/codes helpers:
`listRosterStudents(scope)` (code PRESENCE only + onboarding `cw_repos`
state), `addStudent` (+ code mint), `updateStudent` — **THE admin-only GitHub
change path** (GH_RE-validated; `github_taken` 409; a SECTION MOVE requires
the `'all'` scope), `revealCode` / `remintCode` (delete row + fresh mint — old
code AND its session cookie die instantly), `setEnrollmentOpen`,
`parseRosterCsv` / `buildImportPlan` / `importRosterCsv` (per-section,
re-runnable, `import_roster.py` semantics: match by normalized email, name +
section authoritative, codes minted for new students, this section's absentees
flagged `on_roster=false`, never deleted, other sections untouched; GitHub
from a CSV only FILLS a blank link), `toCsv`.

### Routes (requireAdmin FIRST line everywhere; ps/ya scope enforced)
- `GET  /api/admin/roster` — rows + participation + check-in summary + section
  meta (raw codes NEVER in the list payload)
- `POST/PATCH /api/admin/roster/student` — add (+ code shown once) / inline
  edit incl. github_username + section move
- `POST /api/admin/roster/code/reveal` · `POST /api/admin/roster/code/remint`
- `POST /api/admin/roster/import` — `{section_id, csv}` → report
  added/updated/flagged_absent/skipped/codes_minted
- `GET  /api/admin/roster/export[?section=X]` — CSV attachment WITH access
  codes + participation counts (the phase-2 "email codes" artifact)
- `POST /api/admin/enrollment` — `{section_id, enrollment_open}` (the lock)
- `GET  /api/admin/overview` — headline counts + sections (lock state +
  current quiz + student count) + sessions-today (Pacific) + the check-ins
  feed (`latestCheckins(scope)`) — route-layer composition, same as roster

### Roster tab (`web/src/components/admin/RosterTab.tsx`)
Scope-filtered table: name → `/admin/student/[id]` dossier link · email ·
GitHub (inline-editable, links out; repo glyph/⚠ from cw_repos) · section
(select in edit mode, 'all' scope only) · access code (masked bullets +
Reveal/Copy/Hide + Re-mint w/ confirm) · check-in dot + age (**click the
header → struggling sorts to top**) · the two sortable participation columns
(asc = least participation first). Chips with live counts: Missing repo ·
Missing GitHub · Off-roster · No code · Low participation (<50% in-class or 0
committed on an active quiz) · Struggling. Add-student card (+ code shown
once), per-section CSV import card with the full report, Export CSV (respects
the section filter), and the **Enrollment lock panel** — per-section
Open/Locked pill + toggle with the phase-1/phase-2 explanation and a confirm
on lock. No delete button on purpose: neither old UI had one; `on_roster`
flagging is the deactivate path.

### Overview tab (`OverviewTab.tsx`)
Stat cards (students in scope · sections + how many enrolling · class sessions
today/open now · struggling count), per-section table (instructor, students,
current quiz, enrollment state), the check-ins feed (who/status/message/when,
newest first, struggling rows highlighted, names → dossier), pointer cards
that switch to Roster / Live Class / Quizzes (AdminShell passes `setTab`).

### `scripts/pull_responses.py` — participation counts (plan §5c)
New `--participation` mode (mutually exclusive with `--module/--all`, same CLI
style): writes `out/participation.csv` — per real-section student:
`inclass_submitted`, `inclass_sessions_held`, `inclass_rate` (blank on zero
sessions), committed per module (`quiz-01_committed` … ordered by quiz
number), `quiz_committed_total`. Counts only, read-only, no response content.
This REPLACES the planned `export_participation.py`. Verified `--help` and one
read-only live run (13 test students, real counts).

## Tests (all mocked; suite 332+1 → **378 passed + 1 skipped**, 46 new)
- `lib/core/roster.test.ts` (15): GH_RE gate on the admin-only GitHub edit,
  patch validation/normalization, CSV parse (flexible headers, quoted cells,
  skip reasons), import upsert plan (update-by-email, add, absent-flagging
  scoped to ONE section, re-run convergence, cross-section pull-in), toCsv.
- `lib/class/participation.test.ts` (4) + `lib/quiz/participation.test.ts`
  (3): column math incl. the zero-sessions guard and grouping edge cases.
- `api/admin/roster/participation.test.ts` (4): buildRosterRows — both
  columns, zero-sessions → null, sectionless student, latest-check-in join.
- `api/admin/roster/route.test.ts` (17): 401-first across the WHOLE family
  (list/add/edit/reveal/remint/import/export/enrollment), scope forwarded into
  every lib call + 403 surfacing, GitHub PATCH path, re-mint returns the fresh
  code, import report, export CSV headers/codes + out-of-scope ?section 403,
  enrollment toggle validation.
- `api/admin/overview/route.test.ts` (3): 401-first, every composed read
  scope-filtered (checkin feed included), counts + newest-first feed shape.
- Layer guard green (participation libs are feature-pure; composition sits in
  the route layer).

## Verification
- `cd web && npx vitest run` → 378 passed, 1 skipped (39 files)
- `npx tsc --noEmit` → clean · `npm run build` → ✓ (all new routes registered)
- `scripts`: `uv run pull_responses.py --help` OK · `uv run pytest` 1 passed ·
  one read-only `--participation` run against live (writes gitignored
  `scripts/out/`)

## Notes / deviations
- Added `GET /api/admin/overview` (not in §4's literal route list) — the
  Overview tab needs one scope-filtered composition read; same pattern as the
  dossier route.
- Old quiz `lib/admin.ts` roster/progress/codes helpers are now fully ported
  or superseded; `practice_quiz_demo/` itself is NOT deleted here (phase 7c).
- Admin email edits use a loose email check (old adminRoster behavior — the
  roster CSV is authoritative); student SIGNUP stays USC-strict.
