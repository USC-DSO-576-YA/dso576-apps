# `db/` — Postgres schema & security (merged, all three apps)

The database is one **shared Supabase Postgres** project used by all three
DSO-576 apps (practice quiz, in-class work, setup site).
[`schema.sql`](./schema.sql) is the single **canonical merged schema** — it
documents every table of every app in one file and reflects live prod exactly
(introspected 2026-07-06). It supersedes the old per-app schema files under
`practice_quiz_demo/db`, `in_class_work_app/db` and `course_website/db`.

**Schema changes go through [`migrations/`](./migrations/)** — don't evolve
prod by editing and re-running `schema.sql`. After a migration is applied,
update `schema.sql` to match the new live state. The cumulative consolidation
migration (`migrations/202610_consolidation.sql`) starts in a later phase of
the app consolidation (see `development/shared/CONSOLIDATION_PLAN.md`).

## What's in the database (16 tables + 1 view)

| Family | Tables | Owner (pre-consolidation) |
|---|---|---|
| **core** | `instructors`, `sections`, `students`, `access_codes` | quiz app (setup site also writes `students`) |
| **quiz** | `modules`, `questions`, `attempts`, `attempt_items`, `eval_cache`, `quiz_schedule`, `cron_health`, `quiz_change_log` | quiz app |
| **in-class** | `icw_questions`, `icw_sessions`, `icw_submissions` | in-class app |
| **provisioning** | `cw_repos` | setup site |
| **view** | `export_responses` (security_invoker) | quiz export pipeline |

Notes on the seams:

- The **section** is the unit of control: `sections.current_module_id` is the
  quiz its students currently see; a student's active quiz is
  `coalesce(student.pinned_module_id, section.current_module_id)`.
- **One access code per student** — the single shared credential across all
  three apps (quiz sign-in, in-class identity, shown by the setup site).
- `icw_sessions.section_id` and `icw_submissions.identity_key` reference the
  core tables **without FKs** — a leftover of the old cross-app HTTP boundary
  (the in-class app historically never touched non-`icw_` tables directly).
- `quiz_schedule` is keyed `(instructor_id, meeting_days, quiz_number)`,
  date-only; the per-section switch timestamp is derived at read time as
  `quiz_date @ section.meeting_time`.

## Applying

```bash
# Canonical schema (idempotent; fresh-DB bootstrap or safe replay):
psql "$DATABASE_URL" -f db/schema.sql

# One-time migrations, in order (historical record):
psql "$DATABASE_URL" -f db/migrations/202606_quiz_schedule.sql   # neutralized legacy seed
psql "$DATABASE_URL" -f db/migrations/202608_practice_v2.sql     # v1 -> v2 quiz cutover
psql "$DATABASE_URL" -f db/migrations/202609_multi_instructor.sql
```

## Security model

RLS is **enabled on every table with no policies → deny-all** for the
anon/authenticated keys (`ENABLE`, not `FORCE`). Data is reachable only by
(1) the **service-role key** (server-side app code) and (2) the **direct
`postgres` connection** the offline scripts use — both bypass RLS by design.
The `export_responses` view runs with `security_invoker = on`, so it cannot
widen base-table access; it exposes instructor-only columns but is only ever
selected server-side/offline. The app layer additionally gates reveal-only
question fields behind commit and never sends `rubric` — defense in depth.

## Constraints worth knowing

- `access_codes`: unique `student_id` **and** unique `code`.
- `attempts`: unique `(student_id, module_id)`; `attempt_items`: unique
  `(attempt_id, question_id)` (commit is idempotent on it).
- `questions_module_source_uniq (module_id, source)` — seed upsert key;
  `questions_stratum_idx (module_id, type, topic_group, difficulty)` —
  stratified selection lookup.
- `icw_one_live_per_section` — partial-unique on `icw_sessions (section_id)
  where closed_at is null`: at most one open question per section.
- `icw_submissions`: unique `(session_id, identity_key)` — the upsert key.
- `students_github_idx` — partial-unique on `lower(github_username)`: one
  GitHub account per roster.
- `cw_repos`: unique `(student_id, kind)`.
- `modules`: unique `slug` + unique `quiz_number` (via the
  `modules_quiz_number_uniq` index).

## Common operations

```sql
-- Advance a whole section to Quiz N (the "section marker" switch):
update sections set current_module_id = (select id from modules where quiz_number = 5),
       updated_at = now() where id = 'mon_wed';

-- Reset ONE student's attempt for a quiz (cascades to attempt_items):
delete from attempts
 where student_id = (select student_id from access_codes where code = 'XXXXXXXX')
   and module_id  = (select id from modules where slug = 'quiz-01');

-- Who is live right now in the in-class app:
select section_id, question_title, closes_at from icw_sessions where closed_at is null;
```
