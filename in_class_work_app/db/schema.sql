-- =============================================================================
-- DSO 576 In-Class Work App — Supabase Postgres schema
-- =============================================================================
-- Shares the SAME Supabase project as practice_quiz_demo. All tables here are
-- prefixed `icw_` so they never collide with the quiz app's tables; the prefix
-- is the isolation boundary between the two apps.
--
-- Security model (mirrors the quiz app):
--   * RLS is ENABLED on every table with NO policies => deny-all for anon.
--   * The app reaches data ONLY via the service-role key (server-side), which
--     bypasses RLS. The anon key is never used and never shipped to the client.
--
-- This file is idempotent: safe to run repeatedly in the Supabase SQL editor.
-- =============================================================================

create extension if not exists pgcrypto;  -- for gen_random_uuid()

-- -----------------------------------------------------------------------------
-- icw_questions  (the editable question bank, managed in the admin UI)
-- -----------------------------------------------------------------------------
-- `fields` is the unified field model (jsonb array). Each field is one of:
--   text: { id, type:"text", label, required }
--   mcq:  { id, type:"mcq", label, required, choices:[{id,text}], correct_choice }
-- `correct_choice` is INSTRUCTOR-ONLY and is stripped before any client payload.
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
-- -----------------------------------------------------------------------------
-- The question's content is SNAPSHOT here at open time so grading stays stable
-- even if the source question is later edited or archived. No FK to
-- icw_questions (snapshot decouples them).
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
  created_at      timestamptz not null default now()
);

-- At most ONE open session at a time (close_at NULL). A racing double-open fails
-- cleanly on this partial unique index (handled in the open route).
create unique index if not exists icw_one_live
  on icw_sessions ((true)) where closed_at is null;

-- Fast "most-recent / live" lookup.
create index if not exists icw_sessions_opened_at_idx
  on icw_sessions (opened_at desc);

-- -----------------------------------------------------------------------------
-- icw_submissions  (one row per student per session, revisable while live)
-- -----------------------------------------------------------------------------
create table if not exists icw_submissions (
  id            uuid primary key default gen_random_uuid(),
  session_id    uuid not null references icw_sessions(id) on delete cascade,
  student_name  text not null,                  -- canonical roster name, or as typed
  name_key      text not null,                  -- normalized (NFKD + collapsed ws + lowercase)
  identity_key  text not null,                  -- roster student_id when matched, else name_key
  student_id    text,                           -- from roster when matched
  email         text,                           -- from roster when matched, else self-entered
  cohort        text,                           -- section label for self-added (off-roster) students
  responses     jsonb not null default '{}'::jsonb,  -- { fieldId: text-or-choiceId }
  submitted_at  timestamptz,                    -- set on final submit / auto-finalize on close
  updated_at    timestamptz not null default now(),
  created_at    timestamptz not null default now(),
  unique (session_id, identity_key)             -- upsert key; covers `where session_id=?`
);

-- Migration for already-deployed databases (the create-table above is a no-op
-- once the table exists, so add newer columns explicitly + idempotently).
alter table icw_submissions add column if not exists cohort text;

-- -----------------------------------------------------------------------------
-- RLS: enable on every table, define NO policies => deny-all for anon/auth keys.
-- The service-role key (server-side only) bypasses RLS.
-- -----------------------------------------------------------------------------
alter table icw_questions   enable row level security;
alter table icw_sessions    enable row level security;
alter table icw_submissions enable row level security;
