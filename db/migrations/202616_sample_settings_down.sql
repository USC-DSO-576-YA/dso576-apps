-- =============================================================================
-- 202616_sample_settings_down.sql — reverse 202616_sample_settings.sql
-- Drops the two app-owned sample-quiz columns (modules.expected_samples /
-- modules.sample_size_override) and restores the 202615-era export_responses
-- view VERBATIM (exact ordered column list — scripts/check_deident.py asserts
-- it — and security_invoker = on; is_homework back to
-- ai.order_index < m.required_count). The view is dropped first because the
-- up-version's is_homework references the columns being dropped.
-- =============================================================================
begin;

drop view if exists export_responses;

alter table modules drop column if exists sample_size_override;
alter table modules drop column if exists expected_samples;

-- 202615-era view, verbatim (as rebuilt by 202614_deidentify.sql):
create or replace view export_responses
  with (security_invoker = on)
as
select
  ai.id              as attempt_item_id,
  a.account_id,
  acc.handle,
  acc.section_id,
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
  ai.committed_on,
  ai.is_correct,
  ai.ai_evaluation,
  ai.ai_model,
  -- instructor-only (offline pipeline only; never selected by student routes):
  q.answer_key,
  q.rubric
from attempt_items ai
  join attempts a   on a.id  = ai.attempt_id
  join questions q  on q.id  = ai.question_id
  join modules m    on m.id  = a.module_id
  join accounts acc on acc.id = a.account_id
where acc.preview_owner is null;

commit;
