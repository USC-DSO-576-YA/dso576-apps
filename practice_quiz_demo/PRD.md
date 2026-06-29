# PRD — DSO 576 Practice Quiz App

> This PRD is written to be implemented **cold**, with no access to the author. Where the course
> vision doc ([`../course_vision_updated.md`](../course_vision_updated.md)) is marked `[TBD]` (including its own
> "Practice App" section), **this PRD is the source of truth** and supersedes it.

## 1. Purpose & context

A web app that lets students practice for the weekly **in-class, closed-book quizzes** in
DSO 576 ("Algorithmic Thinking with Python: AI-Assisted Analytics", USC Marshall MSBA).

The app serves two jobs at once:

1. **Student-facing**: deliver weekly practice questions in a closed-book interface that actively
   prevents copy/paste, so students build the mental model they need to direct AI well (the real
   quizzes are closed-book, closed-computer).
2. **Instructor-facing / homework tracking**: log every response to a database. Completing the
   week's required questions *is* the homework. The instructor later pulls the data locally,
   batch-grades for effort/completion in Claude Code, and generates a personalized feedback email
   per student that also carries next week's access code and app link.

This repo (`practice_quiz_demo/`) is a **working demo of one week** that proves the end-to-end
flow. Build it so the same codebase is reused every week (one deployment, content tagged by week)
— not re-deployed weekly.

---

## 2. Decisions already made (do not re-litigate)

| Decision | Choice |
|---|---|
| **Deployment model** | **One reusable app**, single Vercel deployment. Week is a parameter/field; new content is seeded each week. URL is stable and carries a `week` id (`?week=1`). |
| **Database** | **Supabase Postgres** (matches course stack; easy local pull). |
| **Demo question bank** | Seed all of Round 1 (56 short-answer general Qs) + Round 2 (58 whiteboard problems, loaded as short-answer) + ~30 authored multiple-choice "predict the output / debug this snippet" questions. ≈ 144 questions for the demo week. |
| **Access codes** | **Both**: a seed script bulk-loads a roster file, *and* a password-gated admin page can add students, generate codes, and view completion. |
| **Submit semantics** | **Hard submit locks all.** An explicit Submit finalizes answers (read-only) and enables Download. Continuing afterward is a separate, non-graded **practice-more** mode. |
| **Question delivery** | **Stratified random per student (NOT full randomization).** Each week has a fixed **blueprint** pinning structure — count per type, topic mix, per-slot difficulty — so every student's quiz is **equivalent**: same MCQ/short-answer counts, comparable topics, **identical difficulty sum**. Randomization happens only *within* a slot's stratum. See §7. |
| **Answer reveal** | Fully closed-book. Students **never** see correct answers — not short-answer ideal answers/rubrics, **nor MCQ correct options/explanations** — in the app or in their download. Correct answers are revealed **only later, in the weekly feedback email** (§13). Instructor-only fields never reach the client. |
| **Offline workflow** | **Build the grading/email scripts too**: the local pull → batch-grade → feedback-email-draft pipeline is part of this deliverable. |
| **Tech stack** | App: **Next.js (App Router, TypeScript)** on Vercel, deployed via the Vercel MCP; **`@supabase/supabase-js`** server-side only. Offline scripts: **Python, managed with `uv`**, connecting to Supabase Postgres directly. |

---

## 3. Roles

- **Student**: enters an access code, answers their generated quiz, edits answers, submits,
  reviews their own answers, downloads their Q&A as Markdown, optionally practices more.
- **Instructor (admin)**: seeds questions/roster, defines the weekly blueprint, generates codes,
  monitors completion, runs the offline grading + email pipeline.

---

## 4. Architecture & configuration

```
Student browser ──▶ Next.js app (Vercel) ──▶ Supabase Postgres
                       │  - validates access code, manages session cookie
                       │  - runs stratified selection, persists the student's question set
                       │  - serves questions with instructor-only fields stripped server-side
                       │  - records responses, handles submit/lock, builds download
                       │  - /admin (password-gated)
                       ▼
Instructor laptop (Claude Code, Python via uv):
   seed_questions.py · seed_roster.py · pull_responses.py · grade_and_email.py
   (connect to Supabase Postgres directly via DATABASE_URL)
```

