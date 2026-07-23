-- =============================================================================
-- 202612_unpack_slug.sql — Module 4 repo prefix renamed: 04-explain -> 04-unpack
-- Follows the 2026-07-22 course_contents rename of modules/04-explain ->
-- modules/04-unpack. Mirrors MODULE_SLUGS in web/src/lib/core/github.ts and
-- scripts/provision_week.py (already updated). This migration backfills the
-- existing DB rows so hw_weeks.repo_prefix / cw_repos.kind agree with the new
-- slug. Single-slug rename, so a plain UPDATE ... WHERE suffices — no map
-- table needed (contrast 202607_module_slugs.sql, which renamed all slugs at
-- once). cw_repos.kind's default ('01-onboard') is untouched by this change.
-- Down-migration: 202612_unpack_slug_down.sql.
--
-- NOTE: repo_full_name / repo_url are NOT rewritten — they point at the ACTUAL
-- GitHub repos. If any student repos were already provisioned under the old
-- "04-explain-<usc-id>" name, rename them on GitHub and update those columns
-- separately (see docs/OPERATIONS.md) — this migration does not touch them.
--
-- -- APPLIED to live 2026-07-22 (hw_weeks: 3 rows 04-explain -> 04-unpack, 39 total unchanged; cw_repos: 0 rows / empty)
-- =============================================================================
begin;

update hw_weeks
   set repo_prefix = '04-unpack'
 where repo_prefix = '04-explain';

update cw_repos
   set kind = '04-unpack'
 where kind = '04-explain';

commit;
