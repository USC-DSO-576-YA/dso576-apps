# Extending the app

Three recipes, in rising order of effort. All scripts run from `scripts/`
with `uv run <script.py>`; all web tests with `cd web && npm test`.

## 1. Add or revise a quiz

Quiz content is file-owned: ONE authoring file per module,
`data/ps-quiz-NN.json` — envelope (`slug`, `quiz_number`, `label`,
`description`, `draws`, `route_labels`) + `questions`, each a markdown
`prompt` plus ordered `parts` carrying their answer `key`/`explanation`
INLINE. The DB is just a projection of these files: the seeder key-splits
every question into the student-safe `parts` column and the reveal-only
`answer_key` column. The authoring contract — the six part kinds, Accept
semantics, worked examples per bank family, the exact validation errors — is
[QUIZ_BANK_SPEC.md](QUIZ_BANK_SPEC.md) (+ the machine schema
`data/quiz.schema.json`). The spec is self-contained on purpose: it is the
handoff artifact for the content agent in the course_contents repo, which
generates seed-ready per-module files against it.

**The flexibility contract.** Question shapes are free per part — a question
is any prompt + any mix of the six kinds
(`choice`/`multi_select`/`table`/`blanks`/`text`/`code`), so a module may
mix auto-only, hybrid, and open questions freely. There is no stored
question `type`: facets (auto-only / has-async-eval / coding) derive from
the parts. New part KINDS (a seventh kind) follow the registry fanout at
the end of this section, after which authoring files may use the kind
unchanged.

**Quick path — add ONE question to an existing week**

1. Edit `data/ps-quiz-NN.json`: add a question object — `source` = bank id
   `NN-QNN`, `route` (must appear in `draws`/`route_labels`), spoiler-free
   `title`, `prompt`, `parts` with inline keys, `rubric` iff it has open
   text/code parts — per [QUIZ_BANK_SPEC.md](QUIZ_BANK_SPEC.md). New
   question = new `source` id; revision = same id (see the same-source rule
   below).
2. `uv run seed_questions.py --dry-run --module ps-quiz-NN` — JSON Schema + the
   14 semantic checks, no DB.
3. `uv run seed_questions.py --module ps-quiz-NN`.

**Add a new quiz module**

