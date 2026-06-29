# Practice Quiz App — Upgrade Plan (Fall 2026)

Status: **DRAFT for review** (4 review agents → revise → instructor approval → execute).
Date drafted: 2026-06-24.

This plan upgrades `apps/practice_quiz_demo/web` and lightly touches the two sibling apps
(`in_class_work_app`, `course_website`) so all three are USC-branded and cross-linked.

---

## 0. Confirmed decisions (from instructor)

1. **Content scope:** Build the full engine + all structure. Scaffold configs for all 13
   quizzes, **migrate existing `week1` → Quiz 1** as the tested working example, and
   **draft placeholder questions for Quizzes 2–13** (derived from unit objectives; instructor
   refines later). Question-bank authoring is delegated to agents in the execution phase.
2. **LLM:** **OpenRouter direct** (`OPENROUTER_API_KEY` + `OPENROUTER_MODEL`, default a cheap
   DeepSeek model). Calls structured for provider-side prefix caching.
3. **Access:** **One personal code per student.** DB stores each student's `section`. On login
   the app auto-routes to the active quiz from the section schedule. Debug codes pin a fixed quiz.
4. **Flow:** **Per-question commit → instant reveal** of correct answer + explanation (MCQ) or
   AI evaluation (short answer). Committed answers lock; closed interface (no paste) still applies.

Canonical app URLs (for cross-links):
- Practice Quiz: `https://dso576-practice-quiz.vercel.app` (Vercel project `dso576-practice-quiz`)
- In-Class Work: `https://dso576-in-class-work.vercel.app`
- Setup site: `https://dso576-setup.vercel.app`

---

## 1. USC theme + cross-app navigation (req #1)

**Goal:** All three apps share a USC banner that links to one another and clearly marks which app
you're on. Practice app gets a full re-theme; the other two are already USC-colored and only need
nav links added.

**Canonical color tokens** (copied from `apps/in_class_work_app/web/src/app/globals.css`):
```
--cardinal:#990000  --cardinal-dark:#6f0000  --gold:#ffcc00  --gold-soft:#fff4cc
--bg:#f5f5f6  --panel:#ffffff  --panel-2:#f0f1f3  --text:#1a1a1a  --muted:#5b6470
--border:#dadce0  --good:#1a7f37  --bad:#b3261e  --code-bg:#0b1220
```

**Shared nav component (copied into each app — they are 3 separate Next projects, no monorepo):**
- New file per app: `src/components/CourseNav.tsx` (practice + in-class) / `components/CourseNav.tsx`
  (course_website). Renders the `.brandbar` with:
  - Left: `USC DSO 576` brand.
  - Center/right: three links — **Setup**, **Practice Quiz**, **In-Class Work** — the current
    app's link styled **active** (gold underline), others normal.
- Links live in **one config object per app** so they're trivial to edit:
  - practice: `src/lib/courseApps.ts` → `{ setup, practice, inClass }` URLs + `current: 'practice'`.
  - in-class: `src/lib/courseApps.ts` → `current: 'inClass'`.
  - course_website: add `SIBLING_APPS` + `current: 'setup'` to existing `content/site.ts`.
- Shared `.brandbar` / `.header-nav` CSS added to each app's `globals.css` (practice gets the full
  USC variable block; in-class already has `.brandbar`, extend with `.header-nav`; course_website
  has `.site-header`, add the two external links there).

**Practice app re-theme:** Replace the dark-slate `:root` variables in
`apps/practice_quiz_demo/web/src/app/globals.css` with the USC light tokens above; adjust component CSS
(cards, buttons, MCQ choices, progress bar, code blocks) to the light palette. Keep Prism code
theme dark (code blocks stay `--code-bg`). Mount `<CourseNav current="practice"/>` in
`layout.tsx` so it appears on every page (student + admin).

**Edits to siblings:**
- `in_class_work_app`: add `CourseNav` (or extend existing `Brand` JSX in `StudentLive.tsx` +
  `AdminLive.tsx`) with the 3 cross-links + `.header-nav` CSS. Deploy.
- `course_website`: add the 2 external links (Practice Quiz, In-Class Work) to `Chrome.tsx`
  header nav, sourced from `content/site.ts`. Deploy.

---

## 2. Data model / schema migration

Migration file: `apps/practice_quiz_demo/db/migrations/2026xx_practice_v2.sql` (additive where possible;
`db/schema.sql` updated to the new canonical schema; `db/README.md` updated).