### Data-access & security model (resolves RLS ambiguity)
- **Enable Row Level Security on every table with NO public policies (deny-all).** No data is
  reachable with the anon key.
- **The anon key is never used and never shipped to the browser.** The only credential that
  touches data from the app is the **service-role key, held server-side only** (API routes /
  server actions). `NEXT_PUBLIC_SUPABASE_URL` alone is inert without a key.
- Instructor-only columns (`ideal_answer`, `rubric`, MCQ `correct_choice`/`explanation`) are
  **never** included in any client-bound payload, in any app state (not even after submit). They
  are read only by the server (download builder excludes them) and by the offline scripts.

### Environment variables
| Var | Where | Purpose |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | client+server | Supabase project URL (inert without a key) |
| `SUPABASE_SERVICE_ROLE_KEY` | server only | Privileged DB access for API routes |
| `SESSION_SECRET` | server only | HMAC key for signing the student session cookie |
| `ADMIN_PASSWORD` | server only | Admin login secret (`/admin`) |
| `DATABASE_URL` | offline scripts only (`.env`) | Supabase Postgres connection string (direct) for the Python scripts |
| `ANTHROPIC_API_KEY` | offline scripts only (`.env`) | Used by `grade_and_email.py` if it calls the API directly (see §13) |

Secrets are set in Vercel project env (app) and a local `.env` (scripts). A `.env.example`
listing all of the above (no values) must be committed.

---

## 5. Data model (Supabase Postgres)

Column names are a recommendation; keep the shape. All tables have RLS enabled, deny-all.

- **weeks**: `id`, `week_number`, `label`, `blueprint` (jsonb, §7), `required_count` (int —
  **derived = number of blueprint slots**, stored for convenience, validated to match),
  `app_link` (stable deployment URL with `?week=N`; populated by seed/admin — see §16 S12),
  `open_at` (timestamptz), `due_at` (timestamptz).
- **students**: `id`, `name`, `email`.
- **access_codes**: `id`, `student_id` → students, `week_id` → weeks, `code` (text, unique,
  random — see §16 for format), `created_at`. One code per student per week; the code is the only
  student credential.
- **questions**: `id`, `week_id` → weeks, `type` (`short_answer` | `mcq`), `prompt` (text),
  `source` (unique id, e.g. `R1-Q1`, `R2-Q14`, `MCQ-07`), `choices` (jsonb, MCQ only — see §6
  shape), `correct_choice` (text, MCQ only, **instructor-only**), `explanation` (text, MCQ only,
  **instructor-only**), `ideal_answer` (text, short-answer, **instructor-only**),
  `rubric` (text, **instructor-only**), `topic` (fine tag from the source bank),
  `topic_group` (coarse group for stratification, §6), `difficulty` (smallint, scale in §6).
- **attempts**: `id`, `access_code_id` → access_codes (unique), `started_at`, `submitted_at`
  (null until submit), `is_submitted` (bool). Exactly one attempt per access code.
- **attempt_questions**: `id`, `attempt_id` → attempts, `question_id` → questions,
  `slot_index` (smallint, **nullable** — the blueprint slot for graded rows; null for
  practice-more), `order_index` (smallint, display order within its phase), `is_practice` (bool).
  The student's selected set is **persisted here at attempt start** so it never changes on reload.
  Unique on (`attempt_id`, `question_id`).
- **responses**: `id`, `attempt_id` → attempts, `question_id` → questions, `answer_text` (text,
  short-answer) or `selected_choice` (text choice id, MCQ), `is_practice` (bool, mirrors
  attempt_questions), `updated_at`. Unique on (`attempt_id`, `question_id`); upserted on autosave.
  Exactly one of `answer_text` / `selected_choice` is populated per row (by question `type`); the
  other is null.

