# Code Outline & Architecture — DSO 576 Practice Quiz App

This is the **map of the codebase**: what the pieces are, how they fit together,
and where to go when you need to change something. It is written for whoever
inherits this project (a TA or instructor who can read code but didn't write it).

- New here? Read this file top to bottom once — it takes ~10 minutes.
- Want to **run / deploy** it? See [`README.md`](./README.md) (setup steps).
- Want the **product spec / requirements**? See [`PRD.md`](./PRD.md) (source of truth).
- Want **file-by-file detail**? Each subsystem has its own README, linked below.

---

## 1. What the app is, in one paragraph

A single, reusable web app that gives DSO 576 students a **closed-book
practice quiz**. One deployment serves every **module** — the URL carries
`?module=<slug>`. A "module" is one content unit (a week, a topic like
`vibe-coding`, anything) identified by a string **slug** that equals its data
file prefix and the URL param. A student enters an access code, gets a
**stratified-random but equivalent** quiz
(everyone gets the same shape and the same total difficulty, but different exact
questions), answers with autosave, submits once (hard lock), then can review
**their own** answers and download them — but **never sees the correct answers**
in the app. Instructors use an offline Python toolchain to seed content, mint
codes, pull responses, and draft personalized feedback emails (the **only** place
correct answers are revealed). All content lives in Supabase Postgres.

---

## 2. The three subsystems

The repo is three cooperating parts. Each has a dedicated README with the
file-by-file reference and "edit here to change X" pointers.

| Subsystem | Folder | What it is | Detail doc |
|---|---|---|---|
| **Web app** | [`web/`](./web/) | Next.js (App Router, TypeScript) — the student & admin UI plus the server API. Deployed to Vercel. | [`web/README.md`](./web/README.md) |
| **Offline toolchain** | [`scripts/`](./scripts/) | Python (managed by `uv`) — seeding, roster/codes, response pull, feedback emails. Run from a laptop, never deployed. | [`scripts/README.md`](./scripts/README.md) |
| **Database** | [`db/`](./db/) | The Postgres schema (7 tables) and its deny-all security posture. | [`db/README.md`](./db/README.md) |

Supporting folders: [`data/`](./data/) holds each module's **blueprint** and the
authored **MCQs** (JSON) as `data/<slug>.json` + `data/mcqs-<slug>.json` (start
from `data/_module-template.json`); the long-form interview question banks live
*outside* this repo and are referenced by the seed script (see
`scripts/README.md`).

---

## 3. Architecture at a glance

```mermaid
flowchart LR
  subgraph Browser
    SA["StudentApp.tsx"]
    AA["AdminApp.tsx"]
  end
  subgraph Web["Next.js on Vercel — web/"]
    API["API route handlers<br/>src/app/api/*"]
    LIB["lib/* domain logic<br/>selection · attempt · strip · auth"]
  end
  DB[("Supabase Postgres<br/>7 tables · RLS deny-all")]
  subgraph Offline["Python toolchain — scripts/ (uv)"]
    SEED["seed_questions<br/>seed_roster"]
    PULL["pull_responses"]
    GRADES["export_grades"]
    MAIL["grade_and_email"]
  end
  BANKS[/"interview banks +<br/>data/&lt;slug&gt;.json + data/mcqs-&lt;slug&gt;.json"/]

  SA -->|fetch JSON| API
  AA -->|fetch JSON| API
  API --> LIB --> DB
  BANKS --> SEED --> DB
  DB --> PULL --> MAIL
  DB --> GRADES
```

**The one rule that explains the security design:** the browser never talks to
the database. It only calls our own API routes. Those routes use a privileged
**service-role** key server-side and are responsible for *stripping* every
instructor-only field (correct answers, rubrics) before responding. The database
itself has Row-Level Security enabled with **no policies**, so the public/anon
key can read nothing. See [`db/README.md`](./db/README.md#security-model).

---

## 4. The student request lifecycle

What happens from login to submit. Each arrow is a real API route in
`web/src/app/api/`.

```mermaid
sequenceDiagram
  participant S as Student (browser)
  participant API as Next.js API
  participant DB as Postgres
  S->>API: POST /api/session {module, code}
  API->>DB: validate code · create/resume attempt
  Note over API,DB: First time only → run stratified<br/>selection and PERSIST it into<br/>attempt_questions (= stability)
  API-->>S: Set-Cookie pq_session (HMAC-signed)
  S->>API: GET /api/attempt
  API->>DB: load the persisted question set
  Note over API: strip.ts removes all keys/rubrics here
  API-->>S: questions + saved answers + progress
  loop as the student types
    S->>API: POST /api/response (autosave)
    API->>DB: upsert into responses
  end
  S->>API: POST /api/submit
  API->>DB: gate: are ALL graded slots answered?
  API-->>S: locked → can review OWN answers only
```

**Why the quiz is stable across reloads:** the random selection is computed
**once** and saved into the `attempt_questions` table. Every later load just
reads that table — there is no seeded RNG to reproduce. This is the single most
important design decision; see the [glossary](#6-key-concepts-glossary).

---

## 5. The offline pipeline (instructor side)

```mermaid
flowchart TD
  A["general-sample.md<br/>whiteboard-coding-sample.md<br/>data/&lt;slug&gt;.json + data/mcqs-&lt;slug&gt;.json"] --> B["seed_questions.py<br/>(parsers.py)"]
  B --> C[("questions + modules")]
  R["roster.csv"] --> D["seed_roster.py"] --> E[("students + access_codes")]
  E --> F["codes-&lt;slug&gt;.csv (email these)"]
  C --> G["students answer in the app"]
  G --> H[("responses")]
  H --> I["pull_responses.py"] --> J["out/&lt;slug&gt;/*.md<br/>(with keys + rubric)"]
  H --> M["export_grades.py"] --> N["out/&lt;slug&gt;/responses.csv + summary.csv<br/>(MCQs auto-graded)"]
  J --> K["grade_and_email.py"] --> L["out/&lt;slug&gt;/emails/*.md<br/>(feedback drafts)"]
```

Details and exact commands: [`scripts/README.md`](./scripts/README.md).

---

## 6. Key concepts (glossary)

These ideas recur throughout the code. Understanding them is most of
understanding the app.

- **Module** — one content unit identified by its **slug** (= the `data/<slug>.json`
  file prefix = the `?module=<slug>` URL param). Replaces the old numeric "week".
  Adding one is **pure data** — see the runbook.
- **Blueprint** — an array of *slots* for a module (`data/<slug>.json`). Each slot
  fixes a `type`, `topic_group`, and `difficulty`. The blueprint **is** the
  graded quiz; everyone's quiz has the same slots, so totals are identical.
  Code: `web/src/lib/types.ts` (`BlueprintSlot`).
- **Stratified selection** — for each slot, pick one random question matching
  that slot's stratum. Pure function in `web/src/lib/selection.ts`.
- **Attempt persistence = stability** — the picks are saved in
  `attempt_questions`; reloads read them back. `web/src/lib/attempt.ts`.
- **"Answered" parity** — one definition of "answered" used by the progress
  bar, the submit gate, admin completion, and grading. It is duplicated *on
  purpose* in two languages and they must stay in sync:
  `web/src/lib/answered.ts` ⇄ `scripts/answered.py`.
- **Instructor-only stripping** — `correct_choice`, `explanation`,
  `ideal_answer`, `rubric` must never reach the browser. Centralized in
  `web/src/lib/strip.ts`; `assertNoInstructorFields` is a runtime backstop.
- **Coding questions & copyable inputs** — R2 "python-coding" short-answers show
  a code editor (`CodeAnswer.tsx`) and a copyable **inputs box**
  (`InputsBox.tsx`). The inputs are pre-converted to runnable Python at seed
  time by `scripts/parsers.py`; everything else in a question is non-copyable by
  design (anti-cheat).
- **Auth** — students get a signed `pq_session` cookie, admins a `pq_admin`
  cookie; both are HMAC-signed with `SESSION_SECRET` and carry an embedded
  expiry. `web/src/lib/cookies.ts` + `web/src/lib/auth.ts`.
- **RLS deny-all** — see [`db/README.md`](./db/README.md#security-model).

---

## 7. How to change things (runbook)

Common edits, with the file(s) to touch. Per-file pointers also live in each
subsystem README.

| I want to… | Do this |
|---|---|
| **Add a new module** | **Pure data — no code.** Create `data/<slug>.json` (blueprint + timing, optional `sources`/`next`) and optionally `data/mcqs-<slug>.json` (start from `data/_module-template.json`). Run `seed_questions.py --module <slug> --app-link <url>` (or `--all`), then `seed_roster.py --module <slug>`. `seed_questions.py` is multi-module: `--module <slug>` reads `data/<slug>.json`; `--all` seeds every `data/<slug>.json`. |
| **Add / edit questions** | Edit the source banks or `data/mcqs-<slug>.json`, then re-run `seed_questions.py --module <slug>`. Upsert key is `(module_id, source)`, so edits are safe and idempotent. *Already-started attempts keep their persisted question set.* |
| **Change a module's mix / difficulty** | Edit the `blueprint` array in `data/<slug>.json`, re-run `seed_questions.py --module <slug>`. To make it affect students who already started, **reset their attempts** (see below). |
| **Change selection / widening logic** | `web/src/lib/selection.ts` (pure; covered by `selection.test.ts`). |
| **Change what counts as "answered"** | Edit **both** `web/src/lib/answered.ts` and `scripts/answered.py` (keep identical). |
| **Extract & grade student entries** | `export_grades.py --module <slug>` (or `--all`) → `out/<slug>/responses.csv` + `summary.csv`. MCQs are auto-graded; fill the blank short-answer score columns by hand, or use `grade_and_email.py`. |
| **Adjust copy/paste / anti-cheat messages** | `web/src/components/StudentApp.tsx` — `BLOCK_MESSAGES` and `blockHandlers`. |
| **Change how coding inputs become Python** | `scripts/parsers.py` — `_extract_inputs` / `_table_to_df`. Re-seed after. |
| **Change the access-code format** | `web/src/lib/codes.ts` (and `scripts/seed_roster.py` `generate_code`, kept in sync). |
| **Change the feedback LLM provider** | `grade_and_email.py` mode (b) reads `LLM_PROVIDER` (`anthropic` default, or `openai` for OpenAI / OpenRouter / a gateway). Or use the default mode (a) with a Claude/Codex/ChatGPT **subscription** — no key. See `scripts/README.md`. |
| **Rotate secrets** | Update `.env` (scripts) and Vercel env vars. Changing `SESSION_SECRET` invalidates all active student/admin sessions. |
| **Deploy a new version** | `cd web && vercel deploy` then `vercel alias set <new-url> dso576-quiz-demo.vercel.app` (re-pointing the stable alias is required after every deploy). See `web/README.md`. |
| **Reset one attempt / a whole module** | Delete rows in `attempts` (cascades to `attempt_questions`/`responses`). See `db/README.md`. |
| **Edit the feedback-email wording** | `scripts/email_template.md`. |

---

## 8. Tech stack & why (for the next maintainer)

- **Next.js (App Router) + TypeScript** — one framework for both the UI and the
  server API; deploys to Vercel with zero config. All DB access is server-side
  in route handlers.
- **Supabase Postgres** — managed Postgres. We use only the database (not
  Supabase Auth); access is via the service-role key from the server.
- **Python + `uv`** — the offline scripts mirror the course's own stack
  (pandas/SQLAlchemy), so students/TAs see familiar tools. `uv` handles the venv
  and deps reproducibly.
- **No heavy auth library** — access codes + small HMAC-signed cookies
  (`node:crypto`) keep the surface tiny and dependency-free.
- **Tests** — Vitest covers the pure, security-critical logic (selection,
  stripping, the submit gate, cookies). Run `npm test` in `web/`.

---

## 9. Where to find things fast

```
practice_quiz_demo/
├─ OUTLINE.md          ← you are here (architecture hub)
├─ README.md           ← setup / how to run & deploy
├─ PRD.md              ← product spec (source of truth)
├─ data/               ← per-module blueprint (<slug>.json) + authored MCQs (mcqs-<slug>.json)
├─ db/   → db/README.md         schema + security
├─ web/  → web/README.md        Next.js app (UI + API + domain logic)
└─ scripts/ → scripts/README.md offline Python toolchain
```
