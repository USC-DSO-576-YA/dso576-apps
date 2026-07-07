-- Down-migration for 202610_consolidation.sql. Restores the PRE-consolidation
-- shapes (data in rebuilt tables is NOT restored — accepted, test data only).
-- Apply pieces in reverse order of the up-migration.

-- ----------------------------------------------------------------------------
-- PREVIEW MODE PIECE (down) — the LAST up piece, so revert it FIRST.
-- Deletes the two preview students (cascades clean their access_codes /
-- attempts / attempt_items / icw_submissions / profiles / check-ins) and drops
-- the column (its unique constraint + FK go with it). The 'debug' section and
-- its 13 DEBUG-01..13 students are NOT restored — test data, accepted loss
-- (recreate, if ever needed, from git history: data/sections.json's debug
-- entry + scripts/seed_debug_codes.py, both removed with the up piece).
-- ----------------------------------------------------------------------------
begin;

delete from students where preview_owner is not null;

alter table students drop column if exists preview_owner;

commit;

-- ----------------------------------------------------------------------------
-- PHASE 3 PIECE (down)
-- ----------------------------------------------------------------------------
begin;

drop table if exists icw_submissions;

-- Legacy shape (see git history of db/schema.sql for column commentary).
create table icw_submissions (
  id            uuid primary key default gen_random_uuid(),
  session_id    uuid not null references icw_sessions(id) on delete cascade,
  student_name  text not null,
  name_key      text not null,
  identity_key  text not null,
  student_id    text,
  email         text,
  responses     jsonb not null default '{}'::jsonb,
  submitted_at  timestamptz,
  updated_at    timestamptz not null default now(),
  created_at    timestamptz not null default now(),
  cohort        text,
  unique (session_id, identity_key)
);

alter table icw_submissions enable row level security;

alter table icw_sessions drop constraint if exists icw_sessions_section_id_fkey;
alter table quiz_schedule drop constraint if exists quiz_schedule_instructor_id_fkey;

commit;

-- ----------------------------------------------------------------------------
-- PHASE 5 + 6 PIECES (down)
-- ----------------------------------------------------------------------------
begin;
drop table if exists student_checkins;
drop table if exists student_profiles;
drop table if exists calendar_sessions;
drop table if exists hw_weeks;
commit;