**Grading boundary**: the graded set is `attempt_questions.is_practice = false` and their
responses. Practice-more rows are stored but not graded.

**"Answered" is defined as**: short_answer → `trim(answer_text).length ≥ 1`; mcq → a
`selected_choice` is present. This single definition is used everywhere (progress indicator,
Submit gate, admin completion view, grading). The UI may *warn* on very short short-answers
(< ~10 chars) but still counts them as answered.

---

## 6. Question bank, tags & seeding

### Sources (paths relative to this PRD file)
- Round 1 — general knowledge, **56** short-answer Qs (`## Q1` … `## Q56`):
  `../../mock interviews/general/general-sample.md`
- Round 2 — whiteboard coding, **58** problems (`## Problem 1` … `## Problem 58`), loaded as
  short-answer "write/describe your approach":
  `../../mock interviews/whiteboard-coding/whiteboard-coding-sample.md`

Both files begin with a **coverage-map table** (one row per question) giving a topic tag and a
difficulty, then per-question sections with sub-headings. Parse both.

### Heading → column mapping (per source)
For each question section, map sub-content to columns:
- **`prompt`** (student-facing): R1 = the **Question** text (incl. any shown snippet). R2 = the
  **Problem** statement **plus its Sample input / Expected output** blocks (the student needs the
  I/O to answer).
- **`ideal_answer`** (instructor-only): the **Ideal answer** section.
- **`rubric`** (instructor-only): the **Rubric** section, **plus** "Likely bad answers" and any
  "Grading notes / follow-up probes" folded in (concatenated under labeled subheaders).
- **`source`**: R1 → `R1-Q<n>` from `## Q<n>`; R2 → `R2-Q<n>` from `## Problem <n>`. MCQ → the
  `id` field in the MCQ data file (e.g. `MCQ-07`). `source` is globally unique across all three.

### Difficulty scale (integer) and what the banks actually contain
Scale: `easy=1, medium=2, medium-hard=3, hard=4`. **The banks do not contain every level** — the
seeder maps the literal label; `easy` is reserved for authored content only. Verified availability
(use this matrix when authoring a blueprint — a slot may only target a non-empty cell):

| topic_group | source | diff 2 (medium) | diff 3 (medium-hard) | diff 4 (hard) |
|---|---|---|---|---|
| `python-core` | R1 | 8 | 0 | 0 |
| `agentic` | R1 | 18 | 0 | 17 |
| `data-eng` | R1 | 6 | 0 | 3 |
| `cross-cutting` | R1 | 2 | 0 | 2 |
| `python-coding` | R2 | 29 | 21 | 8 |
| `mcq-predict-output` | authored | ≥3 | ≥3 | (author as needed) |
| `mcq-debug` | authored | ≥3 | ≥3 | (author as needed) |

(Empirically derived from the coverage maps; R1 has only medium/hard, R2 has medium/medium-hard/hard.)

### topic_group assignment
- **R1** → derive from its coverage-map topic tag prefix: `Python core…` → `python-core`,
  `Agentic…` → `agentic`, `Data eng & delivery…` → `data-eng`, `Cross-cutting…` →
  `cross-cutting`. Keep the full tag in `topic`.
- **R2** → its topic column is freeform pandas-skill text with none of the coarse tags; map **all
  58 R2 problems to a single `topic_group = python-coding`**, keeping the freeform text in `topic`.
- **Authored MCQs** → `mcq-predict-output` or `mcq-debug`.
Strata are `(type, topic_group, difficulty)`.

