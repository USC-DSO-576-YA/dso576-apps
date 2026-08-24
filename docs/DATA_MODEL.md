# Data model

One Supabase Postgres project. `db/schema.sql` is the canonical record of the
**20 tables + the `export_responses` view** after the FERPA de-identification
cutover (`db/migrations/202614_deidentify.sql`) plus the tiny `app_settings`
store (`db/migrations/202615_app_settings.sql`), the per-quiz sample-quiz
settings (`db/migrations/202616_sample_settings.sql`) and question retirement
(`db/migrations/202617_question_retirement.sql`, `questions.retired_on`). That
first migration made the app
**fully pseudonymous**: `students` → `accounts` (identity columns dropped, a
public `handle` added), `student_checkins` → `account_checkins`,
`student_profiles` + `cw_repos` DROPPED (the whole per-student GitHub
provisioning family is gone), and the "no time-of-day on account-linked rows"
timestamp policy applied.

> **All migrations through `202617` are APPLIED to live prod** — 202614 and
> 202615 on 2026-07-27, 202616 and 202617 on 2026-07-29 (each file's
> `-- applied:` marker is the record; `check_rls.py` + `check_deident.py`
> passed after each). `db/schema.sql` is live truth. Schema changes go through
> `db/migrations/` — never by editing and re-running `schema.sql`.

The pseudonymity + timestamp policy is enforced structurally by
`scripts/check_deident.py` (alongside `scripts/check_rls.py`) — run both after
every migration. The decision record is
`development/shared/FERPA_DEIDENT_PLAN.md`.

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
- Every table added by a migration enables RLS **in the same transaction**
  that creates it.

## De-identification posture

- **No identity columns** on any base table (`name%`/`email%`/`github%`/`usc%`;
  allowlist `instructors.*`, `cron_health.name`).
