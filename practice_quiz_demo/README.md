# DSO 576 Practice Quiz App

A reusable, closed-book weekly practice app for DSO 576. One deployment serves
every week; content is tagged by week and the URL carries `?week=N`. Students
enter an access code, answer a **stratified-random but equivalent** quiz (same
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
    week1.json           # Week 1 blueprint + timing
    mcqs-week1.json       # 30 authored MCQs (predict-output / debug)
  web/                   # Next.js (App Router, TS) app — deploy this to Vercel
    src/lib/             # auth, selection, strip, download, attempt, admin
    src/app/api/         # route handlers (session, attempt, response, submit, …)
    src/components/      # StudentApp, AdminApp, PromptView
  scripts/               # offline Python pipeline (uv)
    seed_questions.py seed_roster.py pull_responses.py grade_and_email.py
    roster.csv           # sample roster (~10)
```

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

uv run seed_questions.py --week 1 --app-link https://YOUR-APP.vercel.app
uv run seed_roster.py    --week 1        # writes codes-week1.csv
```

`seed_questions.py` parses both interview banks + `data/mcqs-week1.json`,
**validates the blueprint** (fails loudly if any slot's stratum is short), and
upserts everything idempotently. `seed_roster.py` upserts students and mints one
access code per student for the week.

## 3. Web app

```bash
cd web
cp ../.env.example .env.local  # keep the APP vars: NEXT_PUBLIC_SUPABASE_URL,
                              # SUPABASE_SERVICE_ROLE_KEY, SESSION_SECRET, ADMIN_PASSWORD
npm install
npm run dev                   # http://localhost:3000/?week=1
npm test                      # selection / stripping / submit-gate tests
```

- Student: open `/?week=1`, enter a code from `codes-week1.csv`.
- Admin: open `/admin`, log in with `ADMIN_PASSWORD`.

### Deploy to Vercel

Set the four APP env vars in the Vercel project, then deploy the `web/`
directory. Point the stable URL's `?week=N` at the deployment, and make sure
`weeks.app_link` matches (set it via `seed_questions.py --app-link` or admin).

## 4. Offline grading pipeline

```bash
cd scripts
uv run pull_responses.py  --week 1     # out/week1/<student>.md  (with keys+rubrics)
uv run seed_roster.py     --week 2     # mint NEXT week's codes first
uv run grade_and_email.py --week 1     # out/week1/emails/<student>.md drafts (mode a)
```

`grade_and_email.py` defaults to **mode (a)**: it writes per-student draft
scaffolds (email template + embedded grading context) for Claude in Claude Code
to fill. Pass `--mode api` to fill them via the Anthropic API
(`ANTHROPIC_API_KEY` + the optional `anthropic` dep). The feedback email is the
**only** place correct answers are revealed, and it carries next week's access
code + link. Sending is manual / via the Gmail MCP.

## Security model (PRD §4)

- RLS enabled, no policies → the anon key reaches nothing. The app uses the
  **service-role key server-side only**; the anon key is never shipped.
- Instructor-only columns (`ideal_answer`, `rubric`, `correct_choice`,
  `explanation`) are never selected into any client payload. `lib/strip.ts`
  centralises this and `assertNoInstructorFields` guards every student response.
- Copy/paste deterrents are scoped to the question container only; the answer
  box stays usable. Screenshots are out of scope by design.
