# Practice Quiz v2 — Handoff

**Status:** code-complete, on branch `practice-quiz-v2`, open as **PR #15**
(`pengshi-usc/dso576-course-contents` → base `master`). Verified locally: `tsc`
clean, 50 vitest tests pass (1 live network test skipped), all three Next apps
build. **Not yet deployed and the DB has not been migrated** — those need infra
access (see "Remaining work").

This file is the complete context to finish the job. It is self-contained; you do
not need the prior chat. Read it top to bottom, then start at "Remaining work".

---

## 1. What this is

`apps/practice_quiz_demo/web` is a Next.js 15 (App Router, TS) app on Vercel, Supabase
Postgres reached **server-side only** via the service-role key (RLS is deny-all on
every table). It was a single one-shot quiz; **v2 turns it into the season-long
tool for all 13 weekly quizzes across two course sections**, with per-question
**commit → instant reveal** (AI grading of short answers in-app), USC branding, and
a shared nav linking the three sibling apps (`course_website`, `in_class_work_app`,
`practice_quiz_demo`).

Three separate Vercel projects / apps in this monorepo (no shared package):
- `course_website` → `dso576-setup.vercel.app` (label "Setup")
- `apps/practice_quiz_demo/web` → `dso576-practice-quiz.vercel.app` (label "Practice Quiz")
- `apps/in_class_work_app/web` → `dso576-in-class-work.vercel.app` (label "In-Class Work")

The two sections come from `tools/build_syllabi.py` `SECTIONS`: `16314` = Mon/Wed
12:30, `16313` = Tue/Thu 9:30. In v2 their ids are `mon_wed` / `tue_thu` (+ a
`debug` section). 13 quizzes map to 4 units: Q1–2 Envision, Q3–6 Decompose, Q7–10
Validate, Q11–13 Refine (`web/src/lib/quizzes.ts`).

---

## 2. Data model v2 (the core idea)

**The section is the unit of control.** `sections.current_module_id` is the quiz
its students see. A student's active quiz =
`coalesce(students.pinned_module_id, sections.current_module_id)` — real students
follow their section; debug students are pinned to a fixed quiz. Advancing a whole
section is **one `UPDATE sections set current_module_id=…`**.

Tables (canonical: `apps/practice_quiz_demo/db/schema.sql`; cutover:
`db/migrations/202608_practice_v2.sql`; ER diagram + notes: `db/README.md`):

