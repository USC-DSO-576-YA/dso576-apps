# DSO 576 Practice Quiz App

A reusable, closed-book practice app for DSO 576. One deployment serves every
module; content is tagged by a module **slug** and the URL carries
`?module=<slug>` (e.g. `?module=week1`). A "module" is one content unit — a week,
a topic like `vibe-coding`, anything — identified by its slug (= the data file
prefix = the URL param). Students enter an access code, answer a
**stratified-random but equivalent** quiz (same
shape and difficulty sum for everyone), submit (hard lock), review their own
answers — **never the correct ones** — and download their Q&A. Instructors seed
content/roster, monitor completion, and run an offline grade → feedback-email
pipeline. See [`PRD.md`](./PRD.md) for the full spec.

## Layout

```
practice_quiz_demo/
  PRD.md                 # source of truth
  .env.example           # all env vars (no values) + where each one lives
  db/schema.sql          # Postgres schema + RLS deny-all
  data/
    _module-template.json # starting point for a new module
    <slug>.json          # a module's blueprint + timing (+ optional sources/next)
    mcqs-<slug>.json      # that module's authored MCQs (optional)
    week1.json mcqs-week1.json   # the shipped example module (slug = week1)
  web/                   # Next.js (App Router, TS) app — deploy this to Vercel
    src/lib/             # auth, selection, strip, download, attempt, admin
    src/app/api/         # route handlers (session, attempt, response, submit, …)
    src/components/      # StudentApp, AdminApp, PromptView
  scripts/               # offline Python pipeline (uv)
    seed_questions.py seed_roster.py pull_responses.py export_grades.py grade_and_email.py
    roster.csv           # sample roster (~10)
```

**Adding a module is pure data:** drop `data/<slug>.json` (+ optional
`data/mcqs-<slug>.json`), run `seed_questions.py --module <slug>` (or `--all`).
No code or frontend edits.

## Prerequisites

- A Supabase project (Postgres). See `.env.example` for exactly which keys to
  copy from the Supabase dashboard.
- Node 20+ and npm (for the web app).
- [`uv`](https://docs.astral.sh/uv/) (for the Python scripts).

## 1. Database

Apply the schema once (RLS is enabled deny-all; only the service-role key / the
direct `postgres` connection reach data):

```bash
# via psql against your DATABASE_URL (or paste db/schema.sql into Supabase SQL editor)
psql "$DATABASE_URL" -f db/schema.sql
```

## 2. Seed content + roster (Python, uv)

```bash
cd scripts
cp ../.env.example .env        # fill in DATABASE_URL (postgresql+psycopg://...)
uv sync

uv run seed_questions.py --module week1 --app-link https://YOUR-APP.vercel.app
uv run seed_roster.py    --module week1        # writes codes-week1.csv
```

Every script takes `--module <slug>` (one module) or `--all` (every
`data/<slug>.json`). `seed_questions.py` loads the module's sources (interview
banks + `data/mcqs-<slug>.json`, overridable in the data file's `sources` block),
**validates the blueprint** (fails loudly if any slot's stratum is short), and
upserts everything idempotently. `seed_roster.py` upserts students and mints one
access code per student for the module.

## 3. Web app

```bash
cd web
cp ../.env.example .env.local  # keep the APP vars: NEXT_PUBLIC_SUPABASE_URL,
                              # SUPABASE_SERVICE_ROLE_KEY, SESSION_SECRET, ADMIN_PASSWORD
npm install
npm run dev                   # http://localhost:3000/?module=week1
npm test                      # selection / stripping / submit-gate tests
```

- Student: open `/?module=week1`, enter a code from `codes-week1.csv`.
- Admin: open `/admin`, log in with `ADMIN_PASSWORD`.

### Deploy to Vercel

Set the four APP env vars in the Vercel project, then deploy the `web/`
directory. Point the stable URL's `?module=<slug>` at the deployment, and make
sure each module's `modules.app_link` matches (set it via
`seed_questions.py --app-link` or admin).

## 4. Offline grading pipeline

```bash
cd scripts
uv run pull_responses.py  --module week1   # out/week1/<student>.md  (with keys+rubrics)
uv run export_grades.py   --module week1   # out/week1/responses.csv + summary.csv (MCQs auto-graded)
uv run seed_roster.py     --module <next>  # mint the NEXT module's codes first
uv run grade_and_email.py --module week1   # out/week1/emails/<student>.md drafts (mode a)
```

`export_grades.py` is the easy "extract entries + grade" path: it writes
spreadsheet-ready CSVs (`responses.csv`, `summary.csv`) with MCQs **auto-graded**
(we hold the key) and short-answer `score`/`comment` columns left blank to fill
by hand. Open them in Excel / Sheets / pandas.

`grade_and_email.py` defaults to **mode (a)**: it writes per-student draft
scaffolds (email template + embedded grading context) with **no API key**, for
you to fill in any agent you have a subscription for — Claude Code, or OpenAI
Codex CLI / ChatGPT. Pass `--mode api` to fill them via an LLM API; the provider
is chosen by `LLM_PROVIDER` (`anthropic` default, or `openai` for OpenAI /
OpenRouter / a gateway). See
[`scripts/README.md`](./scripts/README.md#choosing-the-feedback-llm-anthropic--openai--openrouter--gateways--subscription).
The feedback email is the **only** place correct answers are revealed; if the
module declares a `next` slug it also carries that module's access code + link.
Sending is manual / via the Gmail MCP.

## Security model (PRD §4)

- RLS enabled, no policies → the anon key reaches nothing. The app uses the
  **service-role key server-side only**; the anon key is never shipped.
- Instructor-only columns (`ideal_answer`, `rubric`, `correct_choice`,
  `explanation`) are never selected into any client payload. `lib/strip.ts`
  centralises this and `assertNoInstructorFields` guards every student response.
- Copy/paste deterrents are scoped to the question container only; the answer
  box stays usable. Screenshots are out of scope by design.
