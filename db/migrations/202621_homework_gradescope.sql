-- =============================================================================
-- 202621_homework_gradescope.sql — a student-facing submission link per week.
--
-- Instructors may paste a Gradescope instructor URL in the Homework admin tab;
-- application validation canonicalizes it to the assignment root before save.
-- Week 1 is configured here for all three YA sections as requested.
-- =============================================================================

begin;

alter table hw_weeks
  add column if not exists gradescope_url text;

alter table hw_weeks
  add constraint hw_weeks_gradescope_url_check check (
    gradescope_url is null or
    gradescope_url ~ '^https://www\.gradescope\.com/courses/[0-9]+/assignments/[0-9]+$'
  );

comment on column hw_weeks.gradescope_url is
  'Canonical student-facing Gradescope assignment URL; NULL hides the submission CTA.';

insert into hw_weeks (
  section_id,
  quiz_number,
  clone_repo,
  gradescope_url,
  instructions_md,
  due_items
)
select
  id,
  1,
  null,
  'https://www.gradescope.com/courses/1364142/assignments/8455924',
  E'Work through the [laptop setup guide](/setup) first, then clone this\nweek''s course repo (above) and open it in VS Code.',
  '["Practice Quiz 1"]'::jsonb
from sections
where id in ('ya_a', 'ya_b', 'ya_c')
on conflict (section_id, quiz_number) do update
  set gradescope_url = excluded.gradescope_url,
      updated_at = now();

commit;

-- applied: 2026-08-24 (prod, via psql; check_rls + check_deident passed;
-- verified ya_a/ya_b/ya_c hold the week-1 link and mon_wed/tue_thu hold none)