- `modules` — one per quiz: `slug` (`quiz-01`..`quiz-13`), `quiz_number` (1–13,
  unique), `label`, `description` (shown on landing), `blueprint`, `required_count`.
  (v1's `open_at`/`due_at`/`next_slug`/`app_link` were dropped.)
- `sections` — `id` (`mon_wed`/`tue_thu`/`debug`), `label`, `is_real`,
  `current_module_id`. `is_real=false` for `debug`, which hides it from every
  roster/progress/export query.
- `students` — `name`, `email` (nullable, unique), `section_id`, `pinned_module_id`
  (non-null ⇒ debug pin wins via the coalesce).
- `access_codes` — **one per student** (`student_id` unique, `code` unique).
- `questions` — same shape + `choice_explanations` jsonb (per-choice MCQ rationale).
  Reveal-only cols: `correct_choice`, `explanation`, `choice_explanations`,
  `ideal_answer`. **`rubric` is NEVER sent to the client.**
- `attempts` — one per `(student_id, module_id)`.
- **`attempt_items`** — the v2 keystone; **merges v1's `attempt_questions` +
  `responses`**. The FULL module pool is persisted ordered on first attempt;
  `order_index < required_count` ⇒ "homework". Columns: `answer_text` /
  `selected_choice` (draft autosave), `is_committed` / `committed_at`,
  `is_correct` (MCQ), `verdict` (SA: correct|partial|incorrect), `ai_evaluation`
  jsonb, `ai_model`, `ai_evaluated_at`. Unique `(attempt_id, question_id)`.
- `eval_cache` — cross-student SA dedup, unique `(question_id, answer_hash)`.
- `export_responses` (view) — one indexed read joining everything for offline
  export; includes instructor-only cols (server/offline only; RLS protects it).

Two meters drive the UI: "Homework: N/required" (committed among the first
`required_count`) and "Practiced X of pool". **Exhaustion = every item committed**
→ the "generate more" screen (copying allowed there).

---

## 3. Request flow

- **Login** is module-less. `POST /api/session {code}` → `resolveStudentByCode`
  runs one join (access_codes→students→sections), resolves the active module via
  coalesce, `ensureAttempt` persists the full pool, sets a signed `pq_session`
  cookie carrying ONLY `access_code_id` (so a mid-session section flip is picked
  up without re-login). `DELETE /api/session` signs out. Code cached in
  `localStorage` (`pq_code`) for silent re-login.
- **Draft autosave:** `POST /api/response` (debounced; committed items are locked).
- **Commit:** `POST /api/commit {question_id}` is idempotent on (attempt,question).
  MCQ grades synchronously (returns `is_correct` + key + per-choice rationale).
  Short answer commits immediately (returns the model answer + `eval_status:pending`)
  and the LLM grade runs **async via `after()`**; the client polls
  `GET /api/evaluation?question_id=…`. `POST /api/evaluation {question_id}` is a
  manual re-eval (clears a failed marker, retries).
- **Download:** `GET /api/download` → Markdown of every committed item with the
  reveal (built from `export_responses`/reveal, so `rubric` never leaks).
- **Cron:** `GET /api/cron/advance-sections` (Vercel cron in `web/vercel.json`,
  every 15 min, guarded by `CRON_SECRET`) advances each real section to the quiz
  the DST-safe Pacific schedule says it should be on (forward-only, idempotent).
- **Admin** (`/admin`, password via `ADMIN_PASSWORD`): section switcher
  (`/api/admin/sections`), roster CSV import (`/api/admin/roster`), add student +
  mint code (`/api/admin/students`, `/api/admin/codes`), per-quiz progress
  (`/api/admin/progress?quiz=N&section=`), debug code list.

### Instructor-field boundary (`web/src/lib/strip.ts`)
- `NEVER_CLIENT = ['rubric']` — `assertNoNeverClient(payload)` hard-fails if it
  leaks; called in every student-facing route.
- `REVEAL_ONLY = ['correct_choice','explanation','ideal_answer','choice_explanations']`
  — hidden pre-commit, returned only inside `ItemReveal` after commit.
- `toClientQuestion()` (pre-commit) strips both tiers; `buildReveal()` adds the
  reveal-only fields back for committed items.

### LLM feedback (`web/src/lib/llm.ts` + `web/src/data/llm-config.ts`)
- **Short-answer FEEDBACK only — no grade/verdict, PLAIN-TEXT English (not JSON).**
  This is a practice tool, not a graded one: the model just tells the student
  what's right, what's wrong, and why. MCQ correctness is a deterministic
  `selected_choice === correct_choice` compare at commit (no LLM). The
  `attempt_items.verdict` / `eval_cache.verdict` columns are now unused (left
  nullable — no migration needed).
- All knobs are version-controlled in `llm-config.ts` (NOT env): an **ordered
  `models` fallback array** passed verbatim as OpenRouter's `models` (runtime
  failover on 429/5xx/refusal), temperature 0, max_tokens 500, the feedback
  system prompt (English-only; "reply with only the feedback, no reasoning/steps"
  — both proved load-bearing in testing). **Only `OPENROUTER_API_KEY` is a secret.**
