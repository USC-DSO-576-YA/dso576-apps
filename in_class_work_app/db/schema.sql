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
  section_id      text,                         -- the section this run belongs to (backfilled + NOT NULL below)
  label           text,                         -- optional instructor note
  opened_at       timestamptz not null default now(),
  closes_at       timestamptz not null,         -- opened_at + minutes
  closed_at       timestamptz,                  -- set on manual early close (or when a newer Q opens)
  created_at      timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- Multi-instructor: sessions are scoped to a SECTION (§2.4 of the migration
-- plan). A student resolves to a real `section_id` via their access code (the
-- quiz app owns `sections`/`access_codes`; this app reads them over HTTP, never
-- by table). One live question PER SECTION, not one globally.
-- -----------------------------------------------------------------------------
-- 1. Close any pre-existing open row BEFORE adding the column, so no orphan with
--    a NULL section_id survives the swap to section-scoped logic. Guarded to run
--    ONLY on the pre-migration DB (before section_id exists) so re-running this
--    file never closes a currently-live section.
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_name = 'icw_sessions' and column_name = 'section_id'
  ) then
    update icw_sessions set closed_at = now() where closed_at is null;
  end if;
end $$;

-- 2. Add the column. NOT NULL is enforced going forward; backfill existing rows
--    to the shared sentinel section ('debug') so the constraint can be added
--    without a column default.
alter table icw_sessions add column if not exists section_id text;  -- references sections(id) (cross-app; no FK)
update icw_sessions set section_id = 'debug' where section_id is null;
alter table icw_sessions alter column section_id set not null;

-- 3. One live question PER SECTION. Replaces the old global `icw_one_live`.
--    section_id is NOT NULL, so the partial-unique index has no NULL hole
--    (Postgres treats NULLs as distinct, which would break the one-live
--    guarantee for ad-hoc/blank opens if the column were nullable).
drop index if exists icw_one_live;
create unique index if not exists icw_one_live_per_section
  on icw_sessions (section_id) where closed_at is null;

-- Fast "most-recent / live" lookup (per-section scans filter on section_id).
create index if not exists icw_sessions_opened_at_idx
  on icw_sessions (opened_at desc);
create index if not exists icw_sessions_section_idx
  on icw_sessions (section_id, opened_at desc);

-- -----------------------------------------------------------------------------
-- icw_submissions  (one row per student per session, revisable while live)
-- -----------------------------------------------------------------------------
create table if not exists icw_submissions (
  id            uuid primary key default gen_random_uuid(),
  session_id    uuid not null references icw_sessions(id) on delete cascade,
  -- Identity is now the authenticated ACCESS CODE (§3.3), not a typed name. The
  -- legacy name columns are kept (additive) but repurposed:
  student_name  text not null,                  -- student_id (best human handle available)
  name_key      text not null,                  -- = access_code_id (legacy column; no longer a name hash)
  identity_key  text not null,                  -- = access_code_id — the upsert key (one row per student/session)
  student_id    text,                           -- resolved from the access code (joins to the quiz app roster)
  email         text,                           -- unused now (access codes carry no email here)
  cohort        text,                           -- section display label (Mon/Wed 11:00am), backfilled at submit (§2.4)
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
