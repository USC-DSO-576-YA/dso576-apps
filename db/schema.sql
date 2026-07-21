-- =============================================================================
-- DSO 576 — CANONICAL MERGED SCHEMA (all three apps, one database)
-- =============================================================================
-- Merged 2026-07-06 as part of the app consolidation
-- (development/shared/CONSOLIDATION_PLAN.md). This file supersedes the three
-- per-app schema files (practice_quiz_demo/db, in_class_work_app/db,
-- course_website/db) and reflects the LIVE production database exactly:
-- 20 tables + 1 view, RLS enabled everywhere (16 tables introspected from
-- prod 2026-07-06, plus the 4 tables, 2 FKs, the icw_submissions rebuild and
-- students.preview_owner added by db/migrations/202610_consolidation.sql —
-- fully applied to live 2026-07-06/07).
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
-- Table families:
--   §1 core         — instructors, sections, students, access_codes
--                     (+ modules, defined early: sections FK-references it)
--   §2 quiz         — questions, attempts, attempt_items, eval_cache,
--                     quiz_schedule, cron_health, quiz_change_log
--   §3 in-class     — icw_questions, icw_sessions, icw_submissions
--   §4 provisioning — cw_repos
--   §5 consolidation — hw_weeks, calendar_sessions, student_profiles,
--                     student_checkins (added by 202610_consolidation.sql)
--   §6 views        — export_responses
--   §7 RLS          — enable on every table, no policies
--
-- This file is idempotent: safe to run repeatedly (fresh-DB bootstrap or
-- documentation replay). FK ordering is safe top-to-bottom.
-- =============================================================================

create extension if not exists pgcrypto;  -- for gen_random_uuid()

-- =============================================================================
-- §1 CORE  (shared roster & identity — plus `modules`, the quiz registry,
--           created first because sections.current_module_id references it)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- modules  (one quiz; identified by slug = data file prefix; numbered 1..13)
--   Conceptually part of the quiz family (§2); defined here for FK ordering.
--   quiz_number/description were migration-added, hence trailing positions.
-- -----------------------------------------------------------------------------
create table if not exists modules (
  id             uuid primary key default gen_random_uuid(),
  slug           text not null unique,      -- quiz-01 .. quiz-13 (= data file prefix)
  label          text not null,             -- human title, e.g. "Quiz 1 — Foundations"
  blueprint      jsonb not null,            -- array of slot objects (the graded "homework" set)
  required_count int  not null,             -- = len(blueprint); the homework target
  created_at     timestamptz not null default now(),
  quiz_number    int  not null,             -- 1..13 (the section "marker" target); unique via index below
  description    text                       -- skills + question types, shown on landing
);

-- live prod enforces quiz_number uniqueness via this named index (not an
-- inline unique constraint):
create unique index if not exists modules_quiz_number_uniq
  on modules (quiz_number);

-- -----------------------------------------------------------------------------
-- instructors  (multi-instructor core)
--   Seeded from data/instructors.json via scripts/seed_core.py; nobody hand-edits.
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
--   time into `label`). Attributes are synced from data/sections.json;
--   enrollment_open is RUNTIME state (live-toggled per section), so seed_core
--   never overwrites it. The old shared 'debug' section (instructor_id IS
--   NULL, is_real=false) was DELETED by the preview-mode migration piece —
--   every live section is now real and instructor-owned.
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
  section_number    text,                    -- USC section number (e.g. '16314')
  enrollment_open   boolean not null default true    -- enrollment gate; live-toggled per section
);

-- -----------------------------------------------------------------------------
-- students  (the ONE shared roster; written by quiz app + setup site)
-- -----------------------------------------------------------------------------
create table if not exists students (
  id               uuid primary key default gen_random_uuid(),
  name             text not null,
  email            text unique,              -- nullable (preview students have none); unique allows many NULLs
  created_at       timestamptz not null default now(),
  section_id       text references sections(id) on delete set null,
  pinned_module_id uuid references modules(id) on delete set null,  -- non-null => quiz pin, wins via coalesce (set by the admin preview control)
  github_username  text,                     -- linked by the setup site
  on_roster        boolean not null default true, -- false = DB-present but absent from the authoritative roster (flag, never delete)
  preview_owner    text unique references instructors(id)  -- NULL for everyone; 'ps'/'ya' on the two instructor preview students. is_preview = (preview_owner IS NOT NULL): counted NOWHERE, shown "(preview)" in monitors
);