- **No time-of-day** on the enforced set — the inbound-FK closure of `accounts`
  ∪ `{eval_cache}` (`scripts/deident_tables.py`); those rows store at most a
  Pacific DATE. See the [timestamp policy](#timestamp-policy) table.
- The `export_responses` view's column list equals an explicit allowlist.

All three are asserted by `scripts/check_deident.py` (self-tested in
`test_check_deident.py`).

## Who writes what

Three ownership classes:

1. **`data/`-owned config** — `instructors`, `sections` (attributes),
   `quiz_schedule`, `calendar_sessions`, `modules` + `questions`. Source of
   truth is the checked-in files in `data/`; sync with `scripts/seed_core.py`
   / `scripts/import_core.py` / `scripts/seed_questions.py`. Don't hand-edit
   these tables.
2. **UI-owned** — `hw_weeks` is the deliberate exception: rows are
   auto-created with defaults by `ensureDefaultWeeks`
   (`web/src/lib/hw/homework.ts`) and edited only in the admin Homework tab
   (its `clone_repo` is the per-week shared repo students clone). There is NO
   CSV seed for it, on purpose. Also UI-owned: `icw_questions` (Questions tab)
   and `sections.current_module_id` (runtime state — `seed_core.py` never
   overwrites it).
3. **App-written runtime data** — everything accounts and sessions produce.

**Accounts have exactly two creators**: `scripts/provision_codes.py` (offline,
pre-term, as anonymous handle+code pairs) and the **emergency admin Add** (Accounts tab, an
in-person hand-mint). **There is no self-signup.** Both mint via the shared
handle/code fixture rules. Section moves and drops go through
a top-up run or the admin UI (mirroring official enrollment);
end-of-term wipe is `scripts/purge_term.py`.

## The 20 live tables

### Core (accounts & sections)

| Table | Purpose | Key columns | Written by |
|---|---|---|---|
| `instructors` | `ps` / `ya` + their GitHub org | `id` (text PK), `github_org`, `sort_order`. The ONE table exempt from de-identification (real name/email allowed; allowlisted in `check_deident.py`) | `seed_core.py` |
| `sections` | THE control unit — holds the current quiz for its students | `id` (text PK, e.g. `mon_wed`, `ya_a`), `instructor_id` FK, `current_module_id` FK→modules, `meeting_days`/`meeting_time` (key the schedule; display strings are rendered, never baked into `label`), `is_real` (false = hidden from grades, never auto-advanced). **`enrollment_open` was DROPPED by 202614** (no self-signup to gate) | `seed_core.py` (attributes); cron + Quizzes tab (`current_module_id`) |
| `accounts` (née `students`) | The one shared account table — the pseudonymous account | `id` uuid PK, `section_id` FK, `handle` (unique, **PUBLIC pseudonym** `S-` + 6 alphabet chars), `pinned_module_id` (quiz pin, wins over section quiz — set by the admin Preview control), `preview_owner` (unique FK→instructors; NULL for everyone, `ps`/`ya` on the two preview accounts), `instructor_note` (dossier-editable, shown on `/me`; handles-only, NULLed at purge), `created_on date` (Pacific; feeds late-enrollee fairness), `first_login_on date` (set once on first login; NULL = "Never signed in"). **No `name`/`email`/`github_username`/`on_roster`/`created_at`** — dropped by 202614 | `provision_codes.py`, emergency admin Add, Preview control (`section_id`/`pinned_module_id` of preview rows); the app sets `first_login_on` |
| `access_codes` | ONE per account — the only credential | `account_id` unique FK cascade, `code` unique (**secret 12-char** login code, 30-symbol alphabet, displayed `XXXX-XXXX-XXXX`). Login only; never in list payloads; Reveal is a guarded per-account POST | `provision_codes.py` mint, admin Re-mint, `purge_term.py` (preview re-mint) |
| `app_settings` | Tiny GLOBAL runtime-knob store (added by `202615_app_settings.sql`) — the identity-free successor to the dropped `enrollment_open` flag | `key` text PK, `value` jsonb, `updated_at` timestamptz. Known key: `landing_mode` (`"auto"`\|`"setup"`\|`"hw"`; missing row = `"auto"`) drives the signed-out `/` landing. **No FK to accounts, no identity** — an instructor/system config row, so clock time on `updated_at` is allowed (plan §2.5) | admin Overview tab → `POST /api/admin/settings/landing` (`web/src/lib/core/settings.ts`) |

### Quiz

| Table | Purpose | Key columns | Written by |
|---|---|---|---|
| `modules` | One quiz (1..13) **per instructor** | `instructor_id` NOT NULL FK → `instructors` (202618 + 202620 — every module is OWNED; there is no shared tier). `slug` unique and always owner-prefixed (`ps-quiz-NN` / `ya-quiz-NN` = data file prefix), `draws` jsonb (`[{route, count}]` — sizes ONE sample), `route_labels` jsonb, `required_count` (seeder-computed = Σ draws count = the **per-sample size** since the sample-quiz cutover), `quiz_number` unique **per owner** (`modules_owner_quiz_uniq (instructor_id, quiz_number)` NULLS NOT DISTINCT — it replaced the global `modules_quiz_number_uniq`). Resolution: a section prefers its own instructor's variant and falls back to `DEFAULT_CONTENT_OWNER` ('ps') — `web/src/lib/quiz/ownership.ts` is the one place that rule lives. **Sample-quiz settings** (`202616_sample_settings.sql`, app-owned — set from the admin Quizzes tab, NOT in the seeder's upsert column list, so they **survive re-seeds** (the upsert lists only its six columns; nothing else rewrites `modules`)): `expected_samples int not null check (> 0)` — added with default **1** (grandfathering all existing rows at R = required_count × 1 = their old targets), then default flipped to **6** for future rows; `sample_size_override int check (> 0)` — null = use the seed's `required_count`. Derived sizing everywhere: **S = sample_size_override ?? required_count**, homework/participation target **R = min(S × expected_samples, pool)** | `seed_questions.py` (seeder columns); admin sample-settings card (the two app-owned columns) |
| `questions` | Question bank — **parts model**: markdown `prompt` + ordered jsonb `parts` (`PartConfig[]`; kinds `choice`/`multi_select`/`table`/`blanks`/`text`/`code`), `route`, spoiler-free `title`. No stored `type`. Upsert key `(module_id, source)`; key-material tiers: `answer_key` jsonb (**REVEAL_ONLY**), `rubric` (**NEVER_CLIENT** — its own column so the reveal path cannot select it). **`retired_on date`** (`202617_question_retirement.sql`; null = active): a retired row keeps its uuid — `attempt_items` FKs stay valid and old attempts/exports still render its content (id-joins never filter) — but every **pool** read (new-attempt assembly, pool counts, participation R, offline effective-R) filters `retired_on is null`. Stamped only by `seed_questions.py --replace-bank`, which also archives `source` under `zz-retired-<YYYYMMDD>-<id8>/` to free the id namespace | `seed_questions.py` |
| `attempts` | Exactly one per (account, module) — `unique(account_id, module_id)`, never deleted, so /me history survives quiz advances (`account_id`, née `student_id`; `started_at` dropped) | app (`ensureAttempt`) |
| `attempt_items` | Persisted question set + drafts + reveal/AI state | FK `attempt_id`/`question_id` cascade (**never prune questions**), `answers` jsonb, `is_committed`, `part_correct` jsonb (auto parts graded at commit; the reveal renders from these STORED grades), `is_correct` = AND over auto parts, `ai_evaluation` jsonb — success `{feedback_markdown, prompt_version}`, failure `{error:true, message, attempts, prompt_version}` (**no `at` field** — timestamp policy), `ai_model`, `committed_on date` (née `committed_at`; 202614 dropped `updated_at`/`ai_evaluated_at`) | app (autosave/commit/evaluate); seeder (auto-part re-grade on `answer_key` revision) |
| `eval_cache` | Cross-account open-part grade dedup — successes only | `unique(question_id, answer_hash)`; `answer_hash` = `openAnswersHash`. Held in the de-identification enforced set anyway (`EXTRA_TABLES`; no FK path): a redacted answer's row is deleted by hash, and the term purge truncates it. `created_at` dropped | app (evaluate); admin force re-eval / clear-answer redaction deletes the row |
| `quiz_schedule` | Advance schedule, keyed `(instructor_id, meeting_days, quiz_number)`, DATE-only — switch time computed at read as `quiz_date @ section.meeting_time` (Pacific) | `seed_core.py` (3 tracks × 13 = 39) |
| `cron_health` | Heartbeat, one row per cron name — a **system row**, keeps clock time | `last_success_at`, `last_status`, `detail` | cron route |
| `quiz_change_log` | Durable paper trail: one row per real quiz advance (cron + manual + sync + heal) at the single `setSectionQuiz` choke point — a **system-action row**, keeps clock time | `"trigger"` (`'cron'`\|`'manual'`\|`'sync'`\|`'heal'`), `actor` | app |
| `legacy_choice_explanations_snapshot` | **Transitional** (parts-model cutover): pre-truncate snapshot of legacy MCQ `choice_explanations` (+ `explanation`). Fed the one-off converter `convert_legacy_bank.py` (deleted 2026-07-30 with its inputs); the table has no remaining reader — drop it at the content cutover ([OPERATIONS.md](OPERATIONS.md) §20) | `202613_parts_model.sql` (once) |

