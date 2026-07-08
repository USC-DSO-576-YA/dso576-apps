-- =============================================================================
-- 202611_verdict_cleanup_down.sql — reverse of 202611_verdict_cleanup.sql.
-- The dropped columns were always null in live data, so re-adding them loses
-- nothing; the view goes back to the unfiltered pre-202611 shape.
-- =============================================================================

begin;

drop view if exists export_responses;

alter table eval_cache    add column if not exists verdict text;
alter table attempt_items add column if not exists verdict text
  check (verdict in ('correct', 'partial', 'incorrect'));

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
  q.type,
  q.prompt,
  q.topic_group,
  q.difficulty,
  q.choices,
  q.inputs,
  ai.answer_text,
  ai.selected_choice,
  ai.is_committed,
  ai.committed_at,
  ai.is_correct,
  ai.verdict,
  ai.ai_evaluation,
  ai.ai_model,
  q.correct_choice,
  q.explanation,
  q.choice_explanations,
  q.ideal_answer,
  q.rubric
from attempt_items ai
  join attempts  a  on a.id = ai.attempt_id
  join questions q  on q.id = ai.question_id
  join modules   m  on m.id = a.module_id
  join students  st on st.id = a.student_id;

commit;
