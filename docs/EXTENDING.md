# Extending the app

Three recipes, in rising order of effort. All scripts run from `scripts/`
with `uv run <script.py>`; all web tests with `cd web && npm test`.

## 1. Add or revise a quiz

Quiz content is file-owned: `data/quiz-NN.json` (module config + blueprint +
short-answer sources) and `data/mcqs-quiz-NN.json` (the MCQ bank). The DB is
just a projection of these files.

**The flexibility contract.** Per-week question-type mixes are free — a week
may be MCQ-only, short-answer-only, or any mix, and the mix may change while
the quizzes are being designed. A week needs only the banks its blueprint
actually draws from (mcq slots → `data/mcqs-quiz-NN.json`; short-answer
`python-coding` slots → `data/banks/quiz-NN/round2.md`; every other
short-answer slot → `round1.md`) — missing unneeded banks are not an error
and produce no placeholder warnings. New question TYPES (a third kind beyond
`mcq`/`short_answer`) follow the registry fanout at the end of this section,
after which blueprint slots may use the new type unchanged.

**Quick path — add ONE question to an existing week**

1. Edit the week's file: short-answer → `data/banks/quiz-NN/round1.md` or
   `round2.md` (format spec: [`data/banks/README.md`](../data/banks/README.md));
   MCQ → `data/mcqs-quiz-NN.json`. New question = new `source` id; revision =
   same id (see the same-source rule below).
2. `uv run seed_questions.py --dry-run --module quiz-NN` — validate, no DB.
3. `uv run seed_questions.py --module quiz-NN` (for a new/changed MCQ, follow
   with `enrich_mcq_explanations.py --module quiz-NN`).

**Add a new quiz module**

1. Copy `data/_module-template.json` → `data/quiz-NN.json`; fill `label`,
   `quiz_number`, `description`, `sources`, `blueprint` (delete the
   `_README`/`_comment_*` keys). Blueprint slots are
   `{slot, type, topic_group, difficulty}`; `required_count` = blueprint
   length = the homework target.
