-- =============================================================================
-- DSO 576 — CANONICAL SCHEMA (one app, one database)
-- =============================================================================
-- Merged 2026-07-06 as part of the app consolidation
-- (development/shared/CONSOLIDATION_PLAN.md). This file supersedes the three
-- per-app schema files (practice_quiz_demo/db, in_class_work_app/db,
-- course_website/db) and reflects the LIVE production database exactly:
-- 20 tables + 1 view, RLS enabled everywhere (16 tables introspected from
-- prod 2026-07-06, plus the 4 tables, 2 FKs, the icw_submissions rebuild and
-- students.preview_owner added by db/migrations/202610_consolidation.sql —
-- fully applied to live 2026-07-06/07 — plus the quiz parts-model cutover of
-- db/migrations/202613_parts_model.sql: questions/attempt_items/modules
-- reshaped around jsonb parts, the transitional
-- legacy_choice_explanations_snapshot table, and the export_responses rebuild.
--
-- >>> This file additionally reflects the FERPA DE-IDENTIFICATION cutover of
-- >>> db/migrations/202614_deidentify.sql: the app becomes fully pseudonymous —
-- >>> students -> accounts (identity columns dropped, HANDLE added),
-- >>> student_checkins -> account_checkins, student_profiles + cw_repos DROPPED
-- >>> (the whole per-student GitHub provisioning family is gone), and the
-- >>> "no time-of-day on account-linked rows" timestamp policy applied.
-- >>> CHECK the "applied:" marker in db/migrations/202614_deidentify.sql (and
-- >>> the same in 202613_parts_model.sql) BEFORE treating this file as live
-- >>> truth — it is only live once that migration is stamped applied.
--
-- >>> This file additionally reflects the SAMPLE-QUIZ SETTINGS of
-- >>> db/migrations/202616_sample_settings.sql (applied 2026-07-29): two
-- >>> app-owned columns on modules (expected_samples, sample_size_override)
-- >>> and the export_responses is_homework rebuild (first R positions,
-- >>> R = S × expected_samples with S = coalesce(sample_size_override,
-- >>> required_count)).
--
-- >>> This file additionally reflects QUESTION RETIREMENT of
-- >>> db/migrations/202617_question_retirement.sql (CHECK its "applied:"
-- >>> marker): questions.retired_on date (null = active). Retired rows keep
-- >>> their uuid — attempt_items FKs stay valid and old attempts still render
-- >>> their original content (reads by question id never filter); only POOL
-- >>> reads (new-attempt assembly, pool counts, participation R, offline
-- >>> effective-R) filter `retired_on is null`. Stamped ONLY by
-- >>> scripts/seed_questions.py --replace-bank, which also archives `source`
-- >>> under zz-retired-<YYYYMMDD>-<id8>/ to free the (module_id, source)
-- >>> namespace for the incoming bank.
--
-- Column order, constraint names, defaults, indexes and FKs below match live
-- prod (migration-added columns therefore appear at the end of their tables).
--
-- >>> Schema CHANGES go through db/migrations/ — do not evolve prod by editing
-- >>> and re-running this file. The cumulative consolidation migration
-- >>> (db/migrations/202610_consolidation.sql) is FULLY APPLIED to live; each
-- >>> of its pieces carries an "APPLIED to live" marker.
--
-- Security model (all tables):
--   * RLS is ENABLED on every table with NO policies => deny-all for the
--     anon/authenticated keys. (ENABLE, not FORCE.)
--   * The apps reach data ONLY via the service-role key (server-side), which
--     bypasses RLS. The anon key is never used and never shipped to a client.
--   * Offline Python scripts connect directly via DATABASE_URL (postgres
--     owner), which also bypasses RLS.
--
-- Pseudonymity model (post-202614 — plan §2.1, §2.5, §2.6):
--   * An account is a random public HANDLE (`S-` + 6 chars) plus a secret
--     12-char login CODE; the DB stores NO name, email, GitHub username, or
--     USC id. The handle<->person mapping lives only on USC OneDrive/laptop.
--   * Accounts are provisioned offline, N anonymous handle+code pairs per
--     section (scripts/provision_codes.py); WHO holds which code is decided
--     outside this repo, so no roster/name/email ever enters it. There is NO
--     self-signup — login is the only unauthenticated write.
--   * Timestamp policy: a row linked (directly or transitively via FKs) to an
--     account stores AT MOST a Pacific-timezone DATE — no time-of-day.
--     Clock timestamps survive only on instructor/system rows (sections,
--     modules, questions, icw_sessions, cron_health, quiz_change_log, …).
--   * Enforced structurally by scripts/check_deident.py (+ check_rls.py).
--
-- Table families:
--   §1 core         — instructors, sections, accounts, access_codes,
--                     app_settings (global runtime knobs, 202615)
--                     (+ modules, defined early: sections FK-references it)
--   §2 quiz         — questions, attempts, attempt_items, eval_cache,
--                     quiz_schedule, cron_health, quiz_change_log,
--                     legacy_choice_explanations_snapshot (transitional)
--   §3 in-class     — icw_questions, icw_sessions, icw_submissions
--   §4 consolidation — hw_weeks, calendar_sessions, account_checkins
--                     (added by 202610_consolidation.sql; account_checkins
--                      née student_checkins, renamed by 202614)
--   §5 views        — export_responses
--   §6 RLS          — enable on every table, no policies
--
-- This file is idempotent: safe to run repeatedly (fresh-DB bootstrap or
-- documentation replay). FK ordering is safe top-to-bottom.
-- =============================================================================

create extension if not exists pgcrypto;  -- for gen_random_uuid()

-- =============================================================================
-- §1 CORE  (accounts & sections — plus `modules`, the quiz registry,
--           created first because sections.current_module_id references it)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- modules  (one quiz; identified by slug = data file prefix; numbered 1..13)
--   Conceptually part of the quiz family (§2); defined here for FK ordering.
--   quiz_number/description/route_labels were migration-added, hence trailing
--   positions. draws was RENAMED from blueprint by 202613_parts_model.sql
--   (same ordinal position).
-- -----------------------------------------------------------------------------
create table if not exists modules (
  id             uuid primary key default gen_random_uuid(),
  slug           text not null unique,      -- ps-quiz-01 .. ya-quiz-13; ALWAYS owner-prefixed (= data file prefix)
  label          text not null,             -- human title, e.g. "Quiz 1 — Foundations"
  draws          jsonb not null,            -- [{route, count}] — sizes ONE sample (Σ count = S), drawn per route
  required_count int  not null,             -- seeder-computed = Σ draws count; the PER-SAMPLE size S.
                                            -- The homework target is DERIVED: R = min(S × expected_samples, pool),
                                            -- with S = coalesce(sample_size_override, required_count) (202616).
  created_at     timestamptz not null default now(),
  quiz_number    int  not null,             -- 1..13 (the section "marker" target); unique via index below
  description    text,                      -- skills + question types, shown on landing
  route_labels   jsonb not null default '{}'::jsonb,  -- {route: human label}, e.g. {"A": "Trace plain Python"}
  -- Sample-quiz settings (202616_sample_settings.sql). APP-OWNED runtime
  -- knobs, set from the admin Quizzes tab: NOT in the seeder upsert list
  -- (scripts/seed_questions.py), so re-seeding a bank PRESERVES them.
  expected_samples int not null default 6   -- samples counting for participation; migration added it with
    check (expected_samples > 0),           --   default 1 (grandfathers existing rows), then flipped default to 6
  sample_size_override int,                 -- runtime override of S; null = use the seed's required_count
  -- Ownership (202618_module_ownership + 202620_prefix_module_slugs): EVERY
  -- module is owned by an instructor and its slug carries the matching prefix,
  -- so no row is ambiguous about whose it is. There is NO unowned/shared tier.
  -- Resolution (web/src/lib/quiz/ownership.ts, the one home for the rule): a
  -- section prefers ITS instructor's variant for a quiz number and falls back to
  -- DEFAULT_CONTENT_OWNER ('ps', core/instructors.ts) when they have authored
  -- none — so an un-authored week serves the course default, never a blank quiz.
  instructor_id  text not null references instructors(id),
  constraint modules_sample_size_override_check check (sample_size_override > 0)
);

-- quiz_number is unique PER OWNER, not globally: 'Quiz 5' exists once per
-- instructor. NULLS NOT DISTINCT is vestigial now that instructor_id is NOT NULL
-- (kept as the index was created) but was load-bearing in 202618, when a single
-- NULL-owner shared row had to stay unique. Replaced the global
-- modules_quiz_number_uniq (quiz_number).
create unique index if not exists modules_owner_quiz_uniq
  on modules (instructor_id, quiz_number) nulls not distinct;

-- -----------------------------------------------------------------------------
-- instructors  (multi-instructor core)
--   Seeded from data/instructors.json via scripts/seed_core.py; nobody hand-edits.
--   The ONE table exempt from the de-identification rules (real instructor
--   name/email allowed; allowlisted in check_deident.py).
-- -----------------------------------------------------------------------------
create table if not exists instructors (
  id          text primary key,             -- 'ps' | 'ya'
  name        text not null,
  email       text,
  github_org  text not null,                -- 'USC-DSO-576-PS' | 'USC-DSO-576-YA'
  sort_order  int  not null default 0,
  created_at  timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- sections  (THE control unit: holds the current quiz for its students)
--   Carries its instructor + meeting pattern/time. meeting_days + instructor_id
--   key the schedule (quiz_schedule); the human "Mon/Wed 11:00" display string
--   is RENDERED from meeting_days + meeting_time at read time (don't bake the
--   time into `label`). Attributes are synced from data/sections.json. The old
--   shared 'debug' section (instructor_id IS NULL, is_real=false) was DELETED by
--   the preview-mode migration piece — every live section is now real and
--   instructor-owned. `enrollment_open` was DROPPED by 202614 (no self-signup
--   to gate — plan §4.8 inventoried every consumer).
-- -----------------------------------------------------------------------------
create table if not exists sections (
  id                text primary key,        -- opaque: 'mon_wed' | 'tue_thu' | 'ya_a'..
  label             text not null,           -- a name/room only (NO time string)
  is_real           boolean not null default true,   -- false = hidden from roster/grades, never auto-advanced (no such row live since the debug section was deleted)
  current_module_id uuid references modules(id) on delete set null,
  updated_at        timestamptz not null default now(),
  instructor_id     text references instructors(id),  -- NULL = shared (e.g. 'debug')
  meeting_days      text,                    -- 'mon_wed' | 'tue_thu'; keys quiz_schedule with instructor_id
  meeting_time      text,                    -- 'HH:MM' Pacific class start
  section_number    text                     -- USC section number (e.g. '16314')
);

-- -----------------------------------------------------------------------------
-- accounts  (née students — the ONE shared roster; the pseudonymous account)
--   Renamed from `students` by 202614; the identity columns (name, email,
--   github_username, on_roster) and created_at were DROPPED, `handle`,
--   `instructor_note`, `created_on`, `first_login_on` were ADDED (hence their
--   trailing positions). Provisioned offline as anonymous handle+code pairs
--   (scripts/provision_codes.py) — there is no self-signup path.
-- -----------------------------------------------------------------------------
create table if not exists accounts (
  id               uuid primary key default gen_random_uuid(),
  section_id       text references sections(id) on delete set null,
  pinned_module_id uuid references modules(id) on delete set null,  -- non-null => quiz pin, wins via coalesce (set by the admin preview control)
  preview_owner    text unique references instructors(id),  -- NULL for everyone; 'ps'/'ya' on the two instructor preview accounts. is_preview = (preview_owner IS NOT NULL): counted NOWHERE, shown "(preview)" in monitors
  handle           text not null unique,     -- PUBLIC pseudonym: `S-` + 6 chars of the 30-symbol unambiguous alphabet (no 0/O/1/I/L/U), e.g. S-K4M7X2. The account's public name — shown to the student (top-bar menu, /me, setup) and everywhere in admin/exports; the join key to whatever record the instructor keeps outside this repo. Reserved preview handles: S-PREVWP (ps) / S-PREVWY (ya).
  instructor_note  text,                     -- dossier-editable note shown on /me; HANDLES ONLY, no names (term purge NULLs it)
  created_on       date not null
    default ((now() at time zone 'America/Los_Angeles')::date),  -- Pacific DATE (no time-of-day); feeds late-enrollee participation fairness. Preview rows got the migration date.
  first_login_on   date                      -- Pacific date set once by the app on first successful login; NULL = "Never signed in" (delivery-failure detector; targets code-card printing)
);

create index if not exists accounts_section_idx on accounts (section_id);

-- -----------------------------------------------------------------------------
-- access_codes  (ONE per account; the only account credential — shared by all apps)
--   The secret 12-char login CODE (same 30-symbol alphabet as the handle,
--   displayed XXXX-XXXX-XXXX). Login only; NEVER in list payloads; Reveal is
--   per-account, guarded, instructor-scoped. `created_at` was dropped by 202614.
-- -----------------------------------------------------------------------------
create table if not exists access_codes (
  id         uuid primary key default gen_random_uuid(),
  account_id uuid not null unique references accounts(id) on delete cascade,
  code       text not null unique
);

-- -----------------------------------------------------------------------------
-- app_settings  (tiny GLOBAL settings store — added by 202615_app_settings.sql)
--   Name-keyed jsonb runtime knobs toggled from the admin console; the
--   identity-free successor to the deleted per-section enrollment_open flag.
--   Known keys: 'landing_mode' — "auto" (date window in lib/core/term.ts:
--   /setup week 1, /hw after) | "setup" | "hw" (forced). Instructor/system
--   row: clock time on updated_at is allowed (plan §2.5).
-- -----------------------------------------------------------------------------
create table if not exists app_settings (
  key        text primary key,               -- e.g. 'landing_mode'
  value      jsonb not null,                 -- setting payload (shape per key)
  updated_at timestamptz not null default now()
);

-- =============================================================================
-- §2 QUIZ  (practice-quiz engine: question bank, attempts, grading, schedule)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- questions  (parts model — 202613_parts_model.sql; key-material tiers flagged)
--   A question = markdown prompt + ordered jsonb `parts` (student-safe config,
--   PartConfig[]; kinds: choice, multi_select, table, blanks, text, code).
--   ALL key material lives in `answer_key` (reveal-only); `rubric` stays a
--   separate column precisely so the reveal path cannot name it. No stored
--   `type` — question facets (auto-only / has-async-eval / coding) are derived
--   from parts. route/title/parts/answer_key were migration-added, hence
--   trailing positions. retired_on (202617_question_retirement.sql): null =
--   active; a retired row keeps its uuid (attempt_items FKs stay valid, old
--   attempts still render) but is excluded from every POOL read. Never
--   DELETE questions — retire via seed_questions.py --replace-bank.
-- -----------------------------------------------------------------------------
create table if not exists questions (
  id                  uuid primary key default gen_random_uuid(),
  module_id           uuid not null references modules(id) on delete cascade,
  prompt              text not null,               -- markdown (GFM tables + fenced code)
  source              text not null,               -- bank id NN-QNN (unique PER MODULE; upsert key);
                                                   --   archived to zz-retired-<YYYYMMDD>-<id8>/<source> at retirement
  rubric              text,                         -- null unless open parts  *** NEVER sent to client ***
  created_at          timestamptz not null default now(),
  route               text  not null,              -- bank Route/Group letter; selection stratum
  title               text  not null,              -- student-facing, spoiler-free heading
  parts               jsonb not null,              -- PartConfig[] — student-safe config ONLY
  answer_key          jsonb not null,              -- AnswerKey  *** reveal-only ***
  retired_on          date                         -- null = active; date-only (FERPA convention). Seeder-stamped
                                                   --   (--replace-bank); pool reads filter `retired_on is null`
);

create unique index if not exists questions_module_source_uniq
  on questions (module_id, source);

create index if not exists questions_stratum_idx
  on questions (module_id, route);

-- -----------------------------------------------------------------------------
-- attempts  (exactly one per (account, module))
--   student_id -> account_id and started_at dropped by 202614.
-- -----------------------------------------------------------------------------
create table if not exists attempts (
  id         uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts(id) on delete cascade,
  module_id  uuid not null references modules(id) on delete cascade,
  unique (account_id, module_id)
);

create index if not exists attempts_module_idx on attempts (module_id);

-- -----------------------------------------------------------------------------
-- attempt_items  (the persisted question set + draft answers + reveal/AI state)
--   * The FULL module pool is persisted on first attempt creation, ordered.
--     The first R rows (by order_index) are the homework set, where
--     R = min(S × expected_samples, pool) and S = coalesce(
--     modules.sample_size_override, modules.required_count) — the sample-quiz
--     ladder of 202616 (samples are presentation-layer chunks of this order;
--     no per-sample rows exist here).
--   * Draft autosave merges partial {partId: value} maps into `answers`;
--     empty entries are omitted (missing = unanswered).
--   * Commit flips is_committed, grades auto parts into part_correct, records
--     the graded reveal, and stamps committed_on (Pacific date). answers/
--     part_correct were migration-added, hence trailing positions.
--   * 202614: dropped updated_at / ai_evaluated_at; committed_at -> committed_on
--     (date-only, trailing). The ai_evaluation failure marker keeps no `at`
--     field (retry uses attempt counts, not stored clock time).
-- -----------------------------------------------------------------------------
create table if not exists attempt_items (
  id              uuid primary key default gen_random_uuid(),
  attempt_id      uuid not null references attempts(id) on delete cascade,
  question_id     uuid not null references questions(id) on delete cascade,
  order_index     smallint not null,            -- 0-based display order across the whole pool
  is_committed    boolean not null default false,
  is_correct      boolean,                       -- AND over auto parts, set at commit (null if none / uncommitted)
  ai_evaluation   jsonb,                         -- open parts: {feedback_markdown} | {error,message,attempts}
  ai_model        text,                          -- open parts: which OpenRouter model served the grade
  answers         jsonb not null default '{}'::jsonb,  -- {partId: PartAnswer} draft/committed answers
  part_correct    jsonb,                         -- {partId: {correct, cells?}} — auto parts, set at commit
  committed_on    date,                          -- Pacific date, set at commit (202614; née committed_at)
  unique (attempt_id, question_id)
);

create index if not exists attempt_items_order_idx
  on attempt_items (attempt_id, order_index);
create index if not exists attempt_items_committed_idx
  on attempt_items (attempt_id, is_committed);

-- -----------------------------------------------------------------------------
-- eval_cache  (cross-account open-part dedup: same open answers -> same grade)
--   answer-derived content with no FK path to accounts, but held in the
--   de-identification enforced set anyway (EXTRA_TABLES; plan §7) — a redacted
--   answer's cache row is deleted by hash, and the term purge truncates it.
--   `created_at` was dropped by 202614.
-- -----------------------------------------------------------------------------
create table if not exists eval_cache (
  id                uuid primary key default gen_random_uuid(),
  question_id       uuid not null references questions(id) on delete cascade,
  answer_hash       text not null,               -- openAnswersHash: sha256 of canonical open-part answers JSON
  feedback_markdown text,                        -- successes only; failures are never cached
  model             text,
  unique (question_id, answer_hash)
);

-- -----------------------------------------------------------------------------
-- quiz_schedule  (DB-backed quiz advance schedule; keyed per instructor+pattern)
--   Keyed per (instructor_id, meeting_days), DATE-ONLY. A section resolves its
--   schedule by ITS OWN (instructor_id, meeting_days); its per-quiz switch
--   timestamp is COMPUTED at read time as `quiz_date @ section.meeting_time`
--   (Pacific wall-clock "YYYY-MM-DDTHH:MM", DST-safe lexicographic compare) —
--   `advance_at` is derived, never stored. Three tracks (ps/mon_wed,
--   ps/tue_thu, ya/mon_wed), 13 rows each = 39. Seeded from
--   data/quiz_schedule.csv via scripts/seed_core.py.
-- -----------------------------------------------------------------------------
create table if not exists quiz_schedule (
  instructor_id text not null references instructors(id),  -- 'ps' | 'ya' (FK added by 202610_consolidation, phase 3)
  meeting_days  text not null,               -- 'mon_wed' | 'tue_thu'
  quiz_number   int  not null,
  quiz_date     date not null,               -- date the quiz goes live; time computed @ section.meeting_time
  primary key (instructor_id, meeting_days, quiz_number)
);

-- -----------------------------------------------------------------------------
-- cron_health  (one row per cron name; heartbeat for advance-sections)
--   UPSERTed by api/cron/advance-sections at the end of each successful run.
--   A system row: clock timestamps kept by design (not account-linked).
-- -----------------------------------------------------------------------------
create table if not exists cron_health (
  name            text primary key,          -- e.g. 'advance-sections'
  last_success_at timestamptz,
  last_status     text,                      -- 'ok' | 'error'
  detail          text                       -- last changed-count / error message
);

-- -----------------------------------------------------------------------------
-- quiz_change_log  (durable, exportable paper trail — NOT email)
--   One row per real quiz advance, written at the single setSectionQuiz choke
--   point on EVERY change (cron + manual + sync + lazy self-heal on quiz load).
--   Catches an erroneous cron fire after the fact. `trigger` is quoted because
--   TRIGGER is a reserved word. A system-action row: clock timestamps kept by
--   design (not account-linked).
-- -----------------------------------------------------------------------------
create table if not exists quiz_change_log (
  id          uuid primary key default gen_random_uuid(),
  section_id  text,
  from_quiz   int,
  to_quiz     int,
  "trigger"   text,                          -- 'cron' | 'manual' | 'sync' | 'heal'
  actor       text,                          -- cron name or admin scope ('all'|'ya'|'ps')
  created_at  timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- legacy_choice_explanations_snapshot  (TRANSITIONAL — parts-model cutover)
--   Pre-truncate snapshot of the legacy MCQ explanation material taken by
--   202613_parts_model.sql (choice_explanations existed ONLY in the DB; the
--   legacy explanation column feeds the converter's fill rule). Read by the
--   one-off scripts/convert_legacy_bank.py; dropped at cutover with it.
-- -----------------------------------------------------------------------------
create table if not exists legacy_choice_explanations_snapshot (
  module_slug         text not null,             -- modules.slug at snapshot time (quiz-01 ..)
  source              text not null,             -- legacy bank id, e.g. MCQ-07
  choice_explanations jsonb,                     -- {choiceId: rationale} | null (partial coverage)
  explanation         text                       -- legacy correct-answer explanation (fill rule input)
);

-- =============================================================================
-- §3 IN-CLASS  (live in-class response tool; `icw_` prefix)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- icw_questions  (the editable question bank, managed in the admin UI)
--   `fields` is the unified field model (jsonb array). Each field is one of:
--     text: { id, type:"text", label, required }
--     mcq:  { id, type:"mcq", label, required, choices:[{id,text}], correct_choice }
--   `correct_choice` is INSTRUCTOR-ONLY and is stripped before any client payload.
-- -----------------------------------------------------------------------------
create table if not exists icw_questions (
  id              uuid primary key default gen_random_uuid(),
  slug            text not null unique,        -- stable human id, used for JSON import/export
  title           text not null,
  prompt          text not null default '',    -- markdown
  inputs          text,                        -- optional copyable code block
  fields          jsonb not null,              -- unified field model (>=1 field)
  default_minutes int  not null default 5,
  sort_order      int  not null default 0,
  archived        boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- icw_sessions  (one row per "open" event; the live-question state)
--   The question's content is SNAPSHOT here at open time so grading stays
--   stable even if the source question is later edited or archived. No FK to
--   icw_questions (snapshot decouples them). Sessions are scoped to a SECTION:
--   one live question PER SECTION, not one globally. An account resolves to a
--   real `section_id` via its shared access code. A question is live iff
--   `closed_at IS NULL AND now < closes_at` (server-authoritative, no cron).
--   section_id was migration-added (202610_consolidation phase 3 added its FK);
--   is_warmup was added by 202614, hence both trailing. An INSTRUCTOR-ACTION
--   row: its opened_at/closes_at/closed_at clock timestamps are kept by design
--   (they anchor the effectiveSubmittedAt draft-vs-submitted rule).
-- -----------------------------------------------------------------------------
create table if not exists icw_sessions (
  id              uuid primary key default gen_random_uuid(),
  question_id     uuid,                         -- source icw_questions.id (no FK; informational)
  question_slug   text,
  question_title  text not null,
  question_prompt text not null default '',
  inputs          text,
  fields          jsonb not null,               -- snapshot of the field model (incl. correct_choice)
  label           text,                         -- optional instructor note
  opened_at       timestamptz not null default now(),
  closes_at       timestamptz not null,         -- opened_at + minutes
  closed_at       timestamptz,                  -- set on manual early close (or when a newer Q opens)
  created_at      timestamptz not null default now(),
  section_id      text not null references sections(id),  -- migration-added, hence trailing
  is_warmup       boolean not null default false  -- "warm-up (doesn't count)" toggle: EXCLUDED from BOTH sides of participation (held count + submission count). Session 1 runs as a warm-up so codeless students aren't penalized. (202614)
);

-- One live question PER SECTION (partial-unique on the open row).
create unique index if not exists icw_one_live_per_section
  on icw_sessions (section_id) where closed_at is null;

-- Fast "most-recent / live" lookup (per-section scans filter on section_id).
create index if not exists icw_sessions_opened_at_idx
  on icw_sessions (opened_at desc);
create index if not exists icw_sessions_section_idx
  on icw_sessions (section_id, opened_at desc);

-- -----------------------------------------------------------------------------
-- icw_submissions  (one row per account per session, revisable while live)
--   REBUILT by 202614 (drop+recreate): bigserial PK (draft ordering by id),
--   account_id (uuid FK -> accounts, via the shared access code), and a
--   `submitted boolean` replacing the submitted_at/updated_at/created_at
--   timestamps. Draft-vs-submitted derives from `submitted` OR the session
--   having closed — the close times live on icw_sessions (an instructor-action
--   row, allowed clock time). Per plan §2.5's timestamp policy this
--   account-linked table carries NO clock time.
-- -----------------------------------------------------------------------------
create table if not exists icw_submissions (
  id         bigserial primary key,
  session_id uuid not null references icw_sessions(id) on delete cascade,
  account_id uuid not null references accounts(id) on delete cascade,
  responses  jsonb not null default '{}'::jsonb,   -- { fieldId: text-or-choiceId }
  submitted  boolean not null default false,       -- set on final submit; close auto-finalizes via icw_sessions
  unique (session_id, account_id)                  -- upsert key; covers `where session_id=?`
);

-- =============================================================================
-- §4 CONSOLIDATION ADDITIONS  (homework weeks, per-section calendar, account
--    check-ins — created by db/migrations/202610_consolidation.sql, phases 5–6.
--    student_profiles was DROPPED and student_checkins renamed to
--    account_checkins by 202614; the per-student GitHub provisioning family
--    (cw_repos + the old §4) was DELETED outright — students clone shared
--    per-week course repos now.)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- hw_weeks  (per-section homework config; homework week = quiz number)
--   UI-owned (rows auto-created by ensureDefaultWeeks, edited in the admin UI;
--   deliberately NOT seeded from CSV). 202614: template_repo -> clone_repo
--   (the shared per-week course repo students clone) and repo_prefix dropped.
--   202621: gradescope_url stores the student-safe assignment page.
--   (repo names are no longer built per student — clone-only distribution).
-- -----------------------------------------------------------------------------
create table if not exists hw_weeks (
  section_id      text not null references sections(id) on delete cascade,
  quiz_number     int  not null,               -- homework week = quiz number
  clone_repo      text,                        -- shared per-week course repo (NULL = manual/CLI week); née template_repo
  gradescope_url  text check (
    gradescope_url is null or
    gradescope_url ~ '^https://www\.gradescope\.com/courses/[0-9]+/assignments/[0-9]+$'
  ),                                            -- canonical student-facing assignment URL
  instructions_md text not null default '',
  due_items       jsonb not null default '[]'::jsonb,
  updated_at      timestamptz not null default now(),
  primary key (section_id, quiz_number)
);

-- -----------------------------------------------------------------------------
-- calendar_sessions  (per-section course calendar)
--   Seeded from data/calendar.csv (source: build_syllabi.py SECTIONS). Keyed on
--   sort_order, NOT session number — the syllabus has "—" (no class) and "Final"
--   rows. Per-section forever (sections can diverge).
-- -----------------------------------------------------------------------------
create table if not exists calendar_sessions (
  section_id    text not null references sections(id) on delete cascade,
  sort_order    int  not null,                 -- 1-based position in the section's calendar
  session_label text not null,                 -- "1".."28", "—", "Final"
  date_text     text not null,                 -- display string, year-less ("Mon 8/24", "Dec 9–16")
  unit          text not null default '',      -- display label ("Unit I: Envision & Read"); "—" on holiday/final rows
  note          text not null default '',      -- "Quiz 3 · Project: Vision due"
  primary key (section_id, sort_order)
);

-- -----------------------------------------------------------------------------
-- account_checkins  (née student_checkins — timestamped history, never overwritten)
--   Nudged after the homework set completes and on /hw when the last check-in
--   is > 7 days old. REBUILT by 202614 (drop+recreate): bigserial PK (history
--   orders by id desc — the PK index serves the recent feed), created_at ->
--   created_on (Pacific date). Per-row redact = content-clear (blank `message`),
--   never row-delete, so redaction never costs participation credit. The old
--   (created_at desc) "recent" index is gone: the feed orders by id desc.
-- -----------------------------------------------------------------------------
create table if not exists account_checkins (
  id         bigserial primary key,
  account_id uuid not null references accounts(id) on delete cascade,
  status     text not null check (status in ('going_well','getting_by','struggling')),
  message    text,                             -- optional; per-row redact = content-clear, never row-delete
  created_on date not null
    default ((now() at time zone 'America/Los_Angeles')::date)
);
create index if not exists account_checkins_account_idx
  on account_checkins (account_id, id desc);

-- =============================================================================
-- §5 VIEWS
-- =============================================================================

-- -----------------------------------------------------------------------------
-- export_responses  (one indexed read for per-account/per-module quiz export)
--   Includes instructor-only columns; server/offline only. security_invoker
--   makes the view run with the caller's rights, so RLS deny-all on the base
--   tables protects it (the view cannot widen base-table access for anon).
--   REBUILT by 202614: handle instead of name/email, committed_on instead of
--   committed_at; preview accounts excluded at the source. Column list is
--   asserted by scripts/check_deident.py.
--   is_homework REBUILT by 202616 (same column list/order): first
--   S × expected_samples positions, S = coalesce(sample_size_override,
--   required_count) — i.e. order_index < R (the pool cap in
--   R = min(S × E, pool) is implicit: order_index never reaches the pool size).
-- -----------------------------------------------------------------------------
create or replace view export_responses
  with (security_invoker = on)
as
select
  ai.id              as attempt_item_id,
  a.account_id,
  acc.handle,
  acc.section_id,
  a.module_id,
  m.slug             as module_slug,
  m.quiz_number,
  ai.question_id,
  ai.order_index,
  (ai.order_index < coalesce(m.sample_size_override, m.required_count) * m.expected_samples) as is_homework,
  q.route,
  q.title,
  q.prompt,
  q.parts,
  ai.answers,
  ai.part_correct,
  ai.is_committed,
  ai.committed_on,
  ai.is_correct,
  ai.ai_evaluation,
  ai.ai_model,
  -- instructor-only (offline pipeline only; never selected by student routes):
  q.answer_key,
  q.rubric
from attempt_items ai
  join attempts a   on a.id  = ai.attempt_id
  join questions q  on q.id  = ai.question_id
  join modules m    on m.id  = a.module_id
  join accounts acc on acc.id = a.account_id
where acc.preview_owner is null;

-- =============================================================================
-- §6 ROW LEVEL SECURITY: enable on EVERY table, define NO policies => deny-all
--    for the anon/authenticated keys. Service role / direct postgres
--    connections bypass RLS by design.
--
--    ONE EXCEPTION, added by 202619_authoring_role.sql: the co-instructor
--    authoring role. It creates a NOLOGIN group `authors`, per-author logins
--    `author_<id>`, and policies that are ALL targeted `TO authors` — so the
--    deny-all posture above is unchanged for every other role (a role-targeted
--    policy grants nothing to anon/authenticated). scripts/check_authoring_role.py
--    asserts exactly that: no policy in `public` may target anything wider than
--    `authors`, and no author role may own a table (an owner bypasses RLS unless
--    FORCE ROW LEVEL SECURITY). Design: docs/AUTHORING_HANDOFF.md.
-- =============================================================================

-- core
alter table instructors     enable row level security;
alter table sections        enable row level security;
alter table accounts        enable row level security;
alter table access_codes    enable row level security;
alter table app_settings    enable row level security;

-- quiz
alter table modules         enable row level security;
alter table questions       enable row level security;
alter table attempts        enable row level security;
alter table attempt_items   enable row level security;
alter table eval_cache      enable row level security;
alter table quiz_schedule   enable row level security;
alter table cron_health     enable row level security;
alter table quiz_change_log enable row level security;
alter table legacy_choice_explanations_snapshot enable row level security;

-- in-class
alter table icw_questions   enable row level security;
alter table icw_sessions    enable row level security;
alter table icw_submissions enable row level security;

-- consolidation additions
alter table hw_weeks          enable row level security;
alter table calendar_sessions enable row level security;
alter table account_checkins  enable row level security;
