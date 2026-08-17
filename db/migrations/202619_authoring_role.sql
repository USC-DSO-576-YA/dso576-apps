-- =============================================================================
-- 202619_authoring_role.sql — scoped Postgres role for co-instructor authoring.
--
-- Why: a co-instructor must be able to push their OWN practice-quiz banks and
-- homework straight to this database from their own machine, WITHOUT write
-- access to the dso576-apps repo and WITHOUT the `postgres` credential (which
-- is BYPASSRLS and reads every student's access code). This creates the
-- narrowest role that can run scripts/seed_questions.py + seed_homework.py for
-- exactly one instructor's content, plus read that instructor's OWN sections'
-- results for offline grading.
--
-- ---------------------------------------------------------------------------
-- THE SHAPE: a group role + one login role per author
-- ---------------------------------------------------------------------------
--   authors            group role (NOLOGIN). Holds every GRANT and is the
--                      target of every POLICY.
--   author_<id>        one LOGIN role per authoring instructor, IN ROLE authors.
--                      The instructor id is DERIVED FROM THE ROLE NAME by
--                      authoring_instructor_id(), so the policy set is written
--                      once and adding an author is a single CREATE ROLE.
--
-- Adding an author later (e.g. Peng):
--   create role author_ps login password '...' in role authors;
-- Nothing else — the policies already scope them to instructor_id 'ps'.
--
-- ---------------------------------------------------------------------------
-- WHY THIS IS SAFE
-- ---------------------------------------------------------------------------
-- * NOBYPASSRLS + not superuser + owns no tables, so RLS genuinely confines it
--   (a table OWNER would bypass RLS unless FORCE ROW LEVEL SECURITY; `authors`
--   owns nothing).
-- * Every policy is `TO authors`. The repo's security model — RLS enabled with
--   NO policies => deny-all for anon/authenticated (db/schema.sql §6) — is
--   PRESERVED: a policy targeted at a specific role grants nothing to any other
--   role. check_rls.py asserts this (no policy may target public/anon/
--   authenticated), so a future policy cannot quietly widen the app's surface.
-- * NO grant on `access_codes`. The secret login codes are unreachable by this
--   role, full stop. (The dead ac.code join in pull_responses.py was removed in
--   the same change — it was selected and never read.)
-- * attempt_items carries a COLUMN-LEVEL update grant (part_correct,
--   is_correct) — the seeder's deterministic re-grade — so an author can fix
--   grades on their OWN questions but can never rewrite a student's `answers`.
-- * No DELETE anywhere on `questions`: the repo invariant is that questions are
--   RETIRED, never deleted (a delete cascades to attempt_items and destroys
--   history). The grant makes that structural, not just a convention.
--
-- De-identification posture: unchanged. This adds no columns and no tables. The
-- role can read its OWN sections' pseudonymous rows (handle-keyed, as the app's
-- admin console already shows that instructor) and nothing about anyone else's.
-- check_rls.py + check_deident.py after.
--
-- The PASSWORD is deliberately NOT set here: `author_ya` is created NOLOGIN so
-- this file is safe to commit. Enabling login is a separate operator step
-- (docs/AUTHORING_HANDOFF.md §3):
--   alter role author_ya login password '<generated>';
-- The author then rotates it themselves — an ordinary role may change its own
-- password — so ultimately nobody else holds it:
--   alter role author_ya password '<their own>';
-- NOTE: custom-role passwords are NOT included in Supabase dumps/backups; after
-- a project restore this must be re-set or the author silently cannot log in.
--
-- applied: 2026-08-17 (prod, via psql; verified end-to-end by
--   scripts/check_authoring_role.py)
-- =============================================================================

begin;

-- ---------------------------------------------------------------------------
-- Roles
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'authors') then
    create role authors nologin nobypassrls;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'author_ya') then
    -- NOLOGIN until an operator sets the password (see the header).
    create role author_ya nologin nobypassrls in role authors;
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Which instructor is the connected author? Derived from the role name, so the
-- policies below are written ONCE for all authors.
--   author_ya -> 'ya';  anything else (postgres, service_role, anon) -> NULL.
-- A NULL result makes every policy predicate below false, so this function can
-- never widen access for a non-author role.
-- SECURITY INVOKER (default) on purpose: it must see the CALLER's identity.
-- ---------------------------------------------------------------------------
create or replace function authoring_instructor_id() returns text
  language sql
  stable
  set search_path = pg_catalog
as $$
  select nullif(substring(current_user::text from '^author_(.+)$'), '')
$$;

comment on function authoring_instructor_id() is
  'The instructors.id an author_<id> login may act for; NULL for every other role. Drives the TO authors RLS policies (202619).';

revoke all on function authoring_instructor_id() from public;
grant execute on function authoring_instructor_id() to authors;

-- ---------------------------------------------------------------------------
-- Grants (schema + tables). Least privilege: no DELETE except eval_cache
-- (which is a pure cache), and attempt_items is column-limited.
-- ---------------------------------------------------------------------------
grant usage on schema public to authors;

-- content the author OWNS and writes
grant select, insert, update on modules   to authors;
grant select, insert, update on questions to authors;   -- never DELETE (retire instead)
grant select, insert, update on hw_weeks  to authors;

-- cache the seeder invalidates for its own questions
grant select, delete on eval_cache to authors;

-- the seeder's deterministic re-grade: ONLY these two columns
grant select              on attempt_items to authors;
grant update (part_correct, is_correct) on attempt_items to authors;