2. If the blueprint has mcq slots, write `data/mcqs-quiz-NN.json`: array of
   `{id, type:"mcq", topic_group, difficulty, prompt, choices:[{id,text}],
   correct_choice, explanation}` — each item's `id` becomes the DB `source`
   key; 2–6 choices (4 is the norm). Namespace NEW source ids per module
   (e.g. `Q14-MCQ-01`) so ids stay unique and greppable; the old per-module
   ids (`MCQ-01`, `R1-Q7`, …) remain valid — never rename an existing one
   (that's a new question; see the same-source rule below). A blueprint with
   no mcq slots needs no mcqs file; mcq slots with no file fail loudly.
3. If the blueprint has short-answer slots, author those banks **per week**:
   `data/banks/quiz-NN/round1.md` and/or `round2.md` — the bank markdown
   format is specced in [`data/banks/README.md`](../data/banks/README.md)
   (a README alone doesn't count as a bank), and only the round(s) the
   blueprint draws from are required. While a NEEDED per-week file doesn't
   exist, seeding falls back to the shared **placeholder** bank for that
   round (`general/general-sample.md`,
   `whiteboard-coding/whiteboard-coding-sample.md`) and warns loudly per quiz,
   plus an end-of-run count of quizzes still on placeholders — those shared
   samples are slated for deletion once all weeks have real content. An
   explicit `sources` entry in `data/quiz-NN.json` overrides both (a missing
   explicit path is a hard error).
4. `uv run seed_questions.py --module quiz-NN` (validates blueprint strata,
   fails loudly on gaps; short-answer banks come from `BANKS_DIR`, default
   `data/banks/` in this repo).
5. `uv run enrich_mcq_explanations.py --module quiz-NN` (needs
   `OPENROUTER_API_KEY`; fills per-choice rationales; resumable).
6. Add the quiz's row(s) to `data/quiz_schedule.csv` if not already there →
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
  - an MCQ whose `choices` or `correct_choice` changed gets its
    `choice_explanations` NULLed — just re-run
    `enrich_mcq_explanations.py --module quiz-NN` afterwards to refill the
    per-choice rationales (enrich fills NULL rows);
  - a question whose `prompt`/`ideal_answer`/`rubric` changed has its
    `eval_cache` rows deleted, so nobody is served an LLM grade cached
    against the pre-revision question.

Then re-seed: `uv run seed_questions.py --module quiz-NN` (or `--all`;
`--dry-run` first validates the files without touching the DB).

**Add a quiz question type** (a third kind beyond `mcq` / `short_answer`)

All type-specific lib behavior is data-driven from ONE registry:
`web/src/lib/quiz/questionTypes.ts` (which answer column it uses, the commit
gate, sync-at-commit vs async-LLM grading, client-question and reveal shaping,
pool display rank, download label). The `QuestionType` union derives from its
keys, so `strip.ts`, `attempt.ts`, `selection.ts`, and `download.ts` need no
edits. Adding a type touches:

1. `web/src/lib/quiz/questionTypes.ts` — one new registry entry;
   `questionTypes.test.ts` — add the id to the expected list and cover the
   entry's invariants (the generic per-entry suite runs automatically).
2. **DB**: a migration widening the `questions.type` check constraint
   (+ `db/schema.sql`). The registry test hardcodes the constraint's value
   list, so it fails until both sides agree.
3. **UI**: the answer input + reveal rendering switches in
   `web/src/components/quiz/AnswerInput.tsx` and `Reveal.tsx` (entry point
   `QuizApp.tsx`; and the history renderers `me/MePage.tsx`,
   `admin/StudentDossier.tsx` if they show the type) — the UI deliberately
   keeps explicit per-type switches.
4. **Seeding**: `scripts/seed_questions.py` — extend the known-type validation
   and per-type field checks for the bank/blueprint files; blueprint slots in
   `data/quiz-NN.json` may then use the type.
5. **Offline "answered" definition**: `scripts/answered.py` (`is_answered`)
   must match the registry entry's `hasAnswer` — they are kept in sync by
   convention (a comment pins them to each other).
6. Only if the type grades via the async LLM pipeline: the grading prompt in
   `web/src/lib/quiz/llm.ts` is short-answer-shaped today and would need a
   per-type variant. `download.ts`'s Markdown body is also worth a look if the
   type isn't text-answer-shaped (the heading label is already registry-driven).

## 2. Add a section or instructor

Core config is file-owned in `data/`:

1. `data/instructors.json` — add `{id, name, email, github_org, sort_order}`
   (a NEW instructor also needs their GitHub org created, with
   `GITHUB_PROVISION_TOKEN`'s owner as an admin member, and the org name in
   `github_org`).
2. `data/sections.json` — add
   `{id, instructor_id, meeting_days, meeting_time, section_number, label,
   is_real}`. The section `id` is opaque and permanent; `meeting_days` +
   `instructor_id` key the quiz schedule.
3. `data/quiz_schedule.csv` — 13 rows for the new
   `(instructor_id, meeting_days)` track if it doesn't exist yet.
4. `data/calendar.csv` — the new section's calendar rows (copy a sibling
   section's block and adjust; keyed by `section_id, sort_order`).
5. Sync: `uv run seed_core.py --dry-run` → `uv run seed_core.py`, then
   `uv run import_core.py` for the calendar. (`seed_core.py` never touches
   `enrollment_open` or `current_module_id`.)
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
   `web/src/app/api/admin/student/[id]/route.ts`).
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
   transaction + [DATA_MODEL.md](DATA_MODEL.md) + `check_rls.py`.
6. **Definition of done** (the contract in the root `CLAUDE.md`): read the
   relevant doc first; behavior change ⇒ tests in the same change; schema
   change ⇒ migration + DATA_MODEL.md + check_rls.py; professor-facing
   change ⇒ OPERATIONS.md; `npm test` + `npm run build` green; dated log in
   `development/log/`; runtime change verified end-to-end.
