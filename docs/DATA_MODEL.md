# Data model

One Supabase Postgres project. `db/schema.sql` is the canonical record of the
**16 live tables + the `export_responses` view**, introspected from prod
2026-07-06. **Four more tables plus an `icw_submissions` rebuild are pending**
in `db/migrations/202610_consolidation.sql` (written, reviewed, NOT yet
applied to live — permission-gated; it must be applied before the consolidated
app deploys; down-migration: `202610_consolidation_down.sql`). Schema changes
go through `db/migrations/` — never by editing and re-running `schema.sql`.

## Security posture (RLS)

- RLS is **ENABLED on every table with NO policies** → deny-all for the
  anon/authenticated keys. The anon key is never used and never shipped.
- The app reaches data only via the **service-role key** (server-side,
  bypasses RLS). Offline scripts connect directly via `DATABASE_URL`
  (postgres owner, also bypasses RLS).
- `scripts/check_rls.py` asserts every base table in `public` has RLS enabled
  (it auto-covers new tables — run it after every migration). The
  `export_responses` view is `security_invoker = on`, so it cannot widen
  base-table access.
- Every table added in `202610_consolidation.sql` enables RLS **in the same
  transaction** that creates it.

## Who writes what

Three ownership classes:

1. **`data/`-owned config** — `instructors`, `sections` (attributes),
   `quiz_schedule`, `calendar_sessions`, `modules` + `questions`. Source of
   truth is the checked-in files in `data/`; sync with `scripts/seed_core.py`
   / `scripts/import_core.py` / `scripts/seed_questions.py`. Don't hand-edit
   these tables.
2. **UI-owned** — `hw_weeks` is the deliberate exception: rows are
   auto-created with defaults by `ensureDefaultWeeks`
   (`web/src/lib/hw/homework.ts`) and edited only in the admin Homework tab.
   There is NO CSV seed for it, on purpose. Also UI-owned: `icw_questions`
   (Questions tab), roster edits, and `sections.enrollment_open` +
   `sections.current_module_id` (runtime state — `seed_core.py` never
   overwrites them; `import_core.py --prune`/full import does write
   `enrollment_open`, so prefer `seed_core.py` for routine syncs).
3. **App-written runtime data** — everything students and sessions produce.

## The 16 live tables

### Core (roster & identity)

| Table | Purpose | Key columns | Written by |
|---|---|---|---|
| `instructors` | `ps` / `ya` + their GitHub org | `id` (text PK), `github_org`, `sort_order` | `seed_core.py` |
| `sections` | THE control unit — holds the current quiz for its students | `id` (text PK, e.g. `mon_wed`, `ya_a`, `debug`), `instructor_id` FK (NULL = shared/debug), `current_module_id` FK→modules, `enrollment_open` (the roster lock), `meeting_days`/`meeting_time` (key the schedule; display strings are rendered, never baked into `label`), `is_real` (false = debug, hidden from roster/grades, never auto-advanced) | `seed_core.py` (attributes); cron + Quizzes tab (`current_module_id`); Roster tab (`enrollment_open`) |
| `students` | The one shared roster | `id` uuid PK, `email` unique nullable (debug students have none), `section_id` FK, `github_username` (unique case-insensitive), `pinned_module_id` (debug pin, wins over section quiz), `on_roster` (false = flagged absent, never deleted) | signup, Roster tab, `import_roster.py` |
| `access_codes` | ONE per student — the only student credential | `student_id` unique FK cascade, `code` unique (8 chars, 30-symbol alphabet) | signup / roster add / re-mint / `import_roster.py` |

### Quiz

| Table | Purpose | Key columns | Written by |
|---|---|---|---|
| `modules` | One quiz (1..13) | `slug` unique (`quiz-NN` = data file prefix), `blueprint` jsonb, `required_count` (the homework target), `quiz_number` unique | `seed_questions.py` |
| `questions` | Question bank | FK `module_id` cascade; `source` (**upsert key is `(module_id, source)`** — see the revision rule below); instructor-only tiers: `rubric` (never client), `correct_choice`/`explanation`/`ideal_answer`/`choice_explanations` (reveal-only) | `seed_questions.py`, `enrich_mcq_explanations.py` |
| `attempts` | Exactly one per (student, module) — `unique(student_id, module_id)`, never deleted, so /me history survives quiz advances | FKs cascade | app (`ensureAttempt`) |
| `attempt_items` | Persisted question set + drafts + reveal/AI state | FK `attempt_id`/`question_id` cascade (**a deleted question cascades here — hence: never prune questions**), `is_committed`, `verdict`, `ai_evaluation`, `ai_model` | app (autosave/commit/evaluate) |
| `eval_cache` | Cross-student short-answer grade dedup | `unique(question_id, answer_hash)` | app (evaluate) |
| `quiz_schedule` | Advance schedule, keyed `(instructor_id, meeting_days, quiz_number)`, DATE-only — switch time is computed at read time as `quiz_date @ section.meeting_time` (Pacific wall-clock; `advance_at` is derived, never stored) | 3 tracks × 13 rows = 39 | `seed_core.py` from `data/quiz_schedule.csv` |
| `cron_health` | Heartbeat, one row per cron name | `last_success_at`, `last_status`, `detail` | cron route |
| `quiz_change_log` | Durable paper trail: one row per real quiz advance (cron + manual + sync) written at the single `setSectionQuiz` choke point | `"trigger"` ('cron'\|'manual'\|'sync'), `actor` | app |