-- read-only context the author's own tooling and exports need
grant select on sections          to authors;
grant select on instructors       to authors;
grant select on attempts          to authors;
grant select on accounts          to authors;
grant select on account_checkins  to authors;
grant select on icw_sessions      to authors;
grant select on icw_submissions   to authors;
grant select on export_responses  to authors;   -- security_invoker view

-- ---------------------------------------------------------------------------
-- Policies. Every one is `TO authors`, so anon/authenticated stay deny-all.
-- Recreated idempotently (drop-then-create) so re-running is safe.
-- ---------------------------------------------------------------------------

-- modules: exactly the author's own tier. Note this deliberately EXCLUDES the
-- shared (instructor_id IS NULL) rows — an author can neither read nor modify
-- the default banks other sections fall back to.
drop policy if exists authors_modules_own on modules;
create policy authors_modules_own on modules
  for all to authors
  using      (instructor_id = authoring_instructor_id())
  with check (instructor_id = authoring_instructor_id());

-- questions: reachable only through a module the author owns.
drop policy if exists authors_questions_own on questions;
create policy authors_questions_own on questions
  for all to authors
  using (exists (
    select 1 from modules m
     where m.id = questions.module_id
       and m.instructor_id = authoring_instructor_id()))
  with check (exists (
    select 1 from modules m
     where m.id = questions.module_id
       and m.instructor_id = authoring_instructor_id()));

-- eval_cache: invalidation for the author's own questions.
drop policy if exists authors_eval_cache_own on eval_cache;
create policy authors_eval_cache_own on eval_cache
  for all to authors
  using (exists (
    select 1 from questions q join modules m on m.id = q.module_id
     where q.id = eval_cache.question_id
       and m.instructor_id = authoring_instructor_id()));

-- sections: the author's own sections.
drop policy if exists authors_sections_own on sections;
create policy authors_sections_own on sections
  for select to authors
  using (instructor_id = authoring_instructor_id());

-- instructors: their own row only (this is the one identity-bearing table).
drop policy if exists authors_instructors_self on instructors;
create policy authors_instructors_self on instructors
  for select to authors
  using (id = authoring_instructor_id());

-- hw_weeks: weeks belonging to the author's own sections.
drop policy if exists authors_hw_weeks_own on hw_weeks;
create policy authors_hw_weeks_own on hw_weeks
  for all to authors
  using (exists (
    select 1 from sections s
     where s.id = hw_weeks.section_id
       and s.instructor_id = authoring_instructor_id()))
  with check (exists (
    select 1 from sections s
     where s.id = hw_weeks.section_id
       and s.instructor_id = authoring_instructor_id()));

-- accounts: the author's own students (pseudonymous rows).
drop policy if exists authors_accounts_own on accounts;
create policy authors_accounts_own on accounts
  for select to authors
  using (exists (
    select 1 from sections s
     where s.id = accounts.section_id
       and s.instructor_id = authoring_instructor_id()));

-- attempts: attempts by the author's own students.
drop policy if exists authors_attempts_own on attempts;
create policy authors_attempts_own on attempts
  for select to authors
  using (exists (
    select 1 from accounts acc join sections s on s.id = acc.section_id
     where acc.id = attempts.account_id
       and s.instructor_id = authoring_instructor_id()));

-- account_checkins: check-ins by the author's own students (the at-risk glean).
drop policy if exists authors_checkins_own on account_checkins;
create policy authors_checkins_own on account_checkins
  for select to authors
  using (exists (
    select 1 from accounts acc join sections s on s.id = acc.section_id
     where acc.id = account_checkins.account_id
       and s.instructor_id = authoring_instructor_id()));

-- icw_sessions / icw_submissions: participation inputs, own sections only.
drop policy if exists authors_icw_sessions_own on icw_sessions;
create policy authors_icw_sessions_own on icw_sessions
  for select to authors
  using (exists (
    select 1 from sections s
     where s.id = icw_sessions.section_id
       and s.instructor_id = authoring_instructor_id()));

drop policy if exists authors_icw_submissions_own on icw_submissions;
create policy authors_icw_submissions_own on icw_submissions
  for select to authors
  using (exists (
    select 1 from icw_sessions ses
     where ses.id = icw_submissions.session_id));  -- ses is itself RLS-filtered

-- attempt_items: TWO policies, because reading and re-grading are scoped
-- differently.
--   READ  — items of the author's own students (covers their work on SHARED
--           banks too) OR items on the author's own questions.
--   WRITE — only items on the author's own questions, and only the two grade
--           columns the column-level grant allows.
drop policy if exists authors_attempt_items_read on attempt_items;
create policy authors_attempt_items_read on attempt_items
  for select to authors
  using (
    exists (
      select 1 from attempts a
              join accounts acc on acc.id = a.account_id
              join sections s   on s.id  = acc.section_id
       where a.id = attempt_items.attempt_id
         and s.instructor_id = authoring_instructor_id())
    or exists (
      select 1 from questions q join modules m on m.id = q.module_id
       where q.id = attempt_items.question_id
         and m.instructor_id = authoring_instructor_id())
  );

drop policy if exists authors_attempt_items_regrade on attempt_items;
create policy authors_attempt_items_regrade on attempt_items
  for update to authors
  using (exists (
    select 1 from questions q join modules m on m.id = q.module_id
     where q.id = attempt_items.question_id
       and m.instructor_id = authoring_instructor_id()))
  with check (exists (
    select 1 from questions q join modules m on m.id = q.module_id
     where q.id = attempt_items.question_id
       and m.instructor_id = authoring_instructor_id()));

commit;