### In-class (`icw_` prefix)

| Table | Purpose | Key columns | Written by |
|---|---|---|---|
| `icw_questions` | Editable question bank | `slug` unique, `fields` jsonb (MCQ fields carry instructor-only `correct_choice`), `archived` | Questions tab |
| `icw_sessions` | One row per "open" event; question content is **snapshot** at open time (no FK to icw_questions). An **instructor-action row** — its `opened_at`/`closes_at`/`closed_at` clock timestamps are kept by design (they anchor the draft-vs-submitted rule) | `section_id` FK→sections (one live question PER SECTION via partial-unique index), `is_warmup boolean` (the "warm-up (doesn't count)" toggle — **excluded from BOTH sides of participation**; session 1 runs as a warm-up); live iff `closed_at IS NULL AND now < closes_at` | Live Class tab |
| `icw_submissions` | One row per account per session, revisable while live. **Rebuilt by 202614**: `id bigserial` PK (draft ordering by id), `account_id` uuid FK→accounts cascade, `responses` jsonb, **`submitted boolean`** (replaces `submitted_at`/`updated_at`/`created_at` — this account-linked table carries NO clock time). Draft-vs-submitted derives from `submitted` OR the session having closed (close times live on `icw_sessions`). Upsert key `unique(session_id, account_id)` | `/class` submit |

