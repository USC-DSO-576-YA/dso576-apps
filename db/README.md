# `db/` — Postgres schema & security

One Supabase Postgres project behind **one** Next.js app (`web/`). The three
pre-2026-07 apps are gone; their per-app schema files went with them.
[`schema.sql`](./schema.sql) is the single **canonical schema** — it documents
every table and reflects live prod (**20 tables + 1 view**) after every
migration through `202617`.

**The app is pseudonymous and this repo holds NO identities.** An account is a
public `handle` (`S-` + 6) plus a secret 12-char access `code`; there is no
`name`, `email`, `github_username`, or USC id anywhere in the schema, and no
self-signup. Accounts are provisioned offline as anonymous handle+code pairs by
`scripts/provision_codes.py`; who holds which pair is recorded by the
instructor outside this repo. Enforced structurally by `scripts/check_deident.py`
(no identity columns, no time-of-day on account-linked rows) and
`scripts/check_rls.py` — run BOTH after any migration.

**Schema changes go through [`migrations/`](./migrations/)** — don't evolve
prod by editing and re-running `schema.sql`. After a migration is applied,
update `schema.sql` to match, and stamp the migration's `-- applied:` marker.

## What's in the database (20 tables + 1 view)

| Family | Tables |
|---|---|
| **core** | `instructors`, `sections`, `accounts`, `access_codes`, `app_settings` |
| **quiz** | `modules`, `questions`, `attempts`, `attempt_items`, `eval_cache`, `quiz_schedule`, `cron_health`, `quiz_change_log`, `legacy_choice_explanations_snapshot` (transitional) |
| **in-class** | `icw_questions`, `icw_sessions`, `icw_submissions` |
| **consolidation** | `hw_weeks`, `calendar_sessions`, `account_checkins` |
| **view** | `export_responses` (security_invoker) |

Gone, and not coming back: `students` (→ `accounts`), `student_checkins`
(→ `account_checkins`), `student_profiles` and `cw_repos` (the whole
per-student GitHub provisioning family) — all dropped by
`202614_deidentify.sql`.

Notes on the seams:

- The **section** is the unit of control: `sections.current_module_id` is the
  quiz its students currently see; an account's active quiz is
  `coalesce(accounts.pinned_module_id, sections.current_module_id)`.
- **One access code per account** — the only credential. Login only; it never
  appears in a list payload and is never rendered on the student surface (the
  admin `CodeCell` masked Reveal is the one place a raw code is shown). The
  **handle**, by contrast, IS shown to the student (top-bar menu, `/me`,
  setup pill) — it is their name in this app.
- **Timestamp policy**: a row linked (directly or transitively) to `accounts`
  stores at most a Pacific `date` — no time-of-day. Clock timestamps survive
  only on instructor/system rows (`sections`, `modules`, `questions`,
  `icw_sessions`, `cron_health`, `quiz_change_log`, `app_settings`).
- `quiz_schedule` is keyed `(instructor_id, meeting_days, quiz_number)`,
  date-only; the per-section switch timestamp is derived at read time as
  `quiz_date @ section.meeting_time`.
- Never `DELETE` a `questions` row (cascade kills student history) — wholesale
  bank replacement RETIRES instead (`retired_on`, stamped by
  `seed_questions.py --replace-bank`).

## Applying

```bash
# Canonical schema (idempotent; fresh-DB bootstrap or safe replay):
psql "$DATABASE_URL" -f db/schema.sql

# One-time migrations, in order (historical record — ALL applied to live;
# each file's `-- applied:` marker is the record):
#   202606_quiz_schedule       202612_unpack_slug
#   202607_module_slugs        202613_parts_model
#   202608_practice_v2         202614_deidentify        (2026-07-27, the FERPA cutover)
#   202609_multi_instructor    202615_app_settings      (2026-07-27)
#   202610_consolidation       202616_sample_settings   (2026-07-29)
#   202611_verdict_cleanup     202617_question_retirement (2026-07-29)
psql "$DATABASE_URL" -f db/migrations/<name>.sql
# (down-migrations exist for the big ones, e.g. 202610_consolidation_down.sql,
#  202614_deidentify_down.sql.)

# One-time pre-term test-data reset:
psql "$DATABASE_URL" -f db/reset_test_data.sql

# After ANY migration:
cd scripts && uv run check_rls.py && uv run check_deident.py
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

- `accounts`: unique `handle`; unique `preview_owner` (FK→`instructors`; NULL
  for everyone except the two instructor preview rows).
- `access_codes`: unique `account_id` **and** unique `code`.
- `attempts`: unique `(account_id, module_id)`; `attempt_items`: unique
  `(attempt_id, question_id)` (commit is idempotent on it).
- `questions_module_source_uniq (module_id, source)` — seed upsert key;
  `questions_stratum_idx (module_id, route)` — route-draw selection lookup.
- `icw_one_live_per_section` — partial-unique on `icw_sessions (section_id)
  where closed_at is null`: at most one open question per section.
- `icw_submissions`: unique `(session_id, account_id)` — the upsert key.
- `modules`: unique `slug` + unique `quiz_number` (via
  `modules_quiz_number_uniq`).
- **No identity index exists** — the old `students_github_idx` (partial-unique
  on `lower(github_username)`) went with the column in `202614`. Adding any
  index or column on a name/email/GitHub value fails `check_deident.py`.

## Common operations

```sql
-- Advance a whole section to Quiz N (the "section marker" switch):
update sections set current_module_id = (select id from modules where quiz_number = 5),
       updated_at = now() where id = 'mon_wed';

-- Reset ONE account's attempt for a quiz (cascades to attempt_items).
-- Key off the HANDLE — it is what the instructor and the student both have:
delete from attempts
 where account_id = (select id from accounts where handle = 'S-K4M7X2')
   and module_id  = (select id from modules where slug = 'quiz-01');

-- Who is live right now in class:
select section_id, question_title, closes_at from icw_sessions where closed_at is null;

-- Unclaimed accounts (never signed in) — the post-add/drop prune list:
select section_id, count(*) from accounts
 where first_login_on is null and preview_owner is null group by 1 order by 1;
```
