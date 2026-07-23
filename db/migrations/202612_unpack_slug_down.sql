-- =============================================================================
-- 202612_unpack_slug_down.sql — reverse 202612_unpack_slug.sql
-- Restores the pre-rename Module 4 repo prefix: 04-unpack -> 04-explain, in
-- both hw_weeks.repo_prefix and cw_repos.kind. Does not touch repo_full_name
-- / repo_url, and does not touch cw_repos.kind's default ('01-onboard').
-- =============================================================================
begin;

update hw_weeks
   set repo_prefix = '04-explain'
 where repo_prefix = '04-unpack';

update cw_repos
   set kind = '04-explain'
 where kind = '04-unpack';

commit;