### Consolidation additions

| Table | Purpose | Key columns | Written by |
|---|---|---|---|
| `hw_weeks` | Per-section homework config; homework week = quiz number. **UI-owned** (auto-created by `ensureDefaultWeeks`, edited in the admin Homework tab; NOT CSV-seeded). 202614: `template_repo` → **`clone_repo`** (the shared per-week course repo students clone; NULL = manual/CLI week) and `repo_prefix` dropped. 202621: optional **`gradescope_url`**, constrained to the canonical student assignment page; NULL hides the submission action | `(section_id, quiz_number)` PK, `clone_repo`, `gradescope_url`, `instructions_md`, `due_items` jsonb | Homework tab / `seed_homework.py` |
| `calendar_sessions` | Per-section course calendar, keyed on `sort_order` (the syllabus has "—" and "Final" rows). Per-section forever (sections may diverge) | `(section_id, sort_order)` PK, `session_label`, `date_text` (year-less), `unit`, `note` | `data/calendar.csv` → `import_core.py` (per-section replace) |
| `account_checkins` (née `student_checkins`) | Append-only check-in history. **Rebuilt by 202614**: `id bigserial` PK (the feed orders by `id desc` — the PK index serves it), `created_at` → **`created_on date`** (Pacific). Per-row redact = content-clear (blank `message`), **never row-delete**, so redaction never costs participation credit | `id` PK indexed `(account_id, id desc)`, `status` ∈ going_well \| getting_by \| struggling, optional `message`, `created_on` | `/me` / `/hw` check-in; dossier redact |

### View

`export_responses` — one indexed read joining attempt_items × attempts ×
questions × modules × accounts, **including instructor-only columns**
(`answer_key`, `rubric`); consumed only by the offline scripts
(`pull_responses.py`, `export_grades.py`), never by student routes. **Rebuilt by
202614**: `handle` instead of name/email, `committed_on` instead of
`committed_at`; preview accounts excluded at the source
(`where acc.preview_owner is null`). Its exact column list is asserted by
`check_deident.py` (a leaked name/email/`committed_at` would fail the check).
**`is_homework` rebuilt by `202616_sample_settings.sql`** (same column
list/order, still `security_invoker = on`): `order_index <
coalesce(sample_size_override, required_count) * expected_samples` — i.e. the
first R positions of the persisted pool, R = min(S × expected_samples, pool)
with the pool cap implicit (`order_index` never reaches the pool size). While
every row still has `expected_samples = 1` this reduces to the old
`order_index < required_count`, so the deploy window is behavior-identical.

## Timestamp policy

**Rule (plan §2.5): a row linked — directly or transitively via FKs — to an
account stores at most a Pacific-timezone DATE.** Clock timestamps survive only
on rows describing instructor/system actions. Enforced by `check_deident.py`
over the enforced set (the inbound-FK closure of `accounts` ∪ `{eval_cache}`).

| Table | Time granularity | Why |
|---|---|---|
| `accounts` | `created_on` / `first_login_on` **dates** | account-linked (root of the set) |
| `access_codes`, `attempts` | none (dropped) | account-linked |
| `attempt_items` | `committed_on` **date** | account-linked |
| `account_checkins` | `created_on` **date** | account-linked |
| `icw_submissions` | none — `submitted boolean` | account-linked |
| `eval_cache` | none (dropped) | answer-derived (`EXTRA_TABLES`) |
| `icw_sessions` | `opened_at`/`closes_at`/`closed_at` **timestamps** — KEPT | instructor-action row; anchors the effectiveSubmittedAt draft-vs-submitted rule |
| `sections`, `modules`, `questions`, `icw_questions` | `updated_at`/`created_at` **timestamps** — KEPT | content rows, outbound parents (excluded from the set) |
| `cron_health`, `quiz_change_log` | **timestamps** — KEPT | system/instructor-action rows |

## Preview accounts (the exclusion rule)