- `buildMessages()` is pure (stable prefix first, `[STUDENT ANSWER]` last);
  `gradeShortAnswer()` returns the model's plain feedback text (no JSON parsing).
  `eval_cache` + ≤1-call-per-student are the real cost control (provider
  prefix-cache didn't fire on short prompts).
- ✅ Model chain **validated live** (`llm-config.test.ts` slug test passes):
  `qwen/qwen3.7-plus` (primary, ~$0.32/$1.28 per M) → `z-ai/glm-5.2` (quality
  fallback) → `google/gemini-3.1-flash-lite` (cheap, different-provider last
  resort). Chosen from a 12-model bake-off. Do NOT use `z-ai/glm-4.7-flash`
  (malformed output) or `google/gemini-3.5-flash` (truncates + over budget).

---

## 4. File map (where to look)

```
apps/practice_quiz_demo/
  db/schema.sql                         canonical v2 schema (idempotent)
  db/migrations/202608_practice_v2.sql  one-time v1→v2 cutover (GREENFIELD)
  db/README.md                          ER diagram + table notes
  data/_module-template.json            v2 module file template
  data/quiz-01.json + mcqs-quiz-01.json migrated from week1 (the TESTED example)
  data/quiz-02..13.json + mcqs-*        PLACEHOLDER drafts ("_draft": true)
  scripts/
    seed_questions.py        seed modules+questions from data/*.json (v2 columns)
    seed_roster.py           roster.csv (name,email,section) → 1 code each → codes.csv
    seed_debug_codes.py      DEBUG-01..13 pinned debug students
    enrich_mcq_explanations.py  one LLM call/MCQ → choice_explanations (resumable)
    pull_responses.py        records copies from export_responses (instructor-only)
    export_grades.py         responses.csv + summary.csv from export_responses
    grade_and_email.py       RETIRED stub (grading/email now in-app)
    db.py / answered.py / parsers.py   unchanged plumbing
  web/
    vercel.json              cron schedule
    src/data/{schedule,llm-config,generate-more-prompt}.ts
    src/lib/{quizzes,llm,attempt,strip,selection,admin,download,auth,types,...}.ts
    src/components/{StudentApp,AdminApp,CourseNav}.tsx
    src/app/page.tsx (module-less), layout.tsx (mounts CourseNav), globals.css (USC)
    src/app/api/{session,attempt,response,commit,evaluation,download}/route.ts
    src/app/api/cron/advance-sections/route.ts
    src/app/api/admin/{login,students,codes,progress,sections,roster}/route.ts
apps/in_class_work_app/web/...  + CourseNav.tsx + lib/courseApps.ts (nav only)
apps/course_website/...         + CourseNav.tsx + content/site.ts COURSE_APPS (nav only)
```

Removed in v2: `api/submit`, `api/practice-more` (and v1's `attempt_questions` /
`responses` tables, `is_submitted`, `slot_index`, `is_practice`).

---

## 5. Env vars

Web app (Vercel project `dso576-practice-quiz`):
`NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SESSION_SECRET`,
`ADMIN_PASSWORD`, `OPENROUTER_API_KEY`, `CRON_SECRET`. (`NODE_ENV` is set by Vercel.)

Offline scripts (`scripts/.env` or repo `.env`): `DATABASE_URL` (direct Postgres),
`OPENROUTER_API_KEY` (for `enrich_mcq_explanations.py`), `BANKS_DIR` (optional,
points at the external short-answer interview banks `seed_questions.py` parses;
defaults to a sibling `mock interviews/` dir — those banks are NOT in this repo).

---

## 6. How to verify locally

```bash
cd apps/practice_quiz_demo/web
npm install
npx tsc --noEmit -p tsconfig.json     # type-check (expect clean)
npx vitest run                        # 50 pass, 1 skipped (live OpenRouter slug test)
SESSION_SECRET=x NEXT_PUBLIC_SUPABASE_URL=https://x.supabase.co \
  SUPABASE_SERVICE_ROLE_KEY=x npx next build   # builds without a live DB
```
Tests cover: `schedule` (Pacific DST + a drift-guard asserting switch dates match
`tools/build_syllabi.py`), `selection` (full-pool order + exhaustion), `strip`
(rubric never leaks; reveal only after commit), `llm` (stable-prefix-first +
tolerant JSON), `download`, plus existing `cookies`/`answered`/`PromptView`.

Sibling apps build too: `cd apps/in_class_work_app/web && npm install && npx next build`;
same for `course_website`.

---

## 7. Remaining work to finish the job

Ordered. Items 1–3 are required to ship; 4–5 are quality.

### 1. Merge PR #15
`gh pr merge 15 --squash` (or via GitHub). Nothing else here depends on infra.

### 2. Migrate + seed the database (GREENFIELD — no live student data to preserve)
The migration **drops** v1 attempt/response tables and recreates the model. Run
against the production Supabase `DATABASE_URL`:
```bash
psql "$DATABASE_URL" -f apps/practice_quiz_demo/db/migrations/202608_practice_v2.sql
cd apps/practice_quiz_demo/scripts
uv run seed_questions.py --all          # seeds quiz-01..13 (needs BANKS_DIR for SA banks)
uv run seed_debug_codes.py             # DEBUG-01..13
# Fall roster (name,email,section with section ∈ {mon_wed,tue_thu}):
uv run seed_roster.py --roster roster.csv     # → codes.csv
```
Note: `seed_questions.py --all` needs the external short-answer banks at `BANKS_DIR`
for the `python-coding`/`agentic`/etc. short-answer slots. quiz-02..13 are
MCQ-heavy placeholders that reuse week1's exact SA strata, so they seed if the
banks are present. If the banks aren't available, either (a) point `BANKS_DIR` at
them, or (b) temporarily set those quizzes' blueprints to MCQ-only.

### 3. Configure Vercel + validate the LLM config
- Set the 6 env vars (§5) on `dso576-practice-quiz`. `CRON_SECRET` must match the
  `Authorization: Bearer` the Vercel cron sends; confirm the cron from
  `web/vercel.json` registers after deploy.
- **Validate model slugs** (one bad slug 400s every grade):
  `cd apps/practice_quiz_demo/web && OPENROUTER_API_KEY=… npx vitest run src/lib/llm-config.test.ts`
  (the skipped test checks every slug against OpenRouter `/models`). Fix
  `src/data/llm-config.ts` if any fail. Then smoke a real short-answer commit and
  confirm `eval_status` goes pending → done with sensible feedback.
- Redeploy the two sibling apps so the new CourseNav ships; confirm all three
  banners cross-link and mark the active app (desktop + mobile ≤560px).

### 4. Manual smoke (use DEBUG-NN codes)
Cached login → MCQ commit (correct + incorrect reveal) → SA commit (instant model
answer, async grade, force a failure → "couldn't evaluate" + re-eval) → both
progress meters → download (with/without commits) → exhaust the pool → generate-more
screen. Admin: import a 2-row roster, mint+download codes, **advance a section** and
confirm students flip (and the cron advances a behind section), per-quiz progress
excludes debug, one-query export from `export_responses`.

### 5. Replace placeholder content
`data/quiz-02.json..quiz-13.json` (+ `mcqs-quiz-NN.json`) are agent-drafted
placeholders flagged `"_draft": true`. Write real questions per the unit mapping
(§1). Run `enrich_mcq_explanations.py --module quiz-NN` to generate per-choice MCQ
rationales. quiz-01 (migrated from week1) is the trustworthy example to mirror.

---

## 8. Risks / gotchas

- **Branch-scoped:** all v2 lives on `practice-quiz-v2`; `master` still has the v1
  single-quiz app until PR #15 merges.
- **Greenfield assumption:** the migration drops attempt/response tables. Confirmed
  there was no real student/attempt data. Do NOT run it if production has gained
  real attempts since — it would need a real backfill instead.
- **Sections need a real roster:** existing/Fall students get sections via
  `seed_roster.py` / admin CSV import (`name,email,section`). The migration only
  seeds the three section rows + assigns quiz-01 as each section's start.
- **`after()` async eval** can be lost on a cold start; `GET /api/evaluation`
  re-kicks a still-pending grade, so it's self-healing — keep that behavior.
- **In-app reveal is intentional** (practice-with-feedback); the in-person quiz
  stays the closed assessment. Anti-cheat copy-blocking on question content stays;
  only the generate-more screen unblocks copying.
- The plan from the design session lived in the cloud sandbox and is gone — this
  file supersedes it. A pre-review draft may still sit at
  `apps/practice_quiz_demo/UPGRADE_PLAN.md`; THIS handoff is authoritative.