### In-class (`icw_` prefix)

| Table | Purpose | Key columns | Written by |
|---|---|---|---|
| `icw_questions` | Editable question bank | `slug` unique, `fields` jsonb (unified field model; MCQ fields carry instructor-only `correct_choice`), `archived` | Questions tab |
| `icw_sessions` | One row per "open" event; question content is **snapshot** at open time (no FK to icw_questions, so later edits don't disturb grading) | `section_id` (one live question PER SECTION via partial-unique index; gains its FK→sections in the pending migration), `closes_at`, `closed_at` — live iff `closed_at IS NULL AND now < closes_at` (server-authoritative, no cron) | Live Class tab |
| `icw_submissions` | One row per student per session, revisable while live | **Live (legacy) shape**: keyed `unique(session_id, identity_key)` with text identity columns. **Pending migration REBUILDS it** (drop+recreate; 2 test rows accepted loss): `(id, session_id FK, student_id uuid FK→students, responses jsonb, submitted_at, updated_at, created_at, unique(session_id, student_id))`. The app code targets the NEW shape — `/class` submits will fail until the migration is applied | `/class` submit |

### Provisioning

| Table | Purpose | Key columns | Written by |
|---|---|---|---|
| `cw_repos` | Per-student GitHub repos | `kind` **is the repo-name prefix** (`01-onboarding`, `02`, …), `unique(student_id, kind)` → idempotent provisioning; `status` pending\|invited\|error, `org` (audit: which instructor org) | `/api/setup/provision` (week 1), Homework tab provision button, `scripts/provision_week.py` — all three write the SAME rows via the same semantics |

### View

`export_responses` — one indexed read joining attempt_items × attempts ×
questions × modules × students, **including instructor-only columns**;
consumed only by the offline scripts (`pull_responses.py`, `export_grades.py`),
never by student routes.

## The 4 pending tables (in `db/migrations/202610_consolidation.sql`)

| Table | Key | Purpose / notes |
|---|---|---|
| `hw_weeks` | `(section_id, quiz_number)` PK | Per-section homework config: `repo_prefix`, `template_repo` (NULL = manual/CLI week), `instructions_md`, `due_items` jsonb. **UI-owned** (see above); rows exist even for manual weeks so `/hw` can name the repo. Homework week = quiz number; the ACTIVE week is the section's current quiz |
| `calendar_sessions` | `(section_id, sort_order)` PK | Keyed on sort_order, NOT session number (the syllabus has "—" and "Final" rows). `session_label`, `date_text` (year-less display string), `unit`, `note`. Seeded/edited via `data/calendar.csv` → `import_core.py` (per-section replace). Per-section forever — sections may diverge |
| `student_profiles` | `student_id` PK (1:1) | `/me` + dossier: `preferred_name`, `background`, `interests`, `goals`, `anything_else`. No questions field (students email instead), no photos |
| `student_checkins` | `id` PK, indexed `(student_id, created_at desc)` | Append-only history: `status` ∈ going_well \| getting_by \| struggling + optional `message`. Nudged when the homework set completes and on `/hw` when the last check-in is >7 days old |

Until the migration is applied, `/hw`, `/calendar`, `/me` saves, `/class`
submits, and the admin Homework tab will fail against live — apply it (then
run `check_rls.py`) before deploying.

## Two-phase login rules

Phase is per-section: `sections.enrollment_open`.

- **Phase 1 (open)**: self-signup allowed (`signupStudent`; USC email +
  required GitHub username; **existing email REJECTED** — no relink, that hole
  enabled account takeover). Lost code → sign in with USC email + GitHub
  username (normalized exact match).
- **Phase 2 (locked — Roster tab toggle / `POST /api/admin/enrollment`)**: no
  self-signup (`enrollment_closed`); email+GitHub sign-in answers
  `roster_locked` *before* evaluating the GitHub half (no pair-probing).
  Code-only from then on; you email codes (`scripts/export_students.py`).
  Admin can always reveal/re-mint. GitHub-username changes are admin-only in
  both phases.

## The question-revision rule

Revise a question **in place under the same `source` id** in
`data/quiz-NN.json` / `data/mcqs-quiz-NN.json` — the upsert key is
`(module_id, source)`. A renamed source is a NEW question; the old row stays
in the pool (that's fine). **Never add a prune step**: `attempt_items`
cascade-delete from `questions`, so deleting a question destroys student
history. After revising MCQs, re-run `scripts/enrich_mcq_explanations.py` —
**with one caveat**: the seeder's upsert does NOT touch `choice_explanations`,
and enrich only fills rows where it `IS NULL`. So a *revised* MCQ keeps its
stale per-choice rationales until you null that column for the changed rows
first (a one-line `update questions set choice_explanations = null where …`
via `DATABASE_URL`). A *new* MCQ (new source id) is picked up automatically.
Full walkthrough: [EXTENDING.md](EXTENDING.md) §1.
