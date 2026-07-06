-- =============================================================================
-- 202610_consolidation.sql — CUMULATIVE record of all consolidation DB changes
-- (development/shared/CONSOLIDATION_PLAN.md). Each phase appends its piece and
-- applies it at the START of the phase that needs it. Every new table enables
-- RLS in the same transaction. Down-migration: 202610_consolidation_down.sql.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- PHASE 3 PIECE (applied 2026-07-06): in-class area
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
