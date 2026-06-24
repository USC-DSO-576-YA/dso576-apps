# `db/` — Postgres schema & security (v2)

The database is **Supabase Postgres**. [`schema.sql`](./schema.sql) is the single,
**idempotent** source of truth — safe to run repeatedly. The one-time v1→v2
cutover lives in [`migrations/202608_practice_v2.sql`](./migrations/202608_practice_v2.sql)
(greenfield: no attempt data preserved). To evolve the schema after v2, edit
`schema.sql` (using `if not exists` / `add column if not exists`) and re-apply it.

## v2 model in one paragraph

The **section** is the unit of control. A `section` (`mon_wed` / `tue_thu` /
`debug`) holds `current_module_id` — the quiz its students see. A student's
active quiz is `coalesce(student.pinned_module_id, section.current_module_id)`:
real students follow their section; debug students are pinned. Each student has
**one** access code. Per-question **commit → reveal**: `attempt_items` merges the
persisted question set, the student's draft answer, and the reveal/AI-evaluation
state into one row.

## Applying

```bash
# First time (v1 -> v2):
psql "$DATABASE_URL" -f db/migrations/202608_practice_v2.sql
# Thereafter, the canonical idempotent schema:
psql "$DATABASE_URL" -f db/schema.sql
```

## Entity-relationship diagram

```mermaid
erDiagram
  sections      ||--o{ students      : "groups"
  sections      }o--|| modules       : "current_module_id"
  modules       ||--o{ questions     : "has"
  modules       ||--o{ attempts      : "taken as"
  students      ||--|| access_codes  : "one code"
  students      ||--o{ attempts      : "one per (student,module)"
  attempts      ||--o{ attempt_items : "persisted set + answer + reveal"
  questions     ||--o{ attempt_items : "appears in"
  questions     ||--o{ eval_cache    : "cached SA grades"

  modules {
    uuid id PK
    text slug UK
    int  quiz_number UK
    text label
    text description
    jsonb blueprint
    int  required_count
  }
  sections {
    text id PK "mon_wed|tue_thu|debug"
    boolean is_real
    uuid current_module_id FK
  }
  students {
    uuid id PK
    text email UK "nullable"
    text section_id FK
    uuid pinned_module_id FK "non-null = debug pin"
  }
  access_codes {
    uuid id PK
    uuid student_id FK,UK
    text code UK
  }
  questions {
    uuid id PK
    uuid module_id FK
    text type "short_answer|mcq"
    text source "unique per module"
    jsonb choices
    text correct_choice "REVEAL-ONLY"
    text explanation "REVEAL-ONLY"
    jsonb choice_explanations "REVEAL-ONLY"
    text ideal_answer "REVEAL-ONLY"
    text rubric "NEVER client"
    text topic_group
    smallint difficulty "1..4"
    text inputs "copyable Python (coding qs)"
  }
  attempts {
    uuid id PK
    uuid student_id FK
    uuid module_id FK
  }
  attempt_items {
    uuid id PK
    uuid attempt_id FK
    uuid question_id FK
    smallint order_index "homework = < required_count"
    text answer_text
    text selected_choice
    boolean is_committed
    boolean is_correct "MCQ"
    text verdict "SA: correct|partial|incorrect"
    jsonb ai_evaluation
    text ai_model
  }
  eval_cache {
    uuid id PK
    uuid question_id FK
    text answer_hash
    text verdict
  }
```

## Tables

| Table | Holds | Notes |
|---|---|---|
| `modules` | One row per quiz (`quiz-01`…`quiz-13`): `quiz_number` (1..13, unique), `blueprint`, `required_count`, `description` (shown on landing). | Seeded by `seed_questions.py`. |
| `sections` | The control unit (`mon_wed`/`tue_thu`/`debug`). `current_module_id` = the active quiz; `is_real=false` hides `debug` from rosters/grades. | Advance a whole section with one `UPDATE sections set current_module_id=…`. |
| `students` | The roster: `name`, nullable unique `email`, `section_id`, `pinned_module_id` (set ⇒ debug pin). | `seed_roster.py` / `seed_debug_codes.py` / admin CSV. |
| `access_codes` | **One** code per student (`student_id` unique). | Minted by roster scripts / admin. |
| `questions` | The bank. **Reveal-only** columns (`correct_choice`, `explanation`, `choice_explanations`, `ideal_answer`) are sent only after commit; `rubric` is **never** sent. `source` unique per module. | — |
| `attempts` | One per `(student_id, module_id)`. | — |
| `attempt_items` | **The persisted full pool + draft answer + reveal/AI state.** First `required_count` rows by `order_index` are the homework set; the rest are practice. | Written on attempt creation; updated on autosave/commit. |
| `eval_cache` | Cross-student short-answer dedup (`question_id`, `answer_hash`). | Cuts LLM cost. |
| `export_responses` (view) | One indexed read for per-student/per-module export; includes instructor-only columns (server/offline only). | — |

### Constraints worth knowing
- `questions_stratum_idx (module_id, type, topic_group, difficulty)` — stratified selection lookup.
- `questions_module_source_uniq (module_id, source)` — seed upsert key (`source` unique per module).
- `attempt_items` unique `(attempt_id, question_id)` — one row per question per attempt (commit is idempotent on it).
- `access_codes` unique `student_id` + unique `code`; `attempts` unique `(student_id, module_id)`.

## Security model

RLS is **enabled on every table with no policies → deny-all** for anon. Data is
reachable only by (1) the **service-role key** (server-side web app,
`web/src/lib/supabase.ts`) and (2) the **direct `postgres` connection** the
offline scripts use (`scripts/db.py`). Both bypass RLS by design (we `ENABLE` but
do not `FORCE`). The `export_responses` view exposes instructor-only columns but
is only ever selected server-side/offline; RLS on its base tables blocks anon.
The app layer additionally gates reveal-only fields behind commit and never sends
`rubric` (`web/src/lib/strip.ts`) — defense in depth.

## Common operations

```sql
-- Advance a whole section to Quiz N (the "section marker" switch):
update sections set current_module_id = (select id from modules where quiz_number = 5),
       updated_at = now() where id = 'mon_wed';

-- Reset ONE student's attempt for a quiz (cascades to attempt_items):
delete from attempts
 where student_id = (select student_id from access_codes where code = 'XXXXXXXX')
   and module_id  = (select id from modules where slug = 'quiz-01');
```