create index if not exists students_section_idx on students (section_id);

-- Case-insensitive uniqueness (one GitHub account per roster), nulls allowed.
create unique index if not exists students_github_idx
  on students (lower(github_username))
  where github_username is not null;

-- -----------------------------------------------------------------------------
-- access_codes  (ONE per student; the only student credential — shared by all apps)
-- -----------------------------------------------------------------------------
create table if not exists access_codes (
  id         uuid primary key default gen_random_uuid(),
  student_id uuid not null unique references students(id) on delete cascade,
  code       text not null unique,
  created_at timestamptz not null default now()
);

-- =============================================================================
-- §2 QUIZ  (practice-quiz engine: question bank, attempts, grading, schedule)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- questions  (instructor-only columns flagged; never sent before commit)
--   choice_explanations was migration-added, hence trailing position.
-- -----------------------------------------------------------------------------
create table if not exists questions (
  id                  uuid primary key default gen_random_uuid(),
  module_id           uuid not null references modules(id) on delete cascade,
  type                text not null check (type in ('short_answer', 'mcq')),
  prompt              text not null,
  source              text not null,               -- e.g. R1-Q1, MCQ-07 (unique PER MODULE)
  choices             jsonb,                        -- MCQ only: [{id,text}], verbatim order
  correct_choice      text,                         -- MCQ only  *** reveal-only ***
  explanation         text,                         -- MCQ only  *** reveal-only ***
  ideal_answer        text,                         -- short_answer  *** reveal-only ***
  rubric              text,                         --             *** NEVER sent to client ***
  topic               text,                         -- fine tag from source bank
  topic_group         text not null,                -- coarse group for stratification
  difficulty          smallint not null,            -- 1=easy 2=medium 3=medium-hard 4=hard
  inputs              text,                          -- student-facing copyable input data (coding qs)
  created_at          timestamptz not null default now(),
  choice_explanations jsonb                         -- MCQ only: {choiceId: rationale}  *** reveal-only ***
);

create unique index if not exists questions_module_source_uniq
  on questions (module_id, source);

create index if not exists questions_stratum_idx
  on questions (module_id, type, topic_group, difficulty);

-- -----------------------------------------------------------------------------
-- attempts  (exactly one per (student, module))
-- -----------------------------------------------------------------------------
create table if not exists attempts (
  id         uuid primary key default gen_random_uuid(),
  student_id uuid not null references students(id) on delete cascade,
  module_id  uuid not null references modules(id) on delete cascade,
  started_at timestamptz not null default now(),
  unique (student_id, module_id)
);

create index if not exists attempts_module_idx on attempts (module_id);

-- -----------------------------------------------------------------------------
-- attempt_items  (the persisted question set + draft answer + reveal/AI state)
--   * The FULL module pool is persisted on first attempt creation, ordered.
--     The first `required_count` rows (by order_index) are the homework set.
--   * Draft autosave writes answer_text/selected_choice (+ updated_at).
--   * Commit flips is_committed and records the graded reveal.
-- -----------------------------------------------------------------------------
create table if not exists attempt_items (
  id              uuid primary key default gen_random_uuid(),
  attempt_id      uuid not null references attempts(id) on delete cascade,
  question_id     uuid not null references questions(id) on delete cascade,
  order_index     smallint not null,            -- 0-based display order across the whole pool
  answer_text     text,                          -- short_answer draft (else null)
  selected_choice text,                          -- mcq choice id (else null)
  updated_at      timestamptz not null default now(),
  is_committed    boolean not null default false,
  committed_at    timestamptz,
  is_correct      boolean,                       -- MCQ: set at commit (null for SA / uncommitted)
  ai_evaluation   jsonb,                         -- SA: {feedback_markdown} | {error,message,at,attempts}
  ai_model        text,                          -- SA: which OpenRouter model served the grade
  ai_evaluated_at timestamptz,
  unique (attempt_id, question_id)
);

