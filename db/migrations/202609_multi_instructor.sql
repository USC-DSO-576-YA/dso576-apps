-- =============================================================================
-- Multi-instructor migration  (DSO 576)  — shared DB foundation (Phase 1)
-- =============================================================================
-- Evolves the single-instructor (Peng Shi) data model to a multi-instructor one
-- so Yegane Ali Mohammadi can run her own sections alongside Peng's, sharing one
-- Supabase project. See development/shared/MIGRATION_PLAN.md §1, §2, §4, §8 step 1.
--
-- Security model (unchanged): RLS ENABLED on every table with NO policies =>
-- deny-all for anon/authenticated. Service-role / direct postgres bypass RLS.
--
-- Ordering is FK-safe (§8 step 1): instructors must exist before any section
-- references them. This file is IDEMPOTENT — safe to run repeatedly, and a full
-- migration replay stays valid (the legacy 202606_quiz_schedule.sql seed is
-- neutralized to a guarded no-op; see its header).
--
-- IMPORTANT: identity/attribute values (email, section_number, meeting_time,
-- quiz dates) are the CHECKED-IN DATA FILES' responsibility (data/instructors.json,
-- data/sections.json, data/quiz_schedule.csv) synced by scripts/seed_core.py. The
-- seeds below document the row SHAPE and give a working first-run baseline; the
-- data files are the live source of truth. Nobody hand-edits the DB. (§4, D4)
-- =============================================================================

begin;

create extension if not exists pgcrypto;  -- gen_random_uuid()

-- -----------------------------------------------------------------------------
-- (i) instructors  (owned by quiz app; §2.1)
-- -----------------------------------------------------------------------------
create table if not exists instructors (
  id          text primary key,             -- 'ps' | 'ya'
  name        text not null,
  email       text,
  github_org  text not null,                -- 'USC-DSO-576-PS' | 'USC-DSO-576-YA'
  sort_order  int  not null default 0,
  created_at  timestamptz not null default now()
);

alter table instructors enable row level security;  -- deny-all; service role bypasses

-- Seed ps/ya. do-update-set the MUTABLE attribute columns only (leave id) so a
-- later data-file correction genuinely backfills on re-sync rather than no-op'ing
-- (O2). The live source is data/instructors.json via seed_core.py.
insert into instructors (id, name, email, github_org, sort_order) values
  ('ps', 'Peng Shi',             'pengshi@usc.edu',  'USC-DSO-576-PS', 0),
  ('ya', 'Yegane Ali Mohammadi', 'yalimoha@usc.edu', 'USC-DSO-576-YA', 1)
on conflict (id) do update set
  name       = excluded.name,
  email      = excluded.email,
  github_org = excluded.github_org,
  sort_order = excluded.sort_order;

-- -----------------------------------------------------------------------------
-- (ii) sections: first-class instructor + meeting attributes (§2.2)
-- -----------------------------------------------------------------------------
alter table sections add column if not exists instructor_id   text references instructors(id);
alter table sections add column if not exists meeting_days    text;   -- 'mon_wed' | 'tue_thu' — keys quiz_schedule with instructor_id
alter table sections add column if not exists meeting_time    text;   -- 'HH:MM' Pacific class start
alter table sections add column if not exists section_number  text;   -- USC section number (e.g. '16314')
alter table sections add column if not exists enrollment_open boolean not null default true;  -- §3.1b gate; live-toggled per section

-- Backfill Peng's existing sections. ids stay 'mon_wed'/'tue_thu' (grandfathered).
update sections set instructor_id='ps', meeting_days='mon_wed', meeting_time='12:30', section_number='16314' where id='mon_wed';
update sections set instructor_id='ps', meeting_days='tue_thu', meeting_time='09:30', section_number='16313' where id='tue_thu';