1. Write `data/ps-quiz-NN.json` per the spec (copy a sibling file's envelope):
   `draws` = `[{route, count}]` — the size of **one sample quiz**
   (`required_count` is seeder-computed = Σ count = S, the per-sample size).
   The per-route counts feed the seeder's satisfiability checks, NOT runtime
   composition: at runtime the route-rotation dealer
   (`web/src/lib/quiz/selection.ts`) deals every labeled route into samples,
   so there are no practice-only routes (a count of 0 stays schema-legal but
   only declares the route). The homework/participation target is
   R = min(S × expected_samples, pool) — expected samples and any per-quiz
   size override are runtime settings on the `/admin` Quizzes tab's "Sample
   quiz settings" card ([OPERATIONS.md](OPERATIONS.md) §2b); `route_labels`
   must cover every route present. Then the questions (or hand the spec to
   the content agent and review its output).
2. `uv run seed_questions.py --dry-run --module ps-quiz-NN`, then without
   `--dry-run` (`--all` seeds every data file with a `"questions"` envelope
   key).
3. Add the quiz's row(s) to `data/quiz_schedule.csv` if not already there →
   `uv run seed_core.py`.

**Revise questions — THE SAME-SOURCE RULE**

Revise in place **under the same `source` id**. The upsert key is
`(module_id, source)`:

- Same source id → the existing row is updated; student history stays intact.
- Renamed/new source id → a NEW question; the old one stays in the pool.
  That's fine — but **never add a prune/delete step**: `attempt_items`
  cascade-delete from `questions`, so deleting a question erases student
  answers. Also note past /me history renders against the live `questions`
  row, so an in-place revision changes how old attempts display (accepted).
- **Both stale-content invalidations are automatic** — the seeder handles
  them in the same transaction as the upsert, no manual SQL:
  - a question where any of `(prompt, parts, answer_key, rubric)` changed
    has its `eval_cache` rows deleted, so nobody is served an LLM grade
    cached against the pre-revision question (over-invalidation is cheap;
    auto-only questions have no cache rows);
  - an `answer_key` change additionally **re-grades committed items' auto
    parts** (via the `scripts/grading.py` mirror of `parts.ts`) — the
    reveal renders from the STORED `part_correct`, so stored grades and
    displayed marks can never disagree.

Then re-seed: `uv run seed_questions.py --module ps-quiz-NN` (or `--all`;
`--dry-run` first validates the files without touching the DB).

**Add a part kind** (a seventh kind beyond
`choice`/`multi_select`/`table`/`blanks`/`text`/`code`)

All kind-specific lib behavior is data-driven from ONE registry:
`PART_KINDS` in `web/src/lib/quiz/parts.ts` (parseAnswer validation, the
`isAnswered` commit gate, `grade` presence ⇔ auto-graded, the `clientConfig`
allowlist, `renderMd` for downloads/exports, the reveal shaping). The
`PartKind` union derives from its keys, so `strip.ts`, `attempt.ts`,
`selection.ts`, and `download.ts` need no edits — and there is no DB change
(parts are jsonb; the write-time gate is the schema + seeder). Adding a kind
touches:

1. `web/src/lib/quiz/parts.ts` — one new `PART_KINDS` entry (config + key
   types, the spec functions, an `assertStudentSafeParts` allowlist);
   `web/src/lib/quiz/parts.test.ts` — the per-kind matrices (parseAnswer
   accept/reject incl. oversize, grading normalization if auto, `isAnswered`
   boundaries, clientConfig leak-freedom).
2. **Schema**: add the kind to `data/quiz.schema.json` (the `kind` enum + a
   config/key branch) — the registry↔schema pin test in `parts.test.ts`
   fails until both sides agree.
3. **UI**: one component `web/src/components/shared/quiz-parts/<Kind>Part.tsx`
   serving BOTH surfaces (input when `reveal === null`, post-commit marks
   otherwise — the `PartProps` contract in
   `web/src/components/shared/quiz-parts/props.ts`), dispatched from
   `PartView.tsx`; cover it in `parts-components.test.tsx`. `/quiz`, `/me`
   history, and the admin dossier all render through the same component —
   no parallel switches to update.
4. **Seeding**: `scripts/seed_questions.py` — per-kind semantic checks if
   the kind needs them (key↔blank coverage, id hygiene, …) +
   `test_seed_questions.py`; and a new §3 section in
   [QUIZ_BANK_SPEC.md](QUIZ_BANK_SPEC.md) (config/key/commit gate/grading/
   reveal + a worked example) so the content agent can author it.
5. **Offline mirrors**: add cases to the shared fixtures file
   `web/src/lib/quiz/fixtures/answered-fixtures.json` — consumed by BOTH
   `parts.test.ts` and `scripts/test_answered.py` (one source of truth, two
   runners) — and extend `scripts/answered.py` / `scripts/grading.py` if the
   kind is auto-graded.
6. Only if the kind grades via the async LLM pipeline (no `grade`): check
   the prompt assembly + marker sanitizing in `web/src/lib/quiz/llm.ts`
   (student-text-last layout) and the eval-cache key `openAnswersHash` in
   `web/src/lib/quiz/parts-server.ts`.

## 2. Add a section or instructor

Core config is file-owned in `data/`:

1. `data/instructors.json` — add `{id, name, email, github_org, sort_order}`
   (a NEW instructor also needs their GitHub org created; the org name goes in
   `github_org` and is the org the §9 invite block invites students
   to at the flip — there is no provisioning token anymore).
2. `data/sections.json` — add
   `{id, instructor_id, meeting_days, meeting_time, section_number, label,
   is_real}`. The section `id` is opaque and permanent; `meeting_days` +
   `instructor_id` key the quiz schedule. **No handle-space implications** —
   handles are global and random; a new section just has its accounts minted
   into it (`scripts/provision_codes.py --sections`, keyed by section
   id — see [OPERATIONS.md](OPERATIONS.md) §4).
3. `data/quiz_schedule.csv` — 13 rows for the new
   `(instructor_id, meeting_days)` track if it doesn't exist yet.
4. `data/calendar.csv` — the new section's calendar rows (copy a sibling
   section's block and adjust; keyed by `section_id, sort_order`).
5. Sync: `uv run seed_core.py --dry-run` → `uv run seed_core.py`, then
   `uv run import_core.py` for the calendar. (`seed_core.py` never touches
   `current_module_id`; `enrollment_open` no longer exists — dropped by the
   de-identification migration.)
6. **Admin password for a new instructor**: the scope union, login mapping,
   and preview owners all derive from `web/src/lib/core/instructors.ts`
   (`INSTRUCTOR_IDS`). A third instructor means: append the id to that array
   and set `ADMIN_PASSWORD_<ID>` in Vercel — the tests
   (`auth/session.test.ts`, `core/preview.test.ts`) loop the array, so they
   cover the new id automatically.
7. `hw_weeks` rows need nothing — they auto-create with defaults on first
   read/visit (`ensureDefaultWeeks`).

## 3. Add a page / area

1. **Where the logic goes**: a new lib area `web/src/lib/<area>/` (or an
   existing one). Layer rules are enforced by `web/src/lib/layers.test.ts`:
   feature areas import only `core/` + foundations (`db.ts`, `http.ts`,
   `auth/`), never each other; new top-level lib dirs must be added to its
   `FEATURE_AREAS` list or the guard throws. Cross-area composition happens
   in the route file (see the dossier route,
   `web/src/app/api/admin/account/[id]/route.ts`).
2. **Routes**: page at `web/src/app/<url>/page.tsx`; APIs under
   `web/src/app/api/<area>/…/route.ts` with `requireStudent`/`requireAdmin`
   as the first line inside `guard()`; admin writes scope-check via
   `canActOnSection` BEFORE touching data. Strip instructor-only fields from
   any payload carrying question data (`quiz/strip.ts` / `class/strip.ts`).
3. **CSS**: a new `web/src/styles/<area>.css`, everything scoped under a
   single `.<area>-area` class on the page wrapper; import it in
   `web/src/app/layout.tsx` after the shared files. Reuse tokens; gold text
   only via `--gold-ink`.
4. **Nav**: add the tab to `web/src/components/shared/TopBar.tsx` if students
   need it; a landing card in `web/src/app/page.tsx` if it deserves one.
5. **Tests**: colocated `*.test.ts` for the lib logic (pure functions
   preferred — see `hw/currentWeek.ts` for the pattern) and a route test for
   auth/scope/strip behavior. New tables ⇒ migration + RLS in the same
   transaction + [DATA_MODEL.md](DATA_MODEL.md) + `check_rls.py`. A table that
   references `accounts` (directly or transitively) also joins the enforced
   de-identification set — keep it free of identity/time-of-day columns and run
   `check_deident.py`.
6. **Definition of done** (the contract in the root `CLAUDE.md`): read the
   relevant doc first; behavior change ⇒ tests in the same change; schema
   change ⇒ migration + DATA_MODEL.md + `check_rls.py` AND `check_deident.py`;
   professor-facing change ⇒ OPERATIONS.md; `npm test` + `npm run build` green;
   dated log in `development/log/`; runtime change verified end-to-end.
