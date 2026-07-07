-- =============================================================================
-- 202610_consolidation.sql — CUMULATIVE record of all consolidation DB changes
-- (development/shared/CONSOLIDATION_PLAN.md). Each phase appends its piece and
-- applies it at the START of the phase that needs it. Every new table enables
-- RLS in the same transaction. Down-migration: 202610_consolidation_down.sql.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- PHASE 3 PIECE (written 2026-07-06) -- APPLIED to live 2026-07-06
-- In-class area:
--   1. icw_sessions.section_id gains its FK (was a cross-app HTTP boundary).
--   2. quiz_schedule.instructor_id gains its FK.
--   3. icw_submissions REBUILT: identity is now student_id (uuid FK → students)
--      instead of the legacy name/identity_key text columns. Drop+recreate;
--      the 2 test rows are accepted losses (pre-approved, test data only).
-- -----------------------------------------------------------------------------
begin;

alter table icw_sessions
  add constraint icw_sessions_section_id_fkey
  foreign key (section_id) references sections(id);

alter table quiz_schedule
  add constraint quiz_schedule_instructor_id_fkey
  foreign key (instructor_id) references instructors(id);

drop table if exists icw_submissions;

create table icw_submissions (
  id           uuid primary key default gen_random_uuid(),
  session_id   uuid not null references icw_sessions(id) on delete cascade,
  student_id   uuid not null references students(id) on delete cascade,
  responses    jsonb not null default '{}'::jsonb,   -- { fieldId: text-or-choiceId }
  submitted_at timestamptz,                          -- set on final submit / auto-finalize on close
  updated_at   timestamptz not null default now(),
  created_at   timestamptz not null default now(),
  unique (session_id, student_id)                    -- upsert key; covers `where session_id=?`
);

alter table icw_submissions enable row level security;

commit;

-- -----------------------------------------------------------------------------
-- PHASE 5 PIECE: homework weeks + per-section calendar (plan §5b)
-- -- APPLIED to live 2026-07-06
-- -----------------------------------------------------------------------------
begin;

-- UI-owned (rows auto-created by ensureDefaultWeeks, edited in the admin UI;
-- deliberately NOT seeded from CSV).
create table hw_weeks (
  section_id      text not null references sections(id) on delete cascade,
  quiz_number     int  not null,               -- homework week = quiz number
  repo_prefix     text not null,               -- "01-onboarding", "02", "03"…
  template_repo   text,                        -- NULL = manual/CLI week
  instructions_md text not null default '',
  due_items       jsonb not null default '[]'::jsonb,
  updated_at      timestamptz not null default now(),
  primary key (section_id, quiz_number)
);
alter table hw_weeks enable row level security;

-- Seeded from data/calendar.csv (source: build_syllabi.py SECTIONS). Keyed on
-- sort_order, NOT session number — the syllabus has "—" (no class) and "Final"
-- rows. Per-section forever (sections can diverge).
create table calendar_sessions (
  section_id    text not null references sections(id) on delete cascade,
  sort_order    int  not null,                 -- 1-based position in the section's calendar
  session_label text not null,                 -- "1".."28", "—", "Final"
  date_text     text not null,                 -- display string, year-less ("Mon 8/24", "Dec 9–16")
  unit          text not null default '',      -- display label ("Unit I: Envision & Read"); "—" on holiday/final rows
  note          text not null default '',      -- "Quiz 3 · Project: Vision due"
  primary key (section_id, sort_order)
);
alter table calendar_sessions enable row level security;

commit;

-- -----------------------------------------------------------------------------
-- PHASE 6 PIECE: student profiles + check-ins (plan §5b)
-- -- APPLIED to live 2026-07-06
-- -----------------------------------------------------------------------------
begin;

-- /me + instructor dossier. No questions field (students email instead), no photos.
create table student_profiles (
  student_id     uuid primary key references students(id) on delete cascade,
  preferred_name text not null default '',
  background     text not null default '',
  interests      text not null default '',
  goals          text not null default '',
  anything_else  text not null default '',    -- "Anything else you'd like your instructor to know?"
  updated_at     timestamptz not null default now()
);
alter table student_profiles enable row level security;

-- Timestamped history (never overwritten). Nudged after the homework set
-- completes and on /hw when the last check-in is > 7 days old.
create table student_checkins (
  id         uuid primary key default gen_random_uuid(),
  student_id uuid not null references students(id) on delete cascade,
  status     text not null check (status in ('going_well','getting_by','struggling')),
  message    text,
  created_at timestamptz not null default now()
);
create index student_checkins_student_idx on student_checkins (student_id, created_at desc);
create index student_checkins_recent_idx  on student_checkins (created_at desc);
alter table student_checkins enable row level security;

commit;

-- -----------------------------------------------------------------------------
-- PREVIEW MODE PIECE (written 2026-07-07; development/shared/PREVIEW_MODE_PLAN.md)
-- -- APPLIED to live 2026-07-07
-- Per-instructor preview students replace the debug section + its 13 students.
--
-- DEVIATION from the plan doc (deliberate, approved): instead of a bare
-- `is_preview boolean`, ONE column `preview_owner text unique references
-- instructors(id)` — NULL for everyone, 'ps'/'ya' on the two preview rows.
-- Rationale: an unambiguous scope→row lookup (the owner IS the key; no
-- name-convention fragility, no "which preview row is mine" scan), and the
-- unique constraint makes "one preview student per instructor" a DB invariant.
-- Code derives is_preview = (preview_owner IS NOT NULL).
-- -----------------------------------------------------------------------------
begin;

alter table students
  add column preview_owner text unique references instructors(id);

-- The two persistent preview students. NULL email → non-provisionable by
-- construction (core/github refuses); NULL section until the instructor picks
-- one in the admin Preview control. Access codes are minted lazily by
-- ensurePersonalCode on first "Start preview".
insert into students (name, email, section_id, preview_owner)
values ('Peng (preview)',    null, null, 'ps'),
       ('Yeganeh (preview)', null, null, 'ya');

-- Retire the debug world (plan: the 13 DEBUG-01..13 students + the 'debug'
-- section; the §5c KEEP verdict on seed_debug_codes.py is superseded).
-- Students first (cascades clean access_codes / attempts / attempt_items /
-- icw_submissions / student_profiles / student_checkins), then the section row.
delete from students where section_id = 'debug';
delete from sections where id = 'debug';

commit;