### Authored MCQ data file (ship it — it is a hard dependency)
The ~30 MCQs are a committed file `data/mcqs-week1.json` (array). Each item:
```jsonc
{
  "id": "MCQ-07",
  "type": "mcq",
  "topic_group": "mcq-predict-output",   // or "mcq-debug"
  "difficulty": 2,                         // integer
  "prompt": "What does this print?\n\n```python\n...\n```",
  "choices": [                             // EXACTLY 4, single-select
    {"id": "a", "text": "..."},
    {"id": "b", "text": "..."},
    {"id": "c", "text": "..."},
    {"id": "d", "text": "..."}
  ],
  "correct_choice": "b",                   // a choice id (instructor-only)
  "explanation": "..."                     // instructor-only
}
```
Content: early-course Python (syntax, lists/dicts, loops, slicing, dtypes/nulls, basic
pandas/numpy). **Guarantee ≥3 questions in each stratum the demo blueprint uses**:
`mcq-predict-output@2`, `mcq-predict-output@3`, `mcq-debug@2`, `mcq-debug@3` (so ≥12 of the ~30
are pinned; the rest add variety). Exactly 4 choices, single correct.

`choices` is stored verbatim; **choice order is NOT shuffled** at display, so choice ids map
stably to positions. `selected_choice`/`correct_choice` store the choice **id**, never an index.

### `seed_questions.py`
Parses both banks + `data/mcqs-week1.json`, inserts into `questions` for a `week_id` with
`topic`, `topic_group`, integer `difficulty`. Idempotent (upsert on `source`). **Validates the
week's blueprint**: for every slot's stratum `(type, topic_group, difficulty)`, assert ≥1
matching question (recommend ≥2) and that `required_count == len(blueprint)`; **fail loudly**
otherwise.

---

## 7. Quiz blueprint & stratified selection

**Why:** each student's question set is random *but equivalent*. Two students get the same exam
shape and same total difficulty; only the specific questions differ. Full randomization is
rejected.

### Blueprint schema (`weeks.blueprint`, jsonb)
An array of **slot** objects; every student answers exactly one question per slot, so the array
*is* the graded quiz. Rules: `slot` is 1-indexed and contiguous; all four keys required; one
question per slot; `required_count = len(blueprint)`.
```jsonc
{ "slot": 1, "type": "mcq", "topic_group": "mcq-predict-output", "difficulty": 2 }
```
- `type`: `"mcq"` | `"short_answer"`
- `topic_group`: one of the groups in §6
- `difficulty`: integer 1–4, **must reference a non-empty stratum** (see §6 matrix)

Because each slot fixes `type`, `topic_group`, `difficulty`, these are **identical across all
students**: MCQ/short-answer counts, the topic-group mix, and the **sum of difficulty**.

### Selection (server, once at attempt creation; then persisted = source of stability)
Stability comes from **persistence in `attempt_questions`**, not from seeded RNG — so plain
server-side randomness is fine and there is no cross-language reproducibility requirement.
```
for slot in blueprint (in order):
    candidates = SELECT id FROM questions
                 WHERE week_id = :week AND type = slot.type
                   AND topic_group = slot.topic_group
                   AND difficulty = slot.difficulty
                   AND id NOT IN (already-chosen for this attempt)
                 ORDER BY id            # deterministic candidate set
    if candidates empty: widen difficulty within same topic_group (±1, then ±2);
                         log a warning (the §6 validator should make this never happen)
    pick = random element of candidates
    insert attempt_questions(question_id=pick, slot_index=slot.slot, is_practice=false)
# display order: random permutation of the chosen rows, written to order_index
```
Two students may share a specific question; what's guaranteed is equal structure and difficulty
sum. The set and order are written once and reused on every resume.

### Practice-more selection
After submit only. Draws **one** unused question at a time (random across the week's bank,
blueprint ignored), appends an `attempt_questions` row with `slot_index = null`,
`is_practice = true`, next `order_index`. When the bank is exhausted, show a friendly "no more
questions this week" state. Correct answers remain hidden in practice-more too.

### Demo blueprint (Week 1) — validated against the §6 matrix
| slot | type | topic_group | difficulty |
|---|---|---|---|
| 1 | mcq | mcq-predict-output | 2 |
| 2 | mcq | mcq-predict-output | 3 |
| 3 | mcq | mcq-debug | 2 |
| 4 | mcq | mcq-debug | 3 |
| 5 | mcq | mcq-predict-output | 2 |
| 6 | short_answer | python-coding | 2 |
| 7 | short_answer | python-coding | 3 |
| 8 | short_answer | python-core | 2 |
| 9 | short_answer | agentic | 4 |
| 10 | short_answer | data-eng | 4 |