**`modules`** (one row per quiz): add
- `quiz_number int` (1–13), `description text` (skills + question-types blurb, shown after login),
- keep `blueprint`, `required_count` (homework target), `open_at`/`due_at` (now informational).

**`students`**: add
- `section text` null — `'mon_wed'` | `'tue_thu'` | null,
- `is_debug boolean default false`,
- `pinned_module_id uuid null references modules(id)` (debug students only),
- make `email` nullable (debug students have none).

**`access_codes`**: becomes **one per student**
- drop `module_id` and the `(student_id, module_id)` unique; add `unique(student_id)`.
- `code` stays globally unique. Debug rows hold the human-readable `DEBUG-01`…`DEBUG-13`.

**`attempts`**: now **one per (student, quiz)**
- add `module_id uuid not null references modules(id)`; replace `unique(access_code_id)` with
  `unique(access_code_id, module_id)`.
- `is_submitted`/`submitted_at` retained but de-emphasized (no single submit gate now); kept as
  "student marked this quiz done" if useful, else dropped. **Decision:** drop them — completion is
  measured by committed-response count.

**`attempt_questions`**: the persisted, stable, randomized ordering of the quiz's question pool for
this student.
- keep `attempt_id`, `question_id`, `order_index`; drop `slot_index`/`is_practice` (blueprint now
  only shapes ordering at selection time). `unique(attempt_id, question_id)`.

**`responses`**: per committed question — add
- `is_committed boolean default false`, `committed_at timestamptz`,
- `is_correct boolean null` (MCQ),
- `ai_evaluation jsonb null` (`{verdict, feedback_markdown}` for short answer),
- `ai_model text null`, `ai_evaluated_at timestamptz null`.
- keep `answer_text`, `selected_choice`. Drop `is_practice`.

**`questions`**: add optional
- `choice_explanations jsonb null` (per-wrong-choice rationale, pre-generated/cached for MCQ).
- instructor-only fields unchanged (`correct_choice`, `explanation`, `ideal_answer`, `rubric`) and
  still stripped from list endpoints; **revealed only for already-committed questions**.

RLS deny-all + service-role access pattern unchanged. `lib/strip.ts` updated: a separate
`toRevealQuestion()` that includes `correct_choice`/`explanation`/`ideal_answer`/`choice_explanations`
**only** for committed responses; `rubric` is **never** sent to the client (LLM-only).

**Migration of existing data:** `week1` → `quiz-01` (module slug rename + `quiz_number=1`,
add description). Existing students get `section` assigned (admin) and a single personal code minted.

---

## 3. Sections, 13 quizzes & schedule (req #2) + instructor control

**Schedule config (the "schedule I can alter"):** `apps/practice_quiz_demo/web/src/data/schedule.ts`
(version-controlled, heavily commented). Per section, a list of switch points:
```
mon_wed: [ {activeQuiz:1, from:'2026-08-24T00:00'}, {activeQuiz:2, from:'2026-08-31T12:30'},
           {activeQuiz:3, from:'2026-09-09T12:30'}, ... {activeQuiz:13, from:'2026-11-16T12:30'} ]
tue_thu: [ {activeQuiz:1, from:'2026-08-25T00:00'}, {activeQuiz:2, from:'2026-09-01T09:30'}, ... ]
```
- `from` = **Pacific wall-clock** local datetime (no offset). Default values derived from the
  syllabus quiz days × section meeting times (Mon/Wed 12:30, Tue/Thu 9:30). Quiz N's practice
  activates at the **class start of Quiz N-1** (so when Quiz 1's class starts, practice flips to
  Quiz 2), exactly as requested.
- **TZ-safe comparison:** server converts `now` → Pacific wall-clock components via
  `Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',...})` and compares as
  `YYYY-MM-DDTHH:mm` strings → no DST/offset bugs. New helper `lib/schedule.ts`:
  `activeQuizFor(section, now)`.