-- Yegane's three sections. ids are opaque surrogates (§1); day/time live in the
-- columns, NOT baked into the id or label. do-update, not do-nothing, so a later
-- section_number/label correction re-applies (§2.1). enrollment_open is the ONE
-- exception: it is RUNTIME state (live-toggled by admin), so it is set only on
-- INSERT (default true) and NOT in the do-update-set — a re-sync must never
-- silently reopen a section an instructor closed (§2.2).
insert into sections (id, label, is_real, instructor_id, meeting_days, meeting_time, section_number) values
  ('ya_a', 'Yegane — Section A', true, 'ya', 'mon_wed', '11:00', '16315'),
  ('ya_b', 'Yegane — Section B', true, 'ya', 'mon_wed', '12:30', '16316'),
  ('ya_c', 'Yegane — Section C', true, 'ya', 'mon_wed', '14:00', '16317')
on conflict (id) do update set
  label          = excluded.label,
  is_real        = excluded.is_real,
  instructor_id  = excluded.instructor_id,
  meeting_days   = excluded.meeting_days,
  meeting_time   = excluded.meeting_time,
  section_number = excluded.section_number;
-- (enrollment_open intentionally omitted from the do-update-set above.)

-- -----------------------------------------------------------------------------
-- (iii) Re-key quiz_schedule per (instructor_id, meeting_days), date-only (§2.3)
--   Replaces BOTH the v1 per-section (section_id, quiz_number, advance_at) shape
--   AND any v4 quiz_calendar table — drop both entirely. advance_at is DERIVED at
--   read time as quiz_date @ section.meeting_time, never stored.
--
--   Idempotency: only drop the OLD quiz_schedule if it still carries the legacy
--   `advance_at` column, so a re-run against the already-re-keyed table does NOT
--   drop live data. quiz_calendar is never part of the new shape -> always safe.
-- -----------------------------------------------------------------------------
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_name = 'quiz_schedule' and column_name = 'advance_at'
  ) then
    drop table quiz_schedule cascade;
  end if;
end $$;

drop table if exists quiz_calendar cascade;

create table if not exists quiz_schedule (
  instructor_id text not null,
  meeting_days  text not null,   -- 'mon_wed' | 'tue_thu'
  quiz_number   int  not null,
  quiz_date     date not null,   -- date the quiz goes live; time computed @ section.meeting_time
  primary key (instructor_id, meeting_days, quiz_number)
);

alter table quiz_schedule enable row level security;  -- deny-all; service role bypasses
-- Rows are seeded from data/quiz_schedule.csv by scripts/seed_core.py (all 39:
-- (ps,mon_wed) 13 + (ps,tue_thu) 13 + (ya,mon_wed) 13). Not seeded here.

-- -----------------------------------------------------------------------------
-- (iv) cron_health + quiz_change_log  (observability + paper trail; §5)
-- -----------------------------------------------------------------------------
create table if not exists cron_health (
  name            text primary key,      -- e.g. 'advance-sections'
  last_success_at timestamptz,
  last_status     text,                  -- 'ok' | 'error'
  detail          text                   -- last changed-count / error message
);

alter table cron_health enable row level security;  -- deny-all; service role bypasses

create table if not exists quiz_change_log (
  id          uuid primary key default gen_random_uuid(),
  section_id  text,
  from_quiz   int,
  to_quiz     int,
  "trigger"   text,                      -- 'cron' | 'manual' | 'sync' (quoted: TRIGGER is reserved)
  actor       text,                      -- cron name or admin scope ('all'|'ya'|'ps')
  created_at  timestamptz default now()
);

alter table quiz_change_log enable row level security;  -- deny-all; service role bypasses

-- -----------------------------------------------------------------------------
-- (v) students.on_roster  (roster-absent flag for Phase-2 reconciliation; §4/E4)
-- -----------------------------------------------------------------------------
alter table students add column if not exists on_roster boolean not null default true;

-- -----------------------------------------------------------------------------
-- (vi) Security hardening: make the export view run with the invoker's rights so
--   it cannot widen base-table access (§8 step 1 vi). Postgres 15+ / Supabase.
-- -----------------------------------------------------------------------------
alter view export_responses set (security_invoker = on);

commit;