5 MCQ + 5 short-answer; `required_count = 10`; **difficulty sum = 27 for every student**. Every
slot maps to a non-empty stratum in the §6 matrix.

---

## 8. Sessions & authentication

### Student session (access code)
- The student submits an access `code` for the week. Server looks it up in `access_codes` for the
  `?week` in the URL.
- On success: ensure an `attempt` exists (create + run §7 selection on first time), then set an
  **HTTP-only, Secure, SameSite=Lax signed cookie** `pq_session` containing `{access_code_id,
  week_id}`, signed with `SESSION_SECRET`. Cookie lifetime = until the week's `due_at`.
- **Resume** = valid `pq_session` cookie present (no re-entry needed); otherwise the student
  re-enters the code. Every student API route reads and verifies the cookie; the raw code is not
  re-sent after the initial exchange.
- The code is the only credential (acceptable for a low-stakes practice tool); the instructor
  controls distribution.

### Code/week edge cases (all return clear UI, never a stack trace)
| Case | Behavior |
|---|---|
| Unknown / malformed code | Friendly "invalid code" on the entry screen. |
| Missing or unknown `?week` | Friendly "this link is invalid" page. |
| Code belongs to a different week than `?week` | Friendly "this code isn't for this week." |
| Before `open_at` | "This week isn't open yet." |
| After `due_at` | Quiz is **read-only**: existing answers viewable, no edits/submit; practice-more disabled. |
| Attempt already submitted | Land directly on the **review** screen (read-only) with the download + practice-more options. |

### Admin authentication
- `/admin` shows a login form; password is POSTed and compared to `ADMIN_PASSWORD` with a
  **constant-time compare**. On success, set an HTTP-only signed `pq_admin` cookie.
- **Every `/api/admin/*` route independently verifies `pq_admin`** (not just the page). No admin
  mutation endpoint is reachable without it.

---

## 9. API surface (Next.js route handlers)

All student routes require a valid `pq_session` cookie except `POST /api/session`. All admin
routes require `pq_admin`. Responses **omit instructor-only fields** everywhere.

| Method & path | Auth | Request | Response / effect |
|---|---|---|---|
| `POST /api/session` | none | `{ week, code }` | Validates code (§8), creates/resumes attempt, sets `pq_session`. Returns attempt status (`is_submitted`, counts) or an error code. |
| `GET /api/attempt` | session | — | The student's persisted questions in `order_index` order (prompt, type, `choices` for MCQ — **no keys**), plus their saved answers, progress, `is_submitted`, week timing. |
| `POST /api/response` | session | `{ question_id, answer_text? , selected_choice? }` | Upserts the response (autosave). Rejected if attempt is submitted (for graded rows) or week past `due_at`. |
| `POST /api/submit` | session | — | Allowed only when all graded slots are "answered" (§5). Sets `is_submitted`, `submitted_at`; idempotent (re-submit is a no-op). |
| `GET /api/download` | session | — | Returns the Markdown (§10 format) built server-side, **no keys**. |
| `POST /api/practice-more` | session | — | Requires submitted attempt + week open. Adds one practice question (§7) and returns it. |
| `POST /api/admin/login` | none | `{ password }` | Constant-time check; sets `pq_admin`. |
| `POST /api/admin/students` | admin | `{ name, email }` | Insert student. |
| `POST /api/admin/codes` | admin | `{ week, student_ids[] }` | Generate unique codes; returns them. |
| `GET /api/admin/progress` | admin | `?week` | Per-student `answered/required_count` + submitted flag. |

---

## 10. Student flow (end to end)

1. **Enter access code** at `/?week=1`. Server validates (§8) and creates/resumes the attempt
   (selection persisted on first creation). Edge cases per §8.
2. **Answer questions** one at a time in `order_index` order. `short_answer` → textarea; `mcq` →
   4 radio options (stored choice order). Each change **autosaves** via `POST /api/response`
   (debounced ~800 ms and on blur/navigation).
