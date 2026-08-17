-- =============================================================================
-- 202619_authoring_role_down.sql — reverse 202619_authoring_role.sql
--
-- Removes the authoring policies, grants, roles and helper function, returning
-- `public` to "RLS enabled, ZERO policies" (deny-all for every role except
-- BYPASSRLS ones) — the state db/schema.sql §6 describes.
--
-- Order matters: policies and grants reference the roles, and the roles cannot
-- be dropped while either exists. REVOKE must also cover the function.
--
-- Use this to off-board a co-instructor. Their CONTENT is untouched: the
-- modules/questions rows they authored keep working and their sections keep
-- serving them — only the ability to push new content is withdrawn. To also
-- retire their banks, run seed_questions.py --replace-bank (never a DELETE:
-- questions cascade to attempt_items and would destroy student history).
-- =============================================================================

begin;

drop policy if exists authors_modules_own            on modules;
drop policy if exists authors_questions_own          on questions;
drop policy if exists authors_eval_cache_own         on eval_cache;
drop policy if exists authors_sections_own           on sections;
drop policy if exists authors_instructors_self       on instructors;
drop policy if exists authors_hw_weeks_own           on hw_weeks;
drop policy if exists authors_accounts_own           on accounts;
drop policy if exists authors_attempts_own           on attempts;
drop policy if exists authors_checkins_own           on account_checkins;
drop policy if exists authors_icw_sessions_own       on icw_sessions;
drop policy if exists authors_icw_submissions_own    on icw_submissions;
drop policy if exists authors_attempt_items_read     on attempt_items;
drop policy if exists authors_attempt_items_regrade  on attempt_items;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authors') then
    revoke all on export_responses from authors;
    revoke all on all tables in schema public from authors;
    revoke all on schema public from authors;
    revoke all on function authoring_instructor_id() from authors;
  end if;
end
$$;

drop function if exists authoring_instructor_id();

drop role if exists author_ya;
drop role if exists authors;

commit;
