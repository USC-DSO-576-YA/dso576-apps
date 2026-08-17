# 2026-08-17 — Per-instructor quiz variants, a scoped authoring role, and split LLM billing

Yeganeh needs to publish her OWN practice quizzes and homework for her three
sections, from her own machine, without write access to `dso576-apps` — and her
sections' AI feedback should bill her OpenRouter account, not Peng's.

Three migrations, applied to prod in this order.

## 202618_module_ownership

`modules` gained `instructor_id`, and the global `modules_quiz_number_uniq
(quiz_number)` was replaced by `modules_owner_quiz_uniq (instructor_id,
quiz_number) NULLS NOT DISTINCT`. NULLS NOT DISTINCT mattered at this step: with
a single NULL-owner "shared" row per number, a plain unique index would have
allowed two of them.

Applied while only 13 NULL-owner rows existed, so it was backward-compatible
with the running app (`.eq("quiz_number", n)` still matched exactly one row) —
deliberately, so the schema could land before the code.

## 202620_prefix_module_slugs

Peng asked for no unlabelled tier: **there is always a prefix.** So the 13 banks
became `instructor_id = 'ps'`, slug `ps-quiz-NN`, and `instructor_id` went NOT
NULL. The "shared tier" concept is replaced by a designated
`DEFAULT_CONTENT_OWNER` ('ps'): a section prefers its own instructor's variant
and falls back to the default owner's, so an un-authored week serves the course
default rather than a blank quiz ("she can use mine if desired, but default to
hers").

Safe because `slug` is a label, never a foreign key — sections, attempts and
questions all reference `modules.id`. Operator cost, paid in the same change:
`data/quiz-NN.json` → `data/ps-quiz-NN.json` (+ `"instructor_id": "ps"`), and
Peng's own commands now carry the prefix (`--module ps-quiz-01`).

## 202619_authoring_role

A NOLOGIN group `authors` plus per-author logins `author_<id>`, with the
instructor id **derived from the role name** by `authoring_instructor_id()`. So
the policy set is written once and adding an author is one `create role … in role
authors`.

Verified empirically against prod before building on it (`scripts/check_authoring_role.py`,
11 checks): a custom role DOES log in through the Supabase session pooler as
`author_ya.<project-ref>` — note the host here is `aws-1-us-west-1`, not the
`aws-0` in most docs, which is the usual cause of "Tenant or user not found".

Grants are least-privilege: no `access_codes` grant of any kind; `questions` has
no DELETE (retire, never delete — a delete cascades to `attempt_items`);
`attempt_items` carries a **column-level** `update (part_correct, is_correct)`
so an author can fix grades on their own questions but never rewrite a student's
`answers`.

Every policy is `TO authors`, which is what preserves the repo's "RLS enabled +
zero policies ⇒ deny-all for anon/authenticated" model — a role-targeted policy
grants nothing to any other role. `check_authoring_role.py` asserts no policy
targets anything wider, and that no author role owns a table (an owner bypasses
RLS unless FORCE ROW LEVEL SECURITY).

Peng chose to include scoped result reading, so the role can also SELECT its own
sections' accounts/attempts/attempt_items/check-ins/ICW rows for offline grading.

### End-to-end proof (against prod, then cleaned up)

- `seed_questions.py --module ya-quiz-01` as `author_ya`: published.
- The same role aiming a file at the shared slug: **`new row violates row-level
  security policy for table "modules"`**, and Peng's bank was untouched.
- `seed_homework.py` for `ya_a/ya_b/ya_c`: published. Listing `mon_wed`:
  refused with `section(s) ['mon_wed'] are not owned by 'ya'`.
- The throwaway `ya-quiz-01` bank and probe `hw_weeks` rows were then deleted
  (verified zero attempts first), so prod holds only Peng's 13 banks and her
  sections fall back to `ps-` until she authors her own.

## Split OpenRouter billing

`openRouterKeyEnvVar(id)` mirrors the existing `adminPasswordEnvVar` pattern;
`resolveOpenRouterKey(owner, env)` prefers `OPENROUTER_API_KEY_<ID>` and falls
back to the shared key, so **grading never breaks on a missing var** — setting
it in Vercel is what cuts her sections over. `OPENROUTER_API_KEY_YA` is set on
Production + Preview.

Routing key is the **student's section instructor**, not the quiz author: a
section on a default bank still bills its own instructor. Resolved via
`ownerForAttempt`, called only on an `eval_cache` MISS so a cached grade pays
nothing extra.

## Three bugs/gaps found while doing this

1. **`quiz_change_log` would have missed same-number variant swaps.** The log was
   gated on `didUpdate && fromQuiz !== toQuiz`. That second clause was redundant
   while quiz_number was globally unique, but a section moving from `ps-quiz-05`
   to `ya-quiz-05` is a real content change at the SAME number — it would have
   flipped with no audit row. Now gated on `didUpdate` alone; a row with
   `from_quiz == to_quiz` specifically means a variant swap.

2. **`/api/admin/quiz/sample-settings` was deliberately unscoped** ("modules
   aren't section-keyed, so any admin scope may adjust it"), which was fine while
   one module served the course. With per-instructor banks it let one instructor
   retune the other's sample ladder. Now the admin scope is threaded into both
   the read and the write, with the owner predicate INSIDE the UPDATE so an
   out-of-scope id is indistinguishable from an unknown one.

3. **`pull_responses.iter_student_grading` selected every student's secret access
   code for nothing.** `meta["code"]` was set and read by no consumer
   (`export_grades.py` emits no code column). Removing the `access_codes` join
   is a least-privilege win for Peng too, and it is why the authoring role needs
   no `access_codes` grant at all.

Also: `ownerForAttempt` deliberately **never throws**. It runs inside
`evaluateItem`'s try block, so a throw would be stored as a failed eval — a
student would lose their feedback because we couldn't decide whose budget to
bill. On any error it logs and returns null (shared key). Five tests failed
until this was fixed, which is how the flaw surfaced.

## Handoff

`pengshi-usc/dso576-authoring-kit` — a private GitHub **template** repo. She
clicks "Use this template", gets a repo she owns, and runs `./push.sh check` /
`quiz NN` / `hw NN` / `whoami`. It carries a README, an `AGENTS.md` contract for
her coding agents, and validated examples kept OUTSIDE `banks/` so they can
never be published by accident. The tooling is NOT vendored — she clones
`dso576-apps` read-only, so there is exactly one copy of the validator.

`./push.sh whoami` answers "am I about to touch my content or his?" by listing
what the credential can see. The seeder also names its target before writing.

Map: `docs/AUTHORING_HANDOFF.md`. Operating steps: `docs/OPERATIONS.md` §21.

## Loose ends

- **Custom-role passwords are not in Supabase dumps/backups.** After a restore,
  `author_ya` exists but silently cannot log in until the password is re-set.
  Recorded in OPERATIONS §21 and the handoff doc.
- `SESSION_SECRET` is set on Vercel **Production but not Preview** — a
  pre-existing gap, unrelated to this work, but it means preview deploys can't
  sign cookies. Flagged to Peng, not changed.
- `icw_questions` (in-class questions) is still ONE global bank with no owner
  column. Out of scope here; splitting it per-instructor is a migration of
  similar size to 202618.
