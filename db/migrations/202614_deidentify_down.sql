-- =============================================================================
-- 202614_deidentify_down.sql — revert the de-identification cutover shapes.
-- DEV-SAFETY ONLY (plan §3.10): restores the PRE-202614 table/column shapes so
-- old code can run against a dev DB, but
--   * identity columns come back NULLABLE (there is no identity data to
--     restore, and none should be re-entered — the point of the cutover);
--     students.name is backfilled from handle so old UI doesn't break;
--   * rows wiped by the up-migration are NOT restored (clean rebuild — the
--     up-migration deleted debug data with Peng's authorization);
--   * the two preview access codes stay 12 chars (old code accepts any
--     stored string);
--   * hw_weeks.repo_prefix comes back with a '' default (was NOT NULL with
--     no default; its per-row values are unrecoverable).
-- =============================================================================

begin;

drop view if exists export_responses;

-- 13'. hw_weeks.
alter table hw_weeks rename column clone_repo to template_repo;
alter table hw_weeks add column repo_prefix text not null default '';

-- 12'. icw_sessions.
alter table icw_sessions drop column is_warmup;

-- 11'. sections.
alter table sections add column enrollment_open boolean not null default true;

-- 10'. account_checkins -> student_checkins (old shape).
drop table account_checkins;
create table student_checkins (
  id         uuid primary key default gen_random_uuid(),
  student_id uuid not null references accounts(id) on delete cascade,
  status     text not null check (status in ('going_well','getting_by','struggling')),
  message    text,
  created_at timestamptz not null default now()
);
create index student_checkins_student_idx
  on student_checkins (student_id, created_at desc);
create index student_checkins_recent_idx
  on student_checkins (created_at desc);
alter table student_checkins enable row level security;

-- 9'. icw_submissions (old shape).
drop table icw_submissions;
create table icw_submissions (
  id           uuid primary key default gen_random_uuid(),
  session_id   uuid not null references icw_sessions(id) on delete cascade,
  student_id   uuid not null references accounts(id) on delete cascade,
  responses    jsonb not null default '{}'::jsonb,
  submitted_at timestamptz,
  updated_at   timestamptz not null default now(),
  created_at   timestamptz not null default now(),
  unique (session_id, student_id)
);
alter table icw_submissions enable row level security;

-- 8'. eval_cache.
alter table eval_cache add column created_at timestamptz not null default now();

-- 7'. attempt_items.
alter table attempt_items drop column committed_on;
alter table attempt_items add column committed_at    timestamptz;
alter table attempt_items add column updated_at      timestamptz not null default now();
alter table attempt_items add column ai_evaluated_at timestamptz;

-- 6'. attempts.
alter table attempts rename column account_id to student_id;
alter table attempts rename constraint attempts_account_id_fkey
  to attempts_student_id_fkey;
alter table attempts rename constraint attempts_account_id_module_id_key
  to attempts_student_id_module_id_key;
alter table attempts add column started_at timestamptz not null default now();

-- 5'. access_codes.
alter table access_codes rename column account_id to student_id;
alter table access_codes rename constraint access_codes_account_id_fkey
  to access_codes_student_id_fkey;
alter table access_codes rename constraint access_codes_account_id_key
  to access_codes_student_id_key;
alter table access_codes add column created_at timestamptz not null default now();

-- 4'. accounts -> students. Identity columns NULLABLE; name backfilled from
--     handle so old UIs render something.
alter table accounts add column name text;
update accounts set name = handle;
alter table accounts add column email text unique;
alter table accounts add column github_username text;
alter table accounts add column created_at timestamptz not null default now();
alter table accounts add column on_roster boolean not null default true;

alter table accounts drop column first_login_on;
alter table accounts drop column created_on;
alter table accounts drop column instructor_note;
alter table accounts drop column handle;   -- accounts_handle_key drops with it

alter table accounts rename constraint accounts_pkey to students_pkey;
alter table accounts rename constraint accounts_section_id_fkey
  to students_section_id_fkey;
alter table accounts rename constraint accounts_pinned_module_id_fkey
  to students_pinned_module_id_fkey;
alter table accounts rename constraint accounts_preview_owner_key
  to students_preview_owner_key;
alter table accounts rename constraint accounts_preview_owner_fkey
  to students_preview_owner_fkey;
alter index accounts_section_idx rename to students_section_idx;
alter table accounts rename to students;

create unique index students_github_idx
  on students (lower(github_username))
  where github_username is not null;

-- 3'. student_profiles + cw_repos (old shapes, empty).
create table student_profiles (
  student_id     uuid primary key references students(id) on delete cascade,
  preferred_name text not null default '',
  background     text not null default '',
  interests      text not null default '',
  goals          text not null default '',
  anything_else  text not null default '',
  updated_at     timestamptz not null default now()
);
alter table student_profiles enable row level security;

create table cw_repos (
  id              uuid primary key default gen_random_uuid(),
  student_id      uuid not null references students(id) on delete cascade,
  kind            text not null default '01-onboard',
  repo_full_name  text not null,
  repo_url        text not null,
  github_username text not null,
  status          text not null default 'pending',
  error           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  org             text,
  unique (student_id, kind)
);
create index cw_repos_status_idx on cw_repos (kind, status);
alter table cw_repos enable row level security;

-- 1'. export_responses (pre-202614 definition; name/email now nullable).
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
  q.route,
  q.title,
  q.prompt,
  q.parts,
  ai.answers,
  ai.part_correct,
  ai.is_committed,
  ai.committed_at,
  ai.is_correct,
  ai.ai_evaluation,
  ai.ai_model,
  -- instructor-only (offline pipeline only; never selected by student routes):
  q.answer_key,
  q.rubric
from attempt_items ai
  join attempts  a  on a.id = ai.attempt_id
  join questions q  on q.id = ai.question_id
  join modules   m  on m.id = a.module_id
  join students  st on st.id = a.student_id
where st.preview_owner is null;

commit;