3. **Navigate & edit** freely before submit; progress shows `answered / required_count` using the
   §5 "answered" definition.
4. **Submit (hard lock)** enables once all graded slots are answered. Submit makes graded answers
   **read-only**.
5. **Review & download.** Student reviews their questions and **their own answers only — no
   correct answers shown** (not MCQ, not short-answer). **Download** returns
   `week1-<name>.md` (questions + the student's own answers, no keys) to feed to their own AI.
6. **Practice more (non-graded).** One additional question at a time per §7; stored
   `is_practice = true`; excluded from the graded download (optionally appended under a clearly
   labeled "Extra practice" section); keys still hidden.

### Download Markdown format (no correct answers anywhere)
- Header: student name, week, date, count answered.
- Short-answer item: prompt + `Your answer:` + the student's text. **No key.**
- MCQ item: prompt + the 4 options + `Your choice:` (the option text they picked). **No correct
  choice, no explanation.**
- Filenames are sanitized (slugify name; spaces/punctuation → `-`); on collision append a short
  suffix.

---

## 11. Anti-cheating / copy-paste prevention

Deterrents, not security — make the lazy copy-into-AI path inconvenient.

- Attach handlers to the **question container only** (never document-global, so the student's
  answer textarea stays fully usable, including select-all/edit within it):
  - disable context menu (right-click) on question content;
  - block `copy`/`cut`/`dragstart` and selection on question content (`user-select: none`);
  - block copy/cut keyboard shortcuts when focus is on question content.
- Optionally block **paste into the answer textarea** (prevents pasting AI output back in); this
  is allowed because students type their own answers.
- Dev-tools shortcuts (F12, Ctrl/Cmd+Shift+I/J/C) and view-source: attempt to intercept but
  **treat as best-effort/cosmetic** — browsers cannot reliably prevent these. Document this.

**Accepted limitation:** screenshots / phone photos cannot be stopped; acceptable because the
graded quizzes are closed-book. The app's job is habit-building, not DRM.

---

## 12. Admin (instructor) page

Route `/admin`, authenticated per §8. Minimal but functional:
- Add students (name, email).
- Generate per-week access codes for selected students (random, unique).
- View completion: per student, `answered / required_count` and submitted yes/no for the week.

These mirror the seed scripts; the page is for quick edits and monitoring.

---

## 13. Offline pipeline (local, Python via uv, run in Claude Code)

Scripts in `practice_quiz_demo/scripts/`, managed with `uv` (a `pyproject.toml` pins deps).
They connect to **Supabase Postgres directly via `DATABASE_URL`** (recommended: SQLAlchemy +
`psycopg`, consistent with the course stack) and use the stdlib `csv` module for roster I/O.
Credentials come from a local `.env` (§4). All scripts take `--week` and are idempotent.

- **`seed_roster.py`**: reads `roster.csv` (`name,email`), upserts students, generates one unique
  access `code` per student for the given week, and writes `codes-week<N>.csv` (`name,email,code`)
  for emailing.
- **`seed_questions.py`**: see §6 (loads banks + `data/mcqs-week1.json`, sets
  topic/topic_group/difficulty, validates the blueprint strata, fails loudly on gaps). A stratum
used by *k* blueprint slots needs ≥*k* distinct questions (the §7 demo uses
`mcq-predict-output@2` twice → needs ≥2, satisfied by the ≥3 MCQ guarantee).
- **`pull_responses.py`**: pulls the week's **graded** responses and writes **one Markdown file
  per student** to `out/week<N>/<student>.md`, containing the questions, the student's answers,
  **and the instructor-only ideal answers/rubrics + MCQ keys** (this file is instructor-side, for
  grading context).
- **`grade_and_email.py`**: for each student, assembles a **prompt bundle** (their questions +
  answers + keys + rubric) and a feedback-email **template**, then produces a personalized
  **feedback-email draft** per student. **This email is the only place correct answers are
  revealed** — for each missed MCQ / weak short-answer include the correct/ideal answer and
  explanation. Each email also embeds **next week's access code and app link** (so
  `seed_roster.py --week N+1` must be run first to mint those codes). The script may either (a)
  emit the bundles for **Claude in Claude Code** to fill interactively, or (b) call the Anthropic
  API directly using `ANTHROPIC_API_KEY` (model: a current Claude model). Output:
  `out/week<N>/emails/<student>.md` drafts. **Sending is manual / via the Gmail MCP** — drafting
  is the scripted part. Define which mode (a or b) is implemented; default to (a) for the demo.

