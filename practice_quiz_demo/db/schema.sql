-- =============================================================================
-- DSO 576 Practice Quiz App — Supabase Postgres schema  (v2, Fall 2026)
-- =============================================================================
-- Security model (unchanged from v1):
--   * RLS is ENABLED on every table/view-backing table with NO policies =>
--     deny-all for anon/authenticated keys.
--   * The app reaches data ONLY via the service-role key (server-side), which
--     bypasses RLS. The anon key is never used and never shipped to the client.
--   * Offline Python scripts connect directly via DATABASE_URL (postgres owner),
--     which also bypasses RLS.
--
-- v2 model — the SECTION is the unit of control:
--   * A `module` is one quiz (quiz-01 .. quiz-13), numbered 1..13.
--   * A `section` (mon_wed / tue_thu / debug) holds `current_module_id` — the
--     quiz its students currently see. Advancing a whole section is one UPDATE.
--   * A student's active quiz is coalesce(student.pinned_module_id,
--     section.current_module_id): real students follow their section; debug
--     students are pinned to a fixed quiz.
--   * One personal access code per student (no per-module codes).
--   * Per-question commit -> reveal: `attempt_items` merges the persisted question
--     set with the student's answer AND the reveal/AI-evaluation state.
--
-- This file is idempotent: safe to run repeatedly. See db/migrations for the
-- one-time v1 -> v2 cutover (greenfield: no attempt data to preserve).
-- =============================================================================

create extension if not exists pgcrypto;  -- for gen_random_uuid()

-- -----------------------------------------------------------------------------
-- modules  (one quiz; identified by slug = data file prefix; numbered 1..13)
-- -----------------------------------------------------------------------------
create table if not exists modules (
  id             uuid primary key default gen_random_uuid(),
  slug           text not null unique,      -- quiz-01 .. quiz-13 (= data file prefix)
  quiz_number    int  not null unique,      -- 1..13 (the section "marker" target)
  label          text not null,             -- human title, e.g. "Quiz 1 — Foundations"
  description    text,                       -- skills + question types, shown on landing
  blueprint      jsonb not null,            -- array of slot objects (the graded "homework" set)
  required_count int  not null,             -- = len(blueprint); the homework target
  created_at     timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- sections  (THE control unit: holds the current quiz for its students)
-- -----------------------------------------------------------------------------
create table if not exists sections (
  id                text primary key,        -- 'mon_wed' | 'tue_thu' | 'debug'
  label             text not null,
  is_real           boolean not null default true,   -- false for 'debug': hidden from roster/grades
  current_module_id uuid references modules(id) on delete set null,
  updated_at        timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- students
-- -----------------------------------------------------------------------------
create table if not exists students (
  id               uuid primary key default gen_random_uuid(),
  name             text not null,
  email            text unique,              -- nullable (debug students have none); unique allows many NULLs
  section_id       text references sections(id) on delete set null,
  pinned_module_id uuid references modules(id) on delete set null,  -- non-null => debug pin (wins via coalesce)
  created_at       timestamptz not null default now()
);

create index if not exists students_section_idx on students (section_id);

-- -----------------------------------------------------------------------------
-- access_codes  (ONE per student; the only student credential)
-- -----------------------------------------------------------------------------
create table if not exists access_codes (
  id         uuid primary key default gen_random_uuid(),
  student_id uuid not null unique references students(id) on delete cascade,
  code       text not null unique,
  created_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- questions  (instructor-only columns flagged; never sent before commit)
-- -----------------------------------------------------------------------------
create table if not exists questions (
  id                 uuid primary key default gen_random_uuid(),
  module_id          uuid not null references modules(id) on delete cascade,
  type               text not null check (type in ('short_answer', 'mcq')),
  prompt             text not null,
  source             text not null,               -- e.g. R1-Q1, MCQ-07 (unique PER MODULE)
  choices            jsonb,                        -- MCQ only: [{id,text}], verbatim order
  correct_choice     text,                         -- MCQ only  *** reveal-only ***
  explanation        text,                         -- MCQ only  *** reveal-only ***
  choice_explanations jsonb,                       -- MCQ only: {choiceId: rationale}  *** reveal-only ***
  ideal_answer       text,                         -- short_answer  *** reveal-only ***
  rubric             text,                         --             *** NEVER sent to client ***
  topic              text,                         -- fine tag from source bank
  topic_group        text not null,                -- coarse group for stratification
  difficulty         smallint not null,            -- 1=easy 2=medium 3=medium-hard 4=hard
  inputs             text,                          -- student-facing copyable input data (coding qs)
  created_at         timestamptz not null default now()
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
  verdict         text check (verdict in ('correct', 'partial', 'incorrect')),  -- SA grade
  ai_evaluation   jsonb,                         -- SA: {verdict, feedback_markdown, ...} raw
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
  verdict           text,
  feedback_markdown text,
  model             text,
  created_at        timestamptz not null default now(),
  unique (question_id, answer_hash)
);

-- -----------------------------------------------------------------------------
-- export_responses  (one indexed read for per-student/per-module export)
--   Includes instructor-only columns; server/offline only. RLS deny-all on the
--   base tables protects it (a view cannot widen base-table access for anon).
-- -----------------------------------------------------------------------------
create or replace view export_responses as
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
  ai.verdict,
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
  join students  st on st.id = a.student_id;

-- -----------------------------------------------------------------------------
-- quiz_schedule  (DB-backed, admin-editable quiz advance schedule)
--   One row per (section, quiz). `advance_at` is the Pacific WALL-CLOCK string
--   "YYYY-MM-DDTHH:MM" (DST-safe lexicographic compare, like src/data/schedule.ts).
--   The cron advances each section to the latest quiz whose advance_at has passed.
--   If a section has no rows, the app falls back to the code SCHEDULE constant.
--   Seed values live in db/migrations/202606_quiz_schedule.sql.
-- -----------------------------------------------------------------------------
create table if not exists quiz_schedule (
  section_id  text not null references sections(id) on delete cascade,
  quiz_number int  not null,
  advance_at  text not null,                       -- Pacific wall-clock "YYYY-MM-DDTHH:MM"
  updated_at  timestamptz not null default now(),
  primary key (section_id, quiz_number)
);

-- -----------------------------------------------------------------------------
-- Row Level Security: enable everywhere, define NO policies => deny-all.
-- Service role / direct postgres connections bypass RLS by design.
-- -----------------------------------------------------------------------------
alter table modules       enable row level security;
alter table sections      enable row level security;
alter table students      enable row level security;
alter table access_codes  enable row level security;
alter table questions     enable row level security;
alter table attempts      enable row level security;
alter table attempt_items enable row level security;
alter table eval_cache    enable row level security;
alter table quiz_schedule enable row level security;
