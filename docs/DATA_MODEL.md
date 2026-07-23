# Data model

One Supabase Postgres project. `db/schema.sql` is the canonical record of the
**21 tables + the `export_responses` view** (16 introspected from prod
2026-07-06 + the 4 added by `db/migrations/202610_consolidation.sql`, applied
to live at the 2026-07-06 cutover; down-migration:
`202610_consolidation_down.sql`; + the transitional
`legacy_choice_explanations_snapshot` added by the quiz **parts-model
cutover**, `db/migrations/202613_parts_model.sql`, which reshaped
`questions`/`attempt_items`/`modules` around jsonb parts — check that
migration's `applied:` marker). The consolidation migration's **PREVIEW MODE
piece** — `students.preview_owner`, the two per-instructor preview students,
and the deletion of the retired `debug` section + its 13 students — was
applied to live 2026-07-07; the whole consolidation file is live (each piece
carries an `APPLIED to live` marker). Schema changes go through
`db/migrations/` — never by editing and re-running `schema.sql`.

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

## The 21 live tables

### Core (roster & identity)

| Table | Purpose | Key columns | Written by |
|---|---|---|---|
| `instructors` | `ps` / `ya` + their GitHub org | `id` (text PK), `github_org`, `sort_order` | `seed_core.py` |
| `sections` | THE control unit — holds the current quiz for its students | `id` (text PK, e.g. `mon_wed`, `ya_a`), `instructor_id` FK (NULL = shared; no such row live since the `debug` section was deleted by the preview piece), `current_module_id` FK→modules, `enrollment_open` (the roster lock), `meeting_days`/`meeting_time` (key the schedule; display strings are rendered, never baked into `label`), `is_real` (false = hidden from roster/grades, never auto-advanced) | `seed_core.py` (attributes); cron + Quizzes tab (`current_module_id`); Roster tab (`enrollment_open`) |
| `students` | The one shared roster | `id` uuid PK, `email` unique nullable (preview students have none), `section_id` FK, `github_username` (unique case-insensitive), `pinned_module_id` (quiz pin, wins over section quiz — set by the admin Preview control), `on_roster` (false = flagged absent, never deleted), `preview_owner` (unique FK→instructors; NULL for everyone, `ps`/`ya` on the two **preview students** — see the preview rule below) | signup, Roster tab, `import_roster.py`, Preview control (`section_id`/`pinned_module_id` of preview rows) |
| `access_codes` | ONE per student — the only student credential | `student_id` unique FK cascade, `code` unique (8 chars, 30-symbol alphabet) | signup / roster add / re-mint / `import_roster.py` |

### Quiz

| Table | Purpose | Key columns | Written by |
|---|---|---|---|
| `modules` | One quiz (1..13) | `slug` unique (`quiz-NN` = data file prefix), `draws` jsonb (`[{route, count}]` — the homework set, drawn per route), `route_labels` jsonb (`{route: human label}`), `required_count` (seeder-computed = Σ draws count; the homework target — kept as a real column, five consumers incl. SQL views read it), `quiz_number` unique | `seed_questions.py` |
| `questions` | Question bank — **parts model**: markdown `prompt` + ordered jsonb `parts` (`PartConfig[]`; kinds `choice`/`multi_select`/`table`/`blanks`/`text`/`code`), `route` (bank Route/Group letter, the selection stratum), spoiler-free `title`. No stored `type` — question facets (auto-only / has-async-eval / coding) are derived from parts | FK `module_id` cascade; `source` = bank id `NN-QNN` (**upsert key is `(module_id, source)`** — see the revision rule below); key-material tiers: `answer_key` jsonb (**REVEAL_ONLY** — all correct answers/accepts/model answers/explanations; never sent before commit), `rubric` (**NEVER_CLIENT** — its own column precisely so the reveal path cannot select it; null unless open parts) | `seed_questions.py` |
| `attempts` | Exactly one per (student, module) — `unique(student_id, module_id)`, never deleted, so /me history survives quiz advances | FKs cascade | app (`ensureAttempt`) |
| `attempt_items` | Persisted question set + drafts + reveal/AI state | FK `attempt_id`/`question_id` cascade (**a deleted question cascades here — hence: never prune questions**), `answers` jsonb (`{partId: PartAnswer}` — draft autosave merges partial per-part maps; empty entries omitted = unanswered), `is_committed`, `part_correct` jsonb (`{partId: {correct, cells?}}` — auto parts graded server-side at commit; the reveal renders from these STORED grades), `is_correct` = AND over auto parts (null if none — instructor surfaces present `auto_parts_correct/auto_parts_total`, never a bare "Correct" for hybrid items), `ai_evaluation` jsonb — success `{feedback_markdown, prompt_version}`, failure `{error:true, message, at, attempts, prompt_version}` (`prompt_version` = 12-hex sha256 of system prompt + question prompt + every part sub-prompt + every model answer + rubric at grade time, for provenance across revisions; diagnostics and `prompt_version` are server-only — students only ever see `feedback_markdown` / status "failed"; older rows are a bare `{error:true}` or lack `prompt_version`), `ai_model` | app (autosave/commit/evaluate); seeder (auto-part re-grade on `answer_key` revision) |
| `eval_cache` | Cross-student open-part grade dedup — **successes only, failures are never cached**; auto-only questions never have rows | `unique(question_id, answer_hash)`; `answer_hash` = `openAnswersHash` (sha256 of canonical sorted per-part open answers JSON) | app (evaluate); admin force re-eval deletes the row so the re-run hits the model |
| `quiz_schedule` | Advance schedule, keyed `(instructor_id, meeting_days, quiz_number)`, DATE-only — switch time is computed at read time as `quiz_date @ section.meeting_time` (Pacific wall-clock; `advance_at` is derived, never stored) | 3 tracks × 13 rows = 39 | `seed_core.py` from `data/quiz_schedule.csv` |
| `cron_health` | Heartbeat, one row per cron name | `last_success_at`, `last_status`, `detail` | cron route |
| `quiz_change_log` | Durable paper trail: one row per real quiz advance (cron + manual + sync + lazy self-heal on quiz load) written at the single `setSectionQuiz` choke point | `"trigger"` ('cron'\|'manual'\|'sync'\|'heal'), `actor` | app |
| `legacy_choice_explanations_snapshot` | **Transitional** (parts-model cutover): pre-truncate snapshot of the legacy MCQ `choice_explanations` (+ `explanation`, the converter's fill-rule input) — they existed only in the DB. Read by the one-off `convert_legacy_bank.py`; dropped at cutover with it | `(module_slug, source)`, `choice_explanations` jsonb (partial coverage), `explanation` | `202613_parts_model.sql` (once) |

### In-class (`icw_` prefix)

| Table | Purpose | Key columns | Written by |
|---|---|---|---|
| `icw_questions` | Editable question bank | `slug` unique, `fields` jsonb (unified field model; MCQ fields carry instructor-only `correct_choice`), `archived` | Questions tab |
| `icw_sessions` | One row per "open" event; question content is **snapshot** at open time (no FK to icw_questions, so later edits don't disturb grading) | `section_id` FK→sections (one live question PER SECTION via partial-unique index; the FK was added by the consolidation migration), `closes_at`, `closed_at` — live iff `closed_at IS NULL AND now < closes_at` (server-authoritative, no cron) | Live Class tab |
| `icw_submissions` | One row per student per session, revisable while live | Rebuilt by the consolidation migration (drop+recreate; 2 test rows accepted loss): `session_id` uuid FK cascade, `student_id` uuid FK→students cascade, `responses` jsonb, `submitted_at`, **upsert key `unique(session_id, student_id)`** — the legacy text identity columns (`identity_key` etc.) are gone | `/class` submit |

### Provisioning

| Table | Purpose | Key columns | Written by |
|---|---|---|---|
| `cw_repos` | Per-student GitHub repos | `kind` **is the repo-name prefix** = the module slug (`01-onboard`, `02-trace`, …; see `MODULE_SLUGS` in `core/github.ts`), `unique(student_id, kind)` → idempotent provisioning; `status` pending\|invited\|error, `org` (audit: which instructor org) | `/api/setup/provision` (week 1), Homework tab provision button, `scripts/provision_week.py` — all three write the SAME rows via the same semantics |

### View

`export_responses` — one indexed read joining attempt_items × attempts ×
questions × modules × students, **including instructor-only columns**
(`answer_key`, `rubric`); consumed only by the offline scripts
(`pull_responses.py`, `export_grades.py`), never by student routes. Carries
the parts-era columns (`route`, `title`, `parts`, `answers`, `part_correct`;
`is_homework` = `order_index < required_count` as before — rebuilt by
`202613_parts_model.sql`). Excludes preview students at the source
(`where st.preview_owner is null`, 202611) — the scripts keep their own
filter as belt-and-suspenders.

## The 4 consolidation tables (added by `db/migrations/202610_consolidation.sql`)

| Table | Key | Purpose / notes |
|---|---|---|
| `hw_weeks` | `(section_id, quiz_number)` PK | Per-section homework config: `repo_prefix`, `template_repo` (NULL = manual/CLI week), `instructions_md`, `due_items` jsonb. **UI-owned** (see above); rows exist even for manual weeks so `/hw` can name the repo. Homework week = quiz number; the ACTIVE week is the section's current quiz |
| `calendar_sessions` | `(section_id, sort_order)` PK | Keyed on sort_order, NOT session number (the syllabus has "—" and "Final" rows). `session_label`, `date_text` (year-less display string), `unit`, `note`. Seeded/edited via `data/calendar.csv` → `import_core.py` (per-section replace). Per-section forever — sections may diverge |
| `student_profiles` | `student_id` PK (1:1) | `/me` + dossier: `preferred_name`, `background`, `interests`, `goals`, `anything_else`. No questions field (students email instead), no photos |
| `student_checkins` | `id` PK, indexed `(student_id, created_at desc)` | Append-only history: `status` ∈ going_well \| getting_by \| struggling + optional `message`. Nudged when the homework set completes and on `/hw` when the last check-in is >7 days old |

The whole consolidation migration — through the 2026-07-07 preview piece — is
applied to live; `/hw`, `/calendar`, `/me`, `/class`, and the admin Homework
tab all run against these tables today. Any FUTURE piece appended to the file
must be applied (then `check_rls.py` run) before deploying code that needs it.

## Preview students (the exclusion rule)

Two persistent `students` rows — "Peng (preview)" / "Yeganeh (preview)",
flagged `preview_owner = 'ps' / 'ya'` (unique FK → instructors) — replace the
retired `debug` section and its 13 `DEBUG-NN` students (deleted by the
preview migration piece; `seed_debug_codes.py` retired with them). Code
derives `is_preview = preview_owner IS NOT NULL`; the deliberate deviation
from the plan doc's `is_preview boolean` makes the scope→row lookup
unambiguous (the owner IS the key).

- Driven from the admin console's **Preview as student** bar
  (`POST /api/admin/preview` sets `section_id` + `pinned_module_id` and signs
  the browser in as the preview student). Either instructor may point their
  preview student at ANY section — deliberately no scope restriction.
- Preview students can do everything real students can (drafts, commits, real
  LLM eval, live-class submissions, check-ins) so every flow is debuggable
  end-to-end.
- **Counted NOWHERE**: excluded from the roster list + CSV export, both
  participation columns, live-class tally / non-submitters / roster counts /
  session CSV, the check-ins feed, overview counts, provisioning batches, and
  every offline export (`export_students.py`, `export_grades.py`,
  `pull_responses.py`). Where a monitor deliberately shows them (the live
  monitor submissions list), they carry a "(preview)" mark.
- NULL email → non-provisionable and unreachable by email+GitHub sign-in /
  signup (asserted in `core/identity`, not just incidental).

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
`data/quiz-NN.json` — the upsert key is `(module_id, source)`. A renamed
source is a NEW question; the old row stays in the pool (that's fine).
**Never add a prune step**: `attempt_items` cascade-delete from `questions`,
so deleting a question destroys student history. (The one sanctioned
exception: the cutover purge of the converter's synthetic routes
`MCQ`/`R1`/`R2` before the first real seed, while no real attempts exist.)
Stale-content invalidation is **automatic** in the seeder's upsert
transaction: a question where any of **`(prompt, parts, answer_key, rubric)`**
changed has its `eval_cache` rows deleted so no stale LLM grade is served
(over-invalidation is cheap; auto-only questions have no cache rows;
code-part `starter`/`inputs` live inside `parts`, so the whole-jsonb compare
covers them). An **`answer_key` change additionally re-grades committed
items' auto parts** in the same transaction — the reveal renders from stored
`part_correct`, so stored grades and displayed marks can never disagree.
Full walkthrough: [EXTENDING.md](EXTENDING.md) §1.

## Key-material strip tiers (quiz)

- `NEVER_CLIENT = ["rubric"]` — never appears in any client payload, any
  phase. Student routes' select lists simply never name it.
- `REVEAL_ONLY = ["answer_key"]` — selected only on the post-commit reveal
  path; `assertNoAnswerKeyPreCommit` walks every pre-commit payload for
  banned keys, and `assertStudentSafeParts` allowlist-walks the `parts`
  column on every read (defense against seeder residue: the authoring format
  nests keys inside parts and the seeder splits them out).
