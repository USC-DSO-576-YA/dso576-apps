-- =============================================================================
-- 202607_module_slugs.sql — repo prefixes become module slugs
-- The per-module repo-name prefix (cw_repos.kind / hw_weeks.repo_prefix) now
-- equals the course_contents module folder slug (course_contents/modules/NN-slug):
-- week 1 "01-onboarding" -> "01-onboard", and weeks 2..13 move from bare
-- zero-padded numbers ("02".."13") to their slugs ("02-trace".."13-iterate").
-- Mirrors MODULE_SLUGS in web/src/lib/core/github.ts and provision_week.py.
-- Down-migration: 202607_module_slugs_down.sql.
--
-- NOTE: repo_full_name / repo_url are NOT rewritten — they point at the ACTUAL
-- GitHub repos. If any student repos were already provisioned under the old
-- names, rename them on GitHub and update those columns separately (see
-- docs/OPERATIONS.md). cw_repos has unique(student_id, kind); this is safe
-- because no NN-slug rows exist yet for weeks 2..13.
--
-- -- APPLIED to live 2026-07-21 (hw_weeks: 39 rows backfilled; cw_repos: 0 rows / empty; default → 01-onboard)
-- =============================================================================
begin;

-- 1) default for freshly-provisioned onboarding rows
alter table cw_repos alter column kind set default '01-onboard';

-- 2) canonical old-prefix -> new-slug map, applied to both prefix stores
create temporary table _slug_map (old_prefix text primary key, new_prefix text not null) on commit drop;
insert into _slug_map (old_prefix, new_prefix) values
  ('01-onboarding', '01-onboard'),
  ('02', '02-trace'),   ('03', '03-frame'),     ('04', '04-explain'),
  ('05', '05-encode'),  ('06', '06-analyze'),   ('07', '07-connect'),
  ('08', '08-architect'),('09', '09-audit'),    ('10', '10-test'),
  ('11', '11-prove'),   ('12', '12-refactor'),  ('13', '13-iterate');

update hw_weeks h set repo_prefix = m.new_prefix
  from _slug_map m where h.repo_prefix = m.old_prefix;

update cw_repos c set kind = m.new_prefix
  from _slug_map m where c.kind = m.old_prefix;

commit;
