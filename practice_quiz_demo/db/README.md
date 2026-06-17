# `db/` — Postgres schema & security

The database is **Supabase Postgres**. [`schema.sql`](./schema.sql) is the single,
**idempotent** source of truth — safe to run repeatedly. There is no migration
tool; to evolve the schema you edit this file (using `if not exists` / `add column
if not exists`) and re-apply it.

> Architecture context is in [`../OUTLINE.md`](../OUTLINE.md). This file explains
> the **data model** and the **security posture**.

## Applying the schema

```bash
psql "$DATABASE_URL" -f db/schema.sql
# …or paste the file into the Supabase SQL editor and run it.
```

## Entity-relationship diagram

```mermaid
erDiagram
  modules          ||--o{ questions         : "has"
  modules          ||--o{ access_codes      : "scopes"
  students         ||--o{ access_codes      : "owns"
  access_codes     ||--|| attempts          : "one attempt per code"
  attempts         ||--o{ attempt_questions : "persisted question set"
  questions        ||--o{ attempt_questions : "appears in"
  attempts         ||--o{ responses         : "autosaved answers"
  questions        ||--o{ responses         : "answered by"

  modules {
    uuid id PK
    text slug UK
    text label
    jsonb blueprint
    int  required_count
    text app_link
    text next_slug
    timestamptz open_at
    timestamptz due_at
  }
  students {
    uuid id PK
    text email UK
  }
  access_codes {
    uuid id PK
    uuid student_id FK
    uuid module_id FK
    text code UK
  }
  questions {
    uuid id PK
    uuid module_id FK
    text type "short_answer|mcq"
    text source "unique per module"
    jsonb choices
    text correct_choice "INSTRUCTOR-ONLY"
    text explanation "INSTRUCTOR-ONLY"
    text ideal_answer "INSTRUCTOR-ONLY"
    text rubric "INSTRUCTOR-ONLY"
    text topic_group
    smallint difficulty "1..4"
    text inputs "copyable Python (coding qs)"
  }
  attempts {
    uuid id PK
    uuid access_code_id FK,UK
    boolean is_submitted
    timestamptz submitted_at
  }
  attempt_questions {
    uuid id PK
    uuid attempt_id FK
    uuid question_id FK
    smallint slot_index "null = practice"
    smallint order_index
    boolean is_practice
  }
  responses {
    uuid id PK
    uuid attempt_id FK
    uuid question_id FK
    text answer_text
    text selected_choice
    boolean is_practice
  }
```

## Tables

| Table | Holds | Notes / ✎ edit here to… |
|---|---|---|
| `modules` | One row per module (a content unit identified by its `slug`): its `blueprint` (the graded quiz shape), `required_count`, `app_link`, optional `next_slug` (the module to advance to in feedback), and open/due timing. | change timing or the per-module mix. Seeded by `seed_questions.py`. |
| `students` | The roster (`name`, unique `email`). | — Seeded by `seed_roster.py`. |
| `access_codes` | One code per `(student, module)` — the **only** student credential. Unique `code`. | — Minted by `seed_roster.py` / admin. |
| `questions` | The question bank. Includes **instructor-only** columns (`correct_choice`, `explanation`, `ideal_answer`, `rubric`) that never leave the server. `source` is the upsert key (**unique per module**); `inputs` is the copyable Python for coding questions. | add a column (use `add column if not exists`); change stratification (`topic_group`/`difficulty`). |
| `attempts` | Exactly one per access code (`access_code_id` is unique). Carries the submit lock. | — |
| `attempt_questions` | **The student's persisted question set** — this is what makes a quiz stable across reloads. `slot_index` (graded) vs `null` (practice); `order_index` = display order. | — written once on attempt creation. |
| `responses` | One upserted row per `(attempt, question)`; the student's autosaved answer. | — |

### Indexes / constraints worth knowing
- `questions_stratum_idx (module_id, type, topic_group, difficulty)` — fast
  candidate lookup for stratified selection.
- `questions_module_source_uniq (module_id, source)` — the conflict target for
  the seed upsert. `source` is unique **per module**, so the same bank question
  (e.g. `R2-Q14`) can be reused across modules.
- `attempt_questions_slot_uniq` — **partial unique** on `(attempt_id, slot_index)`
  where `slot_index is not null`. Guarantees two concurrent selections can't both
  persist a graded set (the second insert fails); practice rows are exempt.
- Unique `(student_id, module_id)` on `access_codes` and unique `access_code_id` on
  `attempts` enforce "one code per student per module, one attempt per code".

## Security model

RLS is **enabled on every table with no policies → deny-all** for the public/anon
key. Data is reachable only by:
1. the **service-role key**, used server-side by the web app (`web/src/lib/supabase.ts`), and
2. the **direct `postgres` connection** the offline scripts use (`scripts/db.py`).

Both bypass RLS by design. We `ENABLE` but deliberately do **not** `FORCE` RLS, so
the table owner the scripts use can still reach data. The anon key is never used
and never shipped to the browser. Instructor-only columns are additionally
stripped in the app layer (`web/src/lib/strip.ts`) — defense in depth.

## Common operations

```sql
-- Reset ONE student's attempt (cascades to their attempt_questions + responses):
delete from attempts
 where access_code_id = (select id from access_codes where code = 'XXXXXXXX');

-- Reset a WHOLE module's attempts (e.g. after changing the blueprint):
delete from attempts a
 using access_codes c, modules m
 where a.access_code_id = c.id and c.module_id = m.id and m.slug = 'week1';
```
Deleting `attempts` is the normal way to let blueprint/question changes take
effect for students who already started.
