# Co-instructor authoring — where everything lives

How a co-instructor publishes their OWN practice quizzes and homework to this
app without write access to this repo, and where every moving part lives.

Built 2026-08-17 (migrations 202618 / 202619 / 202620). Professor-facing
operating steps are in [OPERATIONS.md](OPERATIONS.md) §21.

## The model in four sentences

Every `modules` row is owned by an instructor and its slug carries the matching
prefix — `ps-quiz-05`, `ya-quiz-05`. A section serves its own instructor's
variant for a quiz number and falls back to `DEFAULT_CONTENT_OWNER` (`ps`) when
that instructor has authored none, so an un-authored week is never blank. A
co-instructor pushes content with a scoped Postgres role that RLS confines to
their own rows. Their sections' AI feedback bills their own OpenRouter key.

## Where everything lives

| Thing | Home | Who writes it |
|---|---|---|
| Default/course quiz banks | `data/ps-quiz-NN.json` (this repo) | Peng |
| A co-instructor's banks | `banks/ya-quiz-NN.json` in **their** repo | them |
| A co-instructor's homework | `homework/ya-hw-NN.json` in **their** repo | them |
| The starter template they copy | [`pengshi-usc/dso576-authoring-kit`](https://github.com/pengshi-usc/dso576-authoring-kit) (private, GitHub *template*) | Peng |
| Bank format + validator | `data/quiz.schema.json`, `scripts/seed_questions.py`, `docs/QUIZ_BANK_SPEC.md` | Peng only |
| Homework format (repo, instructions, dues, optional Gradescope link) | `data/homework.schema.json`, `scripts/seed_homework.py` | Peng only |
| Ownership + fallback rule | `web/src/lib/quiz/ownership.ts` | Peng |
| Default-owner constant | `web/src/lib/core/instructors.ts` (`DEFAULT_CONTENT_OWNER`) | Peng |
| Scoped DB role + policies | `db/migrations/202619_authoring_role.sql` | Peng |
| The confinement guardrail | `scripts/check_authoring_role.py` | Peng |
| Their DB credential | `.env` in their repo (gitignored) | them |

The asymmetry is deliberate: **this repo is the default tier.** Its `data/`
banks are what every section falls back to, so they live where the app and its
tests live. A co-instructor's variants are overrides and live in their own repo.

## Who the authors are

| Instructor | id | DB role | GitHub | Sections |
|---|---|---|---|---|
| Peng Shi | `ps` | (uses `postgres` / this repo) | `pengshi-usc` | `mon_wed`, `tue_thu` |
| Yeganeh Alimohammadi | `ya` | `author_ya` | `yalimohammadi` | `ya_a`, `ya_b`, `ya_c` |

**Why GitHub usernames are allowed here.** The repo-wide rule is that no
*student* identity lives in this repo — no roster, no name↔handle map, no
student GitHub usernames (it is why `github_invites.py` was deleted on
2026-08-17). **Instructors are the standing exemption**: `data/instructors.json`
already carries real staff names and emails, and `check_deident.py` allowlists
`instructors.*` as "the ONE table that carries staff identity by design". These
are the two co-instructors, needed to grant repo access — do not delete this
table as a de-identification violation. Nothing here is student data.

## The handoff, start to finish

1. **Grant repo access.** They need `dso576-apps` (the tooling + the format
   spec) and `dso576-authoring-kit` (the template):
   ```bash
   gh api -X PUT repos/pengshi-usc/dso576-authoring-kit/collaborators/yalimohammadi \
     -f permission=read
   ```
   `yalimohammadi` holds **write** on `dso576-apps`, deliberately — a
   co-instructor who hits a bug affecting both of us should be able to fix it
   rather than wait. **This is not the boundary that matters**, and the design
   never depended on withholding it: a push cannot change what students see
   (that needs the `postgres` credential) and cannot deploy (that needs Peng's
   Vercel auth). The separation that counts is at the DATABASE level, where RLS
   confines each author to their own content — see the next step.

   What write access does mean: the *convention* that content changes live in
   the author's own repo is a working agreement, not an enforced constraint.
   The kit's `AGENTS.md` states it, so a coding agent doesn't casually commit
   into this repo while editing banks.
2. **Create their DB role.** `202619_authoring_role.sql` creates `author_<id>`
   NOLOGIN with every grant and policy in place. Enable login with a generated
   password:
   ```sql
   alter role author_ya login password '<32 random alphanumerics>';
   ```
   Alphanumerics only — punctuation must be percent-encoded in a connection
   string and is a nuisance to debug.
3. **Send them the connection string** over a USC channel, never email plaintext
   if avoidable:
   ```
   postgresql://author_ya.<project-ref>:<password>@aws-1-us-west-1.pooler.supabase.com:5432/postgres
   ```
   Note the host is `aws-1`, not the `aws-0` in most Supabase docs, and the port
   is **5432** (session mode). Port 6543 is transaction mode and breaks
   SQLAlchemy's prepared statements intermittently.
   They rotate the password themselves on first use (the kit README walks
   through it) — an ordinary role may change its own password, so afterwards
   nobody else holds it.
4. **Set their OpenRouter key** in Vercel as `OPENROUTER_API_KEY_<ID>` so their
   sections bill their own account. Unset is safe: the app falls back to the
   shared `OPENROUTER_API_KEY`, so setting the var is what cuts them over and
   removing it rolls them back.
5. **Verify** the confinement actually holds:
   ```bash
   cd scripts
   AUTHOR_DATABASE_URL='<their string>' uv run check_authoring_role.py --write-probe
   ```
6. **They** click "Use this template" on the kit repo, follow its README, and
   publish with `./push.sh quiz 01`.

For homework, `gradescope_url` is section/week-specific. The authoring file may
contain the copied instructor `/outline/edit` URL; `seed_homework.py` validates
it and stores only the student-safe assignment root. Omit the field to preserve
an Admin-set link; set it to `null` to clear and hide the `/hw` action.

## What the scoped role can and cannot do

Can: create/update its own `modules` + `questions`; invalidate its own
`eval_cache` rows; re-grade **only** `attempt_items.part_correct` /
`is_correct` on its own questions (a column-level grant); write `hw_weeks` for
its own sections; read its own sections, students, attempts, check-ins, and
in-class participation for offline grading.

Cannot: read or write another instructor's modules, questions, sections, or
students; read `access_codes` **at all** (no grant of any kind); modify a
student's `answers`; delete questions; touch `app_settings`, `quiz_schedule`,
`icw_questions`, or anything else not listed above.

Two properties do the real work:

- **Every policy is `TO authors`.** The repo's security model is "RLS enabled +
  zero policies ⇒ deny-all for the anon/authenticated keys" (`db/schema.sql`
  §6). A role-targeted policy grants nothing to any other role, so the app's
  surface is unchanged. `check_authoring_role.py` asserts no policy targets
  anything wider, which is what stops a future policy from quietly widening it.