---

## 14. Demo scope (what to build & ship now)

- One week: **Week 1**, with the §7 demo blueprint (10 slots, difficulty sum 27).
- Seed: full R1 (56) + R2 (58) + `data/mcqs-week1.json` (~30, with the guaranteed strata).
- A sample `roster.csv` (~10 students) and their generated codes.
- Full student flow (§10), session/auth (§8), API (§9), copy-paste defenses (§11), admin (§12).
- All four offline scripts (§13), runnable against the live Supabase project.
- Tests for the load-bearing logic (§16): selection invariants and instructor-field stripping.
- Deploy to Vercel via the Vercel MCP; confirm the live URL works end to end with a test code.

**Acceptance:** a fresh person can (1) open `/?week=1`, (2) enter a seeded code, (3) get a
10-question quiz matching the blueprint (same shape & difficulty sum as any other student,
different questions), with copy/paste blocked, (4) submit once all 10 are answered, (5) review
their own answers with **no correct answers shown**, (6) download their Markdown (their answers
only, no keys), (7) practice more; and the instructor can run the four scripts to seed, pull, and
draft feedback emails (the drafts being the only place correct answers appear). The §6 validator
must pass against the demo blueprint.

---

## 15. Out of scope (for the demo)

- Multi-week content-management UI beyond §12 (new weeks are seeded via scripts).
- Automatic email **sending** (drafting only; sending is manual / via Gmail MCP).
- Mobile-optimized layout (desktop-first; the course requires a laptop).
- Bulletproof anti-cheating (screenshots/photos are out of reach by design — §11).

---

## 16. Non-functional details, edge cases & open parameters

**Autosave**: debounce ~800 ms and flush on blur/navigation; upsert keyed on
(`attempt_id`,`question_id`); show a small "saved" indicator; on save failure show a retry toast
and keep local state.

**Empty / error states to implement**: zero questions seeded for a week; attempt with no
responses yet; autosave network failure; download with nothing answered (disabled with a hint);
admin with empty roster; practice-more bank exhausted; any API error → friendly message, never a
raw error.

**Testing (minimum)**: (1) stratified selection — every student gets the blueprint's type/topic
counts and the exact difficulty sum; no duplicate question within an attempt; (2) the
instructor-field-stripping boundary — no API/client payload ever contains `ideal_answer`,
`rubric`, `correct_choice`, or `explanation`; (3) submit gate respects the "answered" definition.

**S12 app_link source of truth**: there is one stable deployment URL; `weeks.app_link` is that
URL + `?week=N`. Populate it when seeding the week (or via admin); it must not drift from the
actual deployment.

**Open parameters (instructor sets per week; demo defaults given):**
| Parameter | Demo default | Notes |
|---|---|---|
| Blueprint | §7 demo table (5 MCQ + 5 short-answer) | Defines structure + difficulty sum; `required_count` derived. |
| Difficulty scale | easy=1, medium=2, medium-hard=3, hard=4 | Integer; only non-empty strata (§6 matrix) may be targeted. |
| Authored MCQs | ~30 in `data/mcqs-week1.json` | Exactly 4 choices, single-select; ≥3 per used stratum. |
| Roster size (demo) | ~10 | Sample only. |
| Access-code format | 8 chars, unambiguous set (e.g. Crockford base32, no 0/O/1/I) | Unique per student per week. |
| Short-answer "answered" threshold | ≥ 1 char (warn < ~10) | Counts toward completion. |
