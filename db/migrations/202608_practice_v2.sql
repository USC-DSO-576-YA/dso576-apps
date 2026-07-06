-- =============================================================================
-- v1 -> v2 cutover  (DSO 576 Practice Quiz)  — GREENFIELD
-- =============================================================================
-- Confirmed by the instructor: the live DB has only `week1` seeded and NO real
-- students or attempts. So this migration recreates the data model cleanly and
-- DOES NOT backfill attempt data. Run once, then `db/schema.sql` is canonical.
--
-- What it does:
--   1. Drop the v1 attempt/response tables and the per-module access-code shape.
--   2. Reshape `modules` (add quiz_number/description, drop timing/routing cols).
--   3. Reshape `students`/`access_codes` (sections, one code per student).
--   4. Create `sections`, `attempt_items`, `eval_cache`, the export view.
--   5. Add `questions.choice_explanations`.
--   6. Seed the three sections and migrate the `week1` module -> `quiz-01`.
--
-- Idempotent where practical (IF EXISTS / IF NOT EXISTS).
-- =============================================================================

begin;

-- 1. Drop v1 attempt/response/codes-by-module structures (no data to keep). ----
drop view  if exists export_responses;
drop table if exists responses          cascade;
drop table if exists attempt_questions  cascade;
drop table if exists attempts           cascade;   -- v1 attempts keyed on access_code_id
drop table if exists access_codes       cascade;   -- v1 codes were per (student, module)

-- 2. modules: add v2 columns, drop vestigial timing/routing. ------------------
alter table modules add column if not exists quiz_number int;
alter table modules add column if not exists description text;
alter table modules drop column if exists open_at;
alter table modules drop column if exists due_at;
alter table modules drop column if exists next_slug;
alter table modules drop column if exists app_link;

-- 3. questions: per-choice MCQ rationale. ------------------------------------
alter table questions add column if not exists choice_explanations jsonb;

-- 4. sections (the control unit). --------------------------------------------
create table if not exists sections (
  id                text primary key,
  label             text not null,
  is_real           boolean not null default true,
  current_module_id uuid references modules(id) on delete set null,
  updated_at        timestamptz not null default now()
);

-- 5. students: section + pin. (Greenfield: table may have only stale rows.) ---
alter table students add column if not exists section_id       text references sections(id) on delete set null;
alter table students add column if not exists pinned_module_id uuid references modules(id) on delete set null;
-- email becomes nullable in v2 (debug students have none).
alter table students alter column email drop not null;
create index if not exists students_section_idx on students (section_id);

-- 6. access_codes: ONE per student. ------------------------------------------
create table if not exists access_codes (
  id         uuid primary key default gen_random_uuid(),
  student_id uuid not null unique references students(id) on delete cascade,
  code       text not null unique,
  created_at timestamptz not null default now()
);

-- 7. attempts: keyed on (student, module). -----------------------------------
create table if not exists attempts (
  id         uuid primary key default gen_random_uuid(),
  student_id uuid not null references students(id) on delete cascade,
  module_id  uuid not null references modules(id) on delete cascade,
  started_at timestamptz not null default now(),
  unique (student_id, module_id)
);
create index if not exists attempts_module_idx on attempts (module_id);

-- 8. attempt_items (merged set + answer + reveal). ---------------------------
create table if not exists attempt_items (
  id              uuid primary key default gen_random_uuid(),
  attempt_id      uuid not null references attempts(id) on delete cascade,
  question_id     uuid not null references questions(id) on delete cascade,
  order_index     smallint not null,
  answer_text     text,
  selected_choice text,
  updated_at      timestamptz not null default now(),
  is_committed    boolean not null default false,
  committed_at    timestamptz,
  is_correct      boolean,
  verdict         text check (verdict in ('correct', 'partial', 'incorrect')),
  ai_evaluation   jsonb,
  ai_model        text,
  ai_evaluated_at timestamptz,
  unique (attempt_id, question_id)
);
create index if not exists attempt_items_order_idx     on attempt_items (attempt_id, order_index);
create index if not exists attempt_items_committed_idx on attempt_items (attempt_id, is_committed);

-- 9. eval_cache. -------------------------------------------------------------
create table if not exists eval_cache (
  id                uuid primary key default gen_random_uuid(),
  question_id       uuid not null references questions(id) on delete cascade,
  answer_hash       text not null,
  verdict           text,
  feedback_markdown text,
  model             text,
  created_at        timestamptz not null default now(),
  unique (question_id, answer_hash)
);

-- 10. Migrate the week1 module -> quiz-01 (the tested example). ---------------
update modules
   set slug        = 'quiz-01',
       quiz_number = 1,
       label       = 'Quiz 1 — Python & AI Orchestration Foundations',
       description  = coalesce(description,
         'Predict-the-output and debugging MCQs plus short-answer Python and AI-orchestration problems from Unit 1 (Envision).')
 where slug = 'week1';

-- 11. Seed the three sections. quiz-01 is the natural starting quiz. ----------
insert into sections (id, label, is_real, current_module_id)
values
  ('mon_wed', 'Mon/Wed 12:30–1:50 pm', true,
     (select id from modules where quiz_number = 1)),
  ('tue_thu', 'Tue/Thu 9:30–10:50 am', true,
     (select id from modules where quiz_number = 1)),
  ('debug',   'Debug / preview (not real students)', false, null)
on conflict (id) do update
  set label = excluded.label, is_real = excluded.is_real;

-- 12. Enforce NOT NULL / UNIQUE on modules.quiz_number now that it is set. ----
-- (Other quizzes are seeded with their quiz_number by seed_questions.py.)
do $$
begin
  if not exists (select 1 from modules where quiz_number is null) then
    alter table modules alter column quiz_number set not null;
  end if;
end $$;
create unique index if not exists modules_quiz_number_uniq on modules (quiz_number);

-- 13. Recreate the export view + RLS for the new tables. ---------------------
create or replace view export_responses as
select
  ai.id              as attempt_item_id,
  a.student_id, st.name as student_name, st.email as student_email, st.section_id,
  a.module_id, m.slug as module_slug, m.quiz_number,
  ai.question_id, ai.order_index, (ai.order_index < m.required_count) as is_homework,
  q.type, q.prompt, q.topic_group, q.difficulty, q.choices, q.inputs,
  ai.answer_text, ai.selected_choice, ai.is_committed, ai.committed_at,
  ai.is_correct, ai.verdict, ai.ai_evaluation, ai.ai_model,
  q.correct_choice, q.explanation, q.choice_explanations, q.ideal_answer, q.rubric
from attempt_items ai
  join attempts  a  on a.id = ai.attempt_id
  join questions q  on q.id = ai.question_id
  join modules   m  on m.id = a.module_id
  join students  st on st.id = a.student_id;

alter table sections      enable row level security;
alter table access_codes  enable row level security;  -- SECURITY: was missing → left access_codes publicly reachable via anon key (fixed 2026-06-30)
alter table attempts      enable row level security;  -- SECURITY: was missing → attempts publicly reachable (fixed 2026-06-30)
alter table attempt_items enable row level security;
alter table eval_cache    enable row level security;

commit;