Two persistent `accounts` rows — "Peng (preview)" / "Yeganeh (preview)" —
flagged `preview_owner = 'ps' / 'ya'` (unique FK → instructors), carrying the
reserved handles **`S-PREVWP` / `S-PREVWY`** (alphabet-valid). Code derives
`is_preview = preview_owner IS NOT NULL`.

- Driven from the admin console's **Preview as student** bar
  (`POST /api/admin/preview` sets `section_id` + `pinned_module_id` and signs
  the browser in as the preview account). Either instructor may point their
  preview account at ANY section — deliberately no scope restriction.
- Preview accounts can do everything real accounts can (drafts, commits, real
  LLM eval, live-class submissions, check-ins) so every flow is debuggable
  end-to-end.
- **Counted NOWHERE**: excluded from the accounts list + CSV export, both
  participation columns, live-class tally / non-submitters / counts / session
  CSV, the check-ins feed, overview counts, and every offline export
  (`export_accounts.py`, `export_grades.py`, `pull_responses.py`). Where a
  monitor deliberately shows them, they carry a "(preview)" mark.
- **Delete refuses them.** The admin Delete action (drop an account) errors on
  `preview_owner IS NOT NULL` (route-tested). `provision_codes.py` never
  mints/drops them; `purge_term.py` PRESERVES them (fresh codes, NULLed notes)
  while deleting all other accounts.

## Account lifecycle & the term purge

- **Mint** (pre-term): `provision_codes.py` inserts handle + section +
  `created_on` + a fresh code. WHO receives it is recorded outside this repo.
- **Churn**: a top-up run adds accounts to a section; section moves happen in
  the admin Accounts tab; drops are just left alone — **no deletions until
  after the USC add/drop deadline**, then never-signed-in rows are pruned.
  Emergency admin Add is the in-person fallback.
- **Purge** (end of term): `scripts/purge_term.py` (confirm-gated, dry-run by
  default) truncates the enforced set minus `accounts` (`access_codes`,
  `attempts`, `attempt_items`, `icw_submissions`, `account_checkins`,
  `eval_cache`), then deletes all non-preview `accounts` rows (codes cascade),
  keeping the two preview rows with fresh codes + NULLed notes — leaving the DB
  clean for next term's mint. `db/reset_test_data.sql` is the lighter SQL-only
  wipe for dev/rehearsal (no code re-mint, no note-NULLing); prefer
  `purge_term.py` for the real close-out.

## The question-revision rule

Revise a question **in place under the same `source` id** in
`data/ps-quiz-NN.json` — the upsert key is `(module_id, source)`. A renamed
source is a NEW question; the old row stays in the pool (that's fine).
**Never add a prune step**: `attempt_items` cascade-delete from `questions`,
so deleting a question destroys account history. When a module's bank must be
**replaced wholesale** (colliding sources with different content, or a pool
that must shrink), the sanctioned path is **retirement**, not deletion:
`seed_questions.py --replace-bank --module ps-quiz-NN` stamps `retired_on` on
every active row and archives its `source` under `zz-retired-<YYYYMMDD>-<id8>/`
before seeding the incoming bank fresh — pool reads drop the retired rows,
while attempt history keeps rendering them (runbook:
[OPERATIONS.md](OPERATIONS.md) §20). Stale-content invalidation is
**automatic** in the seeder's upsert transaction: a question where any of
**`(prompt, parts, answer_key, rubric)`** changed has its `eval_cache` rows
deleted so no stale LLM grade is served. An **`answer_key` change additionally
re-grades committed items' auto parts** in the same transaction — the reveal
renders from stored `part_correct`, so stored grades and displayed marks can
never disagree. Full walkthrough: [EXTENDING.md](EXTENDING.md) §1.

## Key-material strip tiers (quiz)

- `NEVER_CLIENT = ["rubric"]` — never appears in any client payload, any
  phase. Student routes' select lists simply never name it.
- `REVEAL_ONLY = ["answer_key"]` — selected only on the post-commit reveal
  path; `assertNoPreCommitLeaks` walks every pre-commit payload for banned
  keys, and `assertStudentSafeParts` allowlist-walks the `parts` column on
  every read (defense against seeder residue).