- **The role owns no tables.** A table owner bypasses RLS unless
  `FORCE ROW LEVEL SECURITY`; `authors` owns nothing, so RLS genuinely confines
  it. The guardrail asserts this too.

## Adding a second author later

```sql
create role author_ps login password '...' in role authors;
```

That is all. `authoring_instructor_id()` derives the instructor id from the role
name, so the policy set already scopes them — nothing else to write.

## Gotchas worth remembering

- **Custom-role passwords are NOT in Supabase dumps or backups.** After a
  project restore or a move between projects, `author_ya` exists but cannot log
  in until the password is re-set. Nothing warns you; the author just fails to
  connect.
- **The seeder announces its target.** `seed_questions.py` prints whose tier it
  is writing and which sections will serve it before the upsert, and flags the
  default-owner banks as reaching further than a variant. That line is the
  answer to "did I just overwrite the wrong bank?".
- **Sample settings are owner-scoped now.** They used to be a deliberately
  global knob, which was fine while one module served the whole course. With
  per-instructor banks an unscoped write would let one instructor retune the
  other's sample ladder, so `/api/admin/quiz/sample-settings` threads the admin
  scope into both the read and the write.
- **A same-number variant swap is a real change.** When a section moves from
  `ps-quiz-05` to `ya-quiz-05` the quiz NUMBER does not change, so
  `quiz_change_log` is gated on the module actually changing, not on the number.
  A logged row with `from_quiz == to_quiz` means exactly this.
- **Off-boarding leaves content alone.** `202619_authoring_role_down.sql`
  removes the ability to push; the banks keep working and their sections keep
  serving them. To retire the content too, use
  `seed_questions.py --replace-bank` — never a DELETE, which cascades to
  `attempt_items` and destroys student history.