create index if not exists attempt_items_order_idx
  on attempt_items (attempt_id, order_index);
create index if not exists attempt_items_committed_idx
  on attempt_items (attempt_id, is_committed);

-- -----------------------------------------------------------------------------
-- eval_cache  (cross-student short-answer dedup: same answer -> same grade)
-- -----------------------------------------------------------------------------
create table if not exists eval_cache (
  id                uuid primary key default gen_random_uuid(),
  question_id       uuid not null references questions(id) on delete cascade,
  answer_hash       text not null,               -- sha256 of normalized answer text
  feedback_markdown text,                        -- successes only; failures are never cached
  model             text,
  created_at        timestamptz not null default now(),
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
--   TRIGGER is a reserved word.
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
--   one live question PER SECTION, not one globally. A student resolves to a
--   real `section_id` via their shared access code. A question is live iff
--   `closed_at IS NULL AND now < closes_at` (server-authoritative, no cron).
--   section_id was migration-added, hence trailing position; its FK to
--   sections(id) — once a cross-app boundary — was added by
--   202610_consolidation.sql (phase 3).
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
  section_id      text not null references sections(id)  -- migration-added, hence trailing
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
-- icw_submissions  (one row per student per session, revisable while live)
--   REBUILT by 202610_consolidation.sql (phase 3, drop+recreate): identity is
--   now student_id (uuid FK → students, via the shared access code) — the
--   legacy name/name_key/identity_key/cohort text columns are gone.
-- -----------------------------------------------------------------------------
create table if not exists icw_submissions (
  id           uuid primary key default gen_random_uuid(),
  session_id   uuid not null references icw_sessions(id) on delete cascade,
  student_id   uuid not null references students(id) on delete cascade,
  responses    jsonb not null default '{}'::jsonb,   -- { fieldId: text-or-choiceId }
  submitted_at timestamptz,                          -- set on final submit / auto-finalize on close
  updated_at   timestamptz not null default now(),
  created_at   timestamptz not null default now(),
  unique (session_id, student_id)                    -- upsert key; covers `where session_id=?`
);

-- =============================================================================
-- §4 PROVISIONING  (setup site: per-student GitHub repos)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- cw_repos  (per-student repos provisioned by the setup site)
--   org was migration-added, hence trailing position: the per-instructor
--   provisioning org, resolved at provision time from student → section →
--   instructor → github_org; recorded for auditing.
-- -----------------------------------------------------------------------------
create table if not exists cw_repos (
  id              uuid primary key default gen_random_uuid(),
  student_id      uuid not null references students(id) on delete cascade,
  kind            text not null default '01-onboard',     -- repo prefix = module slug (01-onboard, 02-trace, …)
  repo_full_name  text not null,                          -- <org>/<slug>-<user>, e.g. USC-DSO-576-PS/01-onboard-jdoe
  repo_url        text not null,
  github_username text not null,
  status          text not null default 'pending',        -- pending | invited | error
  error           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  org             text,                                    -- 'USC-DSO-576-PS' | 'USC-DSO-576-YA'
  unique (student_id, kind)
);

create index if not exists cw_repos_status_idx on cw_repos (kind, status);

-- =============================================================================
-- §5 CONSOLIDATION ADDITIONS  (homework weeks, per-section calendar, student
--    profiles & check-ins — created by db/migrations/202610_consolidation.sql,
--    phases 5–6)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- hw_weeks  (per-section homework config; homework week = quiz number)
--   UI-owned (rows auto-created by ensureDefaultWeeks, edited in the admin UI;
--   deliberately NOT seeded from CSV).
-- -----------------------------------------------------------------------------
create table if not exists hw_weeks (
  section_id      text not null references sections(id) on delete cascade,
  quiz_number     int  not null,               -- homework week = quiz number
  repo_prefix     text not null,               -- module slug: "01-onboard", "02-trace", "03-frame"…
  template_repo   text,                        -- NULL = manual/CLI week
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
-- student_profiles  (/me + instructor dossier, 1:1 with students)
--   No questions field (students email instead), no photos.
-- -----------------------------------------------------------------------------
create table if not exists student_profiles (
  student_id     uuid primary key references students(id) on delete cascade,
  preferred_name text not null default '',
  background     text not null default '',
  interests      text not null default '',
  goals          text not null default '',
  anything_else  text not null default '',    -- "Anything else you'd like your instructor to know?"
  updated_at     timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- student_checkins  (timestamped history, never overwritten)
--   Nudged after the homework set completes and on /hw when the last check-in
--   is > 7 days old.
-- -----------------------------------------------------------------------------
create table if not exists student_checkins (
  id         uuid primary key default gen_random_uuid(),
  student_id uuid not null references students(id) on delete cascade,
  status     text not null check (status in ('going_well','getting_by','struggling')),
  message    text,
  created_at timestamptz not null default now()
);
create index if not exists student_checkins_student_idx
  on student_checkins (student_id, created_at desc);
create index if not exists student_checkins_recent_idx
  on student_checkins (created_at desc);

-- =============================================================================
-- §6 VIEWS
-- =============================================================================

-- -----------------------------------------------------------------------------
-- export_responses  (one indexed read for per-student/per-module quiz export)
--   Includes instructor-only columns; server/offline only. security_invoker
--   makes the view run with the caller's rights, so RLS deny-all on the base
--   tables protects it (the view cannot widen base-table access for anon).
-- -----------------------------------------------------------------------------
create or replace view export_responses
  with (security_invoker = on)
as
select
  ai.id              as attempt_item_id,
  a.student_id,
  st.name            as student_name,
  st.email           as student_email,
  st.section_id,
  a.module_id,
  m.slug             as module_slug,
  m.quiz_number,
  ai.question_id,
  ai.order_index,
  (ai.order_index < m.required_count) as is_homework,
  q.type,
  q.prompt,
  q.topic_group,
  q.difficulty,
  q.choices,
  q.inputs,
  ai.answer_text,
  ai.selected_choice,
  ai.is_committed,
  ai.committed_at,
  ai.is_correct,
  ai.ai_evaluation,
  ai.ai_model,
  -- instructor-only (offline pipeline only; never selected by student routes):
  q.correct_choice,
  q.explanation,
  q.choice_explanations,
  q.ideal_answer,
  q.rubric
from attempt_items ai
  join attempts  a  on a.id = ai.attempt_id
  join questions q  on q.id = ai.question_id
  join modules   m  on m.id = a.module_id
  join students  st on st.id = a.student_id
where st.preview_owner is null;  -- preview students never reach exports (202611)

-- =============================================================================
-- §7 ROW LEVEL SECURITY: enable on EVERY table, define NO policies => deny-all.
--    Service role / direct postgres connections bypass RLS by design.
-- =============================================================================

-- core
alter table instructors     enable row level security;
alter table sections        enable row level security;
alter table students        enable row level security;
alter table access_codes    enable row level security;

-- quiz
alter table modules         enable row level security;
alter table questions       enable row level security;
alter table attempts        enable row level security;
alter table attempt_items   enable row level security;
alter table eval_cache      enable row level security;
alter table quiz_schedule   enable row level security;
alter table cron_health     enable row level security;
alter table quiz_change_log enable row level security;

-- in-class
alter table icw_questions   enable row level security;
alter table icw_sessions    enable row level security;
alter table icw_submissions enable row level security;

-- provisioning
alter table cw_repos        enable row level security;

-- consolidation additions
alter table hw_weeks          enable row level security;
alter table calendar_sessions enable row level security;
alter table student_profiles  enable row level security;
alter table student_checkins  enable row level security;