**Instructor manual override (the "I turn on which quiz"):** tiny `settings` table (or
`section_overrides`) editable from admin:
- per section: `forced_quiz_number int null`. If set, it wins over the schedule (e.g. "force Quiz 3
  now"); null = follow schedule. Admin page shows the computed-vs-forced active quiz per section and
  a dropdown to set/clear the override. This satisfies both "set the schedule" and "turn it on."

**Resolution order for a login:** debug pinned quiz → else section override → else schedule →
(fallback) lowest open quiz.

---

## 4. Access codes: personal, cached, debug (reqs #3, #9)

- **Personal code:** `lib/codes.ts` unchanged generator; `/api/session` now validates a code →
  resolves the student → resolves the **active module** (§3) → `ensureAttempt(student, module)` →
  sets `pq_session` cookie `{access_code_id, student_id}` (no fixed module; module resolved per
  request so it can flip when the schedule advances).
- **Browser caching (req #3):** on successful login, store the code in `localStorage`
  (`pq_code`). On load, if no valid session cookie but a cached code exists, auto-submit it
  (silent re-login). "Sign out / forget code" button clears both cookie + localStorage.
  *Tradeoff noted:* localStorage code is readable by XSS — acceptable for a low-stakes practice
  app and matches the "cache like a password" request; the privileged session stays HttpOnly.
- **Debug codes (req #9):** `DEBUG-01`…`DEBUG-13` (prefix configurable in seed script). Each maps
  to a virtual `is_debug` student with `pinned_module_id` = quiz N, `section=null`. Their active
  quiz never changes regardless of date → lets the instructor open any quiz's practice directly.
  Minted by a seed script `scripts/seed_debug_codes.py`.

---

## 5. Quiz flow: commit → reveal + LLM eval (req #4)

**Student loop (one question at a time):**
1. `GET /api/attempt` → active module + the next uncommitted question (client-safe, stripped) +
   running committed/required counts + module `description`.
2. Student answers (MCQ radio / short-answer textarea / coding editor with `InputsBox`).
3. `POST /api/commit {question_id, answer_text|selected_choice}` → writes a **committed** response
   (locked; idempotent — a committed question can't be re-committed), then computes the reveal:
   - **MCQ:** `is_correct`, `correct_choice`, `explanation`, optional per-choice rationale
     (`choice_explanations`, pre-generated). No runtime LLM call.
   - **Short answer:** one OpenRouter call (see below) → store `ai_evaluation`. One call per
     (student, question) since the answer is locked.
4. Reveal screen shows: their answer • correct answer / model answer • explanation / AI evaluation
   • "Next question" button. No back/edit.
5. Repeat until the pool is exhausted (§7).

**OpenRouter integration** (`lib/llm.ts`, server-only):
- Endpoint: `OPENROUTER_BASE_URL` (default `https://openrouter.ai/api/v1`), key `OPENROUTER_API_KEY`,
  model `OPENROUTER_MODEL` (default a cheap DeepSeek model; swappable to GLM etc. — exact model
  string confirmed at deploy).
- **Prompt structured for prefix caching:**
  - `system`: fixed grading instructions (identical for every call) → cacheable.
  - `user` prefix (stable per question across all students): `[QUESTION] … [MODEL ANSWER] …
    [RUBRIC] … [INPUTS] …`.
  - `user` suffix (variable): `[STUDENT ANSWER] …`.
  - Stable content first, student answer last → maximizes DeepSeek implicit prefix-cache hits
    across students answering the same question.
- Output: small JSON `{verdict: correct|partial|incorrect, feedback_markdown}` for clean,
  consistent rendering; fall back to raw text if JSON parse fails. `rubric` is used in the prompt
  but never returned to the browser.
- Failure handling: if the call errors, store a "could not evaluate — your answer is recorded"
  placeholder and allow a single manual retry; never block committing.

**MCQ per-choice rationale (cache):** offline enrichment script
`scripts/enrich_mcq_explanations.py` calls the LLM once per MCQ choice and writes
`choice_explanations` into the bank/DB. Runtime MCQ reveal is then free. Fallback = single
`explanation` field if not enriched.

---

## 6. Download everything (req #5)

`GET /api/download` rebuilt (`lib/download.ts`): at any point, returns a Markdown file containing,
for every **committed** question: the prompt, the student's response, the correct answer / model
answer + explanation, and the AI evaluation. (Now safe to include answers since they're revealed on
commit.) Filename `quiz-NN-<name>-<id>.md`. Button always visible in the student UI.

---

## 7. Pool exhaustion → generate-more prompt (req #6)

When the student has committed every question in `attempt_questions` (pool dry):
- Show a **"You've completed all available practice questions for Quiz N"** screen.
- Provide a **copyable prompt template** (stored in `src/data/generate-more-prompt.ts`, editable)
  that instructs the student to (a) click Download, (b) paste the downloaded markdown + the prompt
  into their own AI (school Gemini / ChatGPT / Codex) to generate more practice questions in the
  same style. The template references the quiz's skills/description and question types.
- `/api/practice-more` repurposed/retired: exhaustion is detected from `attempt_questions` vs
  committed count; no infinite server-side bank.

---

## 8. Question banks: format & 13 quizzes (req #7)

- Keep per-quiz JSON banks with `type`, `difficulty`, `topic_group`, attributes, `prompt`,
  MCQ `choices`/`correct_choice`/`explanation`, short-answer `ideal_answer`/`rubric`, optional
  `inputs`, optional `choice_explanations`. Unchanged shape (already good; just add
  `choice_explanations` + module `description`).
- **13 quizzes** `quiz-01`…`quiz-13`, each `data/quiz-NN.json` (config: label, description,
  blueprint, timing) + `data/mcqs-quiz-NN.json` (+ short-answer banks). Quiz→unit mapping:
  - Q1–Q2 → Unit 1 (Envision & Read); Q3–Q6 → Unit 2 (Decompose & Write);
    Q7–Q10 → Unit 3 (Validate); Q11–Q13 → Unit 4 (Refine).
- **Quiz 1** = migrated `week1` (real, tested). **Quizzes 2–13** = agent-drafted placeholder banks
  (~10–15 questions each, MCQ + short answer, with explanations/ideal answers/rubrics) for the
  instructor to refine. Generated by delegated agents in the execution phase.
- `data/_module-template.json` updated to the new fields; `scripts/seed_questions.py` updated for
  the new schema (description, choice_explanations, quiz_number) and a `--all` convenience to seed
  every `quiz-NN`.

---

## 9. Quiz descriptions on sign-in (req #8)

Each module's `description` (skills + question types) is returned by `/api/attempt` and shown on the
landing card after the student signs in (and on the reveal/exhaustion screens as a reminder), so
students know what the active quiz is preparing them for.

---

## 10. Admin UI changes (`AdminApp.tsx` + routes)

- **Students:** add `section` (Mon/Wed, Tue/Thu) on create/edit; bulk import via CSV
  (`name,email,section`). Mint one personal code per student; export CSV of codes.
- **Schedule/override:** a panel showing, per section, the schedule-computed active quiz and a
  dropdown to force a quiz (override) or revert to schedule.
- **Progress:** per-quiz table — committed count / required, last activity, per student; filter by
  section/quiz. (Replaces the old submit-status view.)
- **Debug:** list the `DEBUG-01..13` codes for quick access.

---

## 11. Data/code separation & customization (req #10.4)

Everything an instructor tweaks lives in **data/config files**, not code:
- **Colors:** CSS variables in `globals.css` (single block) — one place per app.
- **Cross-app links:** `lib/courseApps.ts` / `content/site.ts`.
- **Schedule:** `src/data/schedule.ts`.
- **Generate-more prompt:** `src/data/generate-more-prompt.ts`.
- **Questions & descriptions:** `data/quiz-NN.json` + bank JSON (seeded to DB).
- **LLM model/provider/prompt:** env vars + `lib/llm.ts` prompt template constants.
- **Debug prefix:** seed-script constant.

---

## 12. File-by-file change list

**Practice app — new:**
- `src/components/CourseNav.tsx`, `src/lib/courseApps.ts`
- `src/data/schedule.ts`, `src/data/generate-more-prompt.ts`
- `src/lib/schedule.ts`, `src/lib/llm.ts`
- `src/app/api/commit/route.ts` (replaces per-question save+submit semantics)
- `db/migrations/2026xx_practice_v2.sql`
- `scripts/seed_debug_codes.py`, `scripts/enrich_mcq_explanations.py`
- `data/quiz-02.json` … `data/quiz-13.json` (+ bank JSONs)

**Practice app — modified:**
- `src/app/layout.tsx` (mount CourseNav), `src/app/globals.css` (USC theme + nav CSS)
- `src/components/StudentApp.tsx` (sequential commit→reveal flow), `PromptView.tsx`,
  `CodeAnswer.tsx`, `InputsBox.tsx` (reveal states)
- `src/app/api/session/route.ts` (personal code → active module resolution)
- `src/app/api/attempt/route.ts` (next-question + counts + description + reveal payloads)
- `src/app/api/response/route.ts` → folded into `commit` (autosave-then-commit) or kept for draft
- `src/app/api/download/route.ts`, `src/lib/download.ts` (include answers + evals)
- `src/app/api/practice-more/route.ts` (exhaustion semantics)
- `src/lib/attempt.ts`, `lib/selection.ts` (full-pool stable ordering), `lib/strip.ts`
  (`toRevealQuestion`), `lib/auth.ts` (session payload), `lib/admin.ts`, `lib/types.ts`
- `src/components/AdminApp.tsx` + `api/admin/*` (sections, schedule override, per-quiz progress)
- `data/week1.json`→`data/quiz-01.json` (+ mcqs), `data/_module-template.json`
- `scripts/seed_questions.py`, `db/schema.sql`, `db/README.md`, `.env.example`, `PRD.md`, `README.md`

**In-class app — modified:** `src/components/StudentLive.tsx` + `AdminLive.tsx` (nav links),
`src/app/globals.css` (`.header-nav`), new `src/lib/courseApps.ts`.

**Course website — modified:** `components/Chrome.tsx` (2 external links), `content/site.ts`
(`SIBLING_APPS`), `app/globals.css` (external link styling if needed).

---

## 13. Env vars (additions)

Practice app (Vercel project env + `web/.env.local`):
- `OPENROUTER_API_KEY` (server), `OPENROUTER_MODEL` (e.g. `deepseek/deepseek-chat`),
  `OPENROUTER_BASE_URL` (default `https://openrouter.ai/api/v1`).
- (existing) `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SESSION_SECRET`,
  `ADMIN_PASSWORD`.
`.env.example` documents the new vars.

---

## 14. Testing

- Vitest unit tests: `lib/schedule.ts` (active-quiz resolution incl. DST boundary, override,
  debug pin), `lib/selection.ts` (stable full-pool ordering), `lib/strip.ts` (no rubric/leak;
  reveal only when committed), `lib/llm.ts` (message assembly + prefix order), `lib/download.ts`.
- Manual smoke: login with debug code → commit MCQ (correct/incorrect reveal) → commit short
  answer (AI eval) → download → exhaust pool → generate-more screen. Verify schedule flip via a
  forced override.

---

## 15. Deployment & rollout

1. Apply SQL migration to Supabase (Quiz-01 data migrated; seed Quizzes 2–13; seed debug codes).
2. Set new env vars in the `dso576-practice-quiz` Vercel project.
3. Deploy practice app (preview → verify → promote to production alias
   `dso576-practice-quiz.vercel.app`).
4. Deploy in-class + setup apps (nav links) so all three cross-link.
5. Verify the three banners link to each other and mark the active app.

---

## 16. Risks / notes

- **Integrity shift:** revealing answers in-app reverses the old PRD "never reveal in-app" rule.
  This is the intended new practice-with-feedback model; the in-person quiz remains the closed
  assessment. (Confirmed.)
- **LLM model id:** "DeepSeek V4 Flash" / "GLM 5.2" exact OpenRouter model strings are set via env
  and confirmed at deploy; default to a known cheap DeepSeek model.
- **localStorage code caching** is a minor XSS exposure (acceptable, documented).
- **Placeholder questions** for Q2–Q13 are drafts, clearly marked, for instructor refinement.
- **Schedule in a config file** requires redeploy to change defaults; the admin override covers
  same-day "turn it on" needs without redeploy.

---

## 17. Execution plan (agent-delegated, to save context)

- **Wave A (schema + libs):** migration SQL, `lib/schedule.ts`, `lib/llm.ts`, `lib/selection.ts`,
  `lib/strip.ts`, `lib/auth.ts`, types + their tests.
- **Wave B (API + flow):** session/attempt/commit/download/practice-more routes + StudentApp reveal
  flow + admin routes/UI.
- **Wave C (theme + nav):** practice re-theme + CourseNav in all 3 apps.
- **Wave D (content, parallel agents):** migrate week1→quiz-01; draft Quizzes 2–13 banks (one agent
  per quiz/unit); seed scripts + debug codes + MCQ enrichment.
- **Wave E:** tests, build, deploy all 3, verify cross-links + smoke flow.

Content drafting (Wave D) and re-theming (Wave C) are delegated to parallel agents; I keep
integration, schema, and the LLM/flow logic.
