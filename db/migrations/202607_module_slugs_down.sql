-- =============================================================================
-- 202607_module_slugs_down.sql — reverse 202607_module_slugs.sql
-- Restores the pre-slug repo prefixes: 01-onboard -> 01-onboarding and the
-- weeks 2..13 slugs back to bare zero-padded numbers, plus the old
-- cw_repos.kind default. Does not touch repo_full_name / repo_url.
-- =============================================================================
begin;

alter table cw_repos alter column kind set default '01-onboarding';

create temporary table _slug_map (new_prefix text primary key, old_prefix text not null) on commit drop;
insert into _slug_map (new_prefix, old_prefix) values
  ('01-onboard', '01-onboarding'),
  ('02-trace', '02'),     ('03-frame', '03'),     ('04-explain', '04'),
  ('05-encode', '05'),    ('06-analyze', '06'),   ('07-connect', '07'),
  ('08-architect', '08'), ('09-audit', '09'),     ('10-test', '10'),
  ('11-prove', '11'),     ('12-refactor', '12'),  ('13-iterate', '13');

update hw_weeks h set repo_prefix = m.old_prefix
  from _slug_map m where h.repo_prefix = m.new_prefix;

update cw_repos c set kind = m.old_prefix
  from _slug_map m where c.kind = m.new_prefix;

commit;
