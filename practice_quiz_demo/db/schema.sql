-- =============================================================================
-- DSO 576 Practice Quiz App — Supabase Postgres schema
-- =============================================================================
-- Security model (PRD §4):
--   * RLS is ENABLED on every table with NO policies => deny-all for anon.
--   * The app reaches data ONLY via the service-role key (server-side), which
--     bypasses RLS. The anon key is never used and never shipped to the client.
--   * Offline Python scripts connect directly via DATABASE_URL (superuser-ish
--     postgres role), which also bypasses RLS.
--
-- A "module" is one content unit (a week, a topic like `vibe-coding`, a module
-- like `module3` — anything). It is identified by a string `slug` that equals
-- the data file's prefix and is the value carried in the app URL (?module=<slug>).
-- Nothing here assumes numeric weeks or any ordering.
--
-- This file is idempotent: safe to run repeatedly.
-- =============================================================================

create extension if not exists pgcrypto;  -- for gen_random_uuid()

-- -----------------------------------------------------------------------------
-- modules  (one content unit, identified by slug = data file prefix = URL param)
-- -----------------------------------------------------------------------------
create table if not exists modules (
  id             uuid primary key default gen_random_uuid(),
  slug           text not null unique,      -- external id: data file prefix + ?module=<slug>
  label          text not null,             -- human title
  blueprint      jsonb not null,            -- array of slot objects (PRD §7)
  required_count int  not null,             -- derived = len(blueprint), validated
  app_link       text,                      -- stable deploy URL incl. ?module=<slug>
  next_slug      text,                      -- optional: module to advance to in feedback
  open_at        timestamptz,
  due_at         timestamptz,
  created_at     timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- students
-- -----------------------------------------------------------------------------
create table if not exists students (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  email      text not null unique,
  created_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- access_codes  (one code per student per module; the only student credential)
-- -----------------------------------------------------------------------------
create table if not exists access_codes (
  id         uuid primary key default gen_random_uuid(),
  student_id uuid not null references students(id) on delete cascade,
  module_id  uuid not null references modules(id) on delete cascade,
  code       text not null unique,
  created_at timestamptz not null default now(),
  unique (student_id, module_id)
);

-- -----------------------------------------------------------------------------
-- questions  (instructor-only columns flagged; never sent to the client)
-- -----------------------------------------------------------------------------
create table if not exists questions (
  id             uuid primary key default gen_random_uuid(),
  module_id      uuid not null references modules(id) on delete cascade,
  type           text not null check (type in ('short_answer', 'mcq')),
  prompt         text not null,
  source         text not null,               -- e.g. R1-Q1, R2-Q14, MCQ-07 (unique PER MODULE)
  choices        jsonb,                        -- MCQ only: [{id,text}], verbatim order
  correct_choice text,                         -- MCQ only  *** instructor-only ***
  explanation    text,                         -- MCQ only  *** instructor-only ***
  ideal_answer   text,                         -- short_answer  *** instructor-only ***
  rubric         text,                         --             *** instructor-only ***
  topic          text,                         -- fine tag from source bank
  topic_group    text not null,                -- coarse group for stratification
  difficulty     smallint not null,            -- 1=easy 2=medium 3=medium-hard 4=hard
  inputs         text,                          -- student-facing copyable input data (coding qs)
  created_at     timestamptz not null default now()
);

-- `source` is unique PER MODULE, not globally: the same bank question (e.g.
-- R2-Q14) can be reused across modules. This is the conflict target the seed
-- upserts on.
create unique index if not exists questions_module_source_uniq
  on questions (module_id, source);

create index if not exists questions_stratum_idx
  on questions (module_id, type, topic_group, difficulty);

-- -----------------------------------------------------------------------------
-- attempts  (exactly one per access code)
-- -----------------------------------------------------------------------------
create table if not exists attempts (
  id             uuid primary key default gen_random_uuid(),
  access_code_id uuid not null unique references access_codes(id) on delete cascade,
  started_at     timestamptz not null default now(),
  submitted_at   timestamptz,
  is_submitted   boolean not null default false
);

-- -----------------------------------------------------------------------------
-- attempt_questions  (the student's persisted set; source of stability)
-- -----------------------------------------------------------------------------
create table if not exists attempt_questions (
  id          uuid primary key default gen_random_uuid(),
  attempt_id  uuid not null references attempts(id) on delete cascade,
  question_id uuid not null references questions(id) on delete cascade,
  slot_index  smallint,                  -- blueprint slot for graded rows; null = practice
  order_index smallint not null,         -- display order within its phase
  is_practice boolean not null default false,
  unique (attempt_id, question_id)
);

create index if not exists attempt_questions_attempt_idx
  on attempt_questions (attempt_id);

-- A graded slot is unique within an attempt: two concurrent stratified
-- selections can't both persist a graded set (the second atomic batch insert
-- fails on this index). Partial so practice-more rows (slot_index null) are
-- exempt. (PRD §7 — persistence is the source of stability.)
create unique index if not exists attempt_questions_slot_uniq
  on attempt_questions (attempt_id, slot_index)
  where slot_index is not null;

-- -----------------------------------------------------------------------------
-- responses  (upserted on autosave; one row per (attempt, question))
-- -----------------------------------------------------------------------------
create table if not exists responses (
  id              uuid primary key default gen_random_uuid(),
  attempt_id      uuid not null references attempts(id) on delete cascade,
  question_id     uuid not null references questions(id) on delete cascade,
  answer_text     text,                  -- short_answer (else null)
  selected_choice text,                  -- mcq choice id (else null)
  is_practice     boolean not null default false,
  updated_at      timestamptz not null default now(),
  unique (attempt_id, question_id)
);

create index if not exists responses_attempt_idx
  on responses (attempt_id);

-- -----------------------------------------------------------------------------
-- Row Level Security: enable everywhere, define NO policies => deny-all.
-- Service role / direct postgres connections bypass RLS by design.
-- -----------------------------------------------------------------------------
-- (We ENABLE but do NOT FORCE: BYPASSRLS roles — service_role and the postgres
--  owner the scripts use — must still reach data; only the anon/authenticated
--  keys, which have no policy, are denied. FORCE would also lock out the owner.)
alter table modules           enable row level security;
alter table students          enable row level security;
alter table access_codes      enable row level security;
alter table questions         enable row level security;
alter table attempts          enable row level security;
alter table attempt_questions enable row level security;
alter table responses         enable row level security;
