-- DSO-576 Setup site — database changes.
-- Run once in the SHARED Supabase project (SQL editor) — the same project the
-- practice-quiz and in-class-work apps use. Safe to re-run (idempotent).
--
-- This site reuses the practice-quiz `students` table (name / email / section)
-- and adds a github_username column, plus a `cw_repos` table that records the
-- per-student repos this site provisions. One unified roster you can join for
-- all future per-quiz repos.

-- 1) Add github_username to the shared roster ---------------------------------
alter table students add column if not exists github_username text;

-- Case-insensitive uniqueness (one GitHub account per roster), nulls allowed.
create unique index if not exists students_github_idx
  on students (lower(github_username))
  where github_username is not null;

-- 2) Per-student provisioned repos -------------------------------------------
create table if not exists cw_repos (
  id              uuid primary key default gen_random_uuid(),
  student_id      uuid not null references students(id) on delete cascade,
  kind            text not null default '01-onboarding',  -- repo kind (future: quiz-NN)
  repo_full_name  text not null,                          -- pengshi-usc/dso576-01-onboarding-<user>
  repo_url        text not null,
  github_username text not null,
  status          text not null default 'pending',        -- pending | invited | error
  error           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (student_id, kind)
);
create index if not exists cw_repos_status_idx on cw_repos (kind, status);

-- Per-instructor provisioning org (§2.5): resolved at provision time from
-- student → section → instructor → github_org ('USC-DSO-576-PS' | 'USC-DSO-576-YA').
-- Recorded here for auditing which org each repo landed in.
alter table cw_repos add column if not exists org text;

-- 3) RLS: deny-all (the apps use the service-role key, which bypasses RLS) -----
alter table cw_repos enable row level security;
-- No policies = no anon/auth access. Matches the other course tables.
