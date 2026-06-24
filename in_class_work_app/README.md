# DSO 576 — In-Class Work App

A live, instructor-driven in-class response tool. The instructor opens **one** question
during class with a time limit (5 / 10 / 30 min). While it's open, students go to the app
URL, type their name, answer, and submit; drafts autosave; when the timer expires the
question closes and the latest draft is auto-submitted. Responses are saved to Supabase with
a session id + timestamps so the instructor can match them to students for the
**Participation** grade.

It is a simpler sibling of [`../practice_quiz_demo`](../practice_quiz_demo) and **reuses the
same Supabase project** (its tables are prefixed `icw_` to stay isolated). Same closed-book
anti-copy protections; deployed to Vercel.

## Live deployment

- **Students:** <https://dso576-in-class-work.vercel.app/>
- **Instructor:** <https://dso576-in-class-work.vercel.app/admin> (log in with `ADMIN_PASSWORD`)
- Vercel project: `peng-shi-s-projects/dso576-in-class-work` (Root Directory `in_class_work_app/web`;
  the 4 env vars are set in the project). The Supabase `icw_*` tables are created and the 3
  starter questions are already imported.
- Re-deploy after changes: `cd in_class_work_app/web && vercel deploy --prod`, or connect the
  GitHub repo to the Vercel project for automatic deploys on push.

## Question types

Questions use a unified **field** model, so one mechanism covers everything:

- **Reflection** — two or more `text` fields (e.g. "most interesting" + "most confusing").
- **Short answer** — one `text` field.
- **Multiple choice** — one `mcq` field (radio choices). An optional `correct_choice` is
  instructor-only (never sent to students) and is auto-scored in the CSV export.

Questions are stored in the DB and managed in the **admin UI** (no redeploy to add one), with
**Import/Export JSON** for backup. A starter set ships in
[`web/src/data/questions.seed.json`](web/src/data/questions.seed.json).

## Architecture

- **Next.js 15 / React 19 / TypeScript** in `web/` (config copied from the quiz app).
- **Supabase Postgres** via the service-role key, server-side only. RLS is enabled with no
  policies (deny-all); the anon key is never shipped to the browser. All data access goes
  through API routes (`web/src/app/api/**`).
- **Polling** (no websockets) keeps the security model intact: students/admin poll
  `/api/live` and `/api/admin/*` every few seconds.
- **Server-authoritative time**: a question is live iff `closed_at IS NULL AND now < closes_at`
  (computed on every read — no cron). Pure, unit-tested logic in `web/src/lib/live.ts`.

```
in_class_work_app/
├── .env.example          # the 4 APP vars (same Supabase project as the quiz app)
├── db/schema.sql         # icw_questions, icw_sessions, icw_submissions (additive; RLS deny-all)
└── web/                  # the Next.js app
    └── src/
        ├── data/{questions.seed.json, roster.json}
        ├── app/{page.tsx (student), admin/page.tsx, api/**}
        ├── components/{StudentLive, AdminLive, QuestionManager, ...}
        └── lib/{live, questions, sessions, csv, nameKey, roster, ...}  + *.test.ts
```

## One-time setup

### 1. Database

In the Supabase **SQL editor** for the project you already use for the quiz app, run
[`db/schema.sql`](db/schema.sql). It's idempotent and only adds `icw_*` tables — the quiz
app's tables are untouched.

### 2. Environment variables

```bash
cp .env.example web/.env.local      # then fill in the values
```

| Var | Value |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | same as the quiz app |
| `SUPABASE_SERVICE_ROLE_KEY` | same as the quiz app |
| `SESSION_SECRET` | `openssl rand -hex 32` (reuse the quiz app's or make a fresh one) |
| `ADMIN_PASSWORD` | your instructor login password |

> The Supabase key + `SESSION_SECRET` are **shared** with the quiz app. Rotating either means
> updating **both** Vercel projects. The `icw_` table prefix is the isolation boundary.

### 3. Run locally

```bash
cd web
npm install
npm run dev          # http://localhost:3000  (student)  /  /admin  (instructor)
npm test             # pure-logic unit tests
npm run build        # production build (Vercel parity)
```

### 4. Load the starter questions

Open `/admin`, log in, go to **Manage questions → Import / Export JSON**, paste the contents
of `web/src/data/questions.seed.json`, and click **Import**. (Or author questions from
scratch with **+ New question**.)

## Deploy to Vercel

1. New Vercel project; **Root Directory = `in_class_work_app/web`** (framework auto-detected).
2. Add the 4 env vars above in **Settings → Environment Variables**.
3. Deploy. Student URL: `https://<app>.vercel.app/` · Instructor: `…/admin`.
4. Run `db/schema.sql` in Supabase if you haven't (step 1 above).

## Day-to-day use

**Run a question (instructor, `/admin` → Run tab):** click **Open (5m)** on a question (or a
preset / custom minutes). While live you get a countdown, **Extend +1/+2/+5**, **Close now**,
a live **submitted / roster** counter with a **not-yet-submitted** list, and **Export CSV**.
Opening a new question closes the current one (with a confirm).

**Students (`/`):** when nothing is open they see a branded "no question is open" screen that
flips to the question automatically when you open one. They type their name (autocompleted
from the roster if present), answer, and submit. Answers autosave; at the bell the latest
draft is recorded.

**Grade:** in **Sessions & export**, download the per-session **CSV** (`student_name`,
`student_id`, one column per field, `mcq_score` when applicable, `submitted_at`,
`updated_at`; timestamps in America/Los_Angeles). Match names to your roster (exact when a
roster is loaded) and award participation credit.

## Roster (optional but recommended)

Provide a roster so students pick their name from an autocomplete and submissions match your
roster cleanly:

- Commit `web/src/data/roster.json` as `[{ "name": "Ava Martinez", "id": "123", "email": "…" }, …]`
  (a class name list isn't sensitive; a gitignored file would not deploy), **or**
- set a `ROSTER_JSON` env var to the same JSON.

With no roster, the name field is free text and grading matches on a normalized name key
(NFKD-folded, whitespace-collapsed, lowercased).

## Anti-copy & security

- The question prompt is non-selectable; copy / cut / right-click / drag are blocked over it,
  and **paste is blocked everywhere** (students may copy their own answer **out**, but cannot
  paste anything **in**). Dev-tools shortcuts are best-effort deterrents.
- `correct_choice` is stripped from every client payload (allow-list `toClient` plus a
  defensive `assertNoInstructorFields` guard on `/api/live`, `/api/my-submission`, and the
  editor preview).
- `/api/submit` is public (no login — class is controlled by the room). It's protected by a
  payload-size cap, per-field length caps, the live-session gate, and a best-effort in-memory
  rate limit. Student text is rendered as plain text in the admin monitor (no markdown → no
  stored XSS).

## Tests

`npm test` runs vitest over the pure logic: liveness + submit validation + auto-submit
(`live.test.ts`), question validation / import-export / stripping (`questions.test.ts`), CSV
columns + MCQ scoring + injection escaping (`csv.test.ts`), name normalization
(`nameKey.test.ts`), and cookie signing (`cookies.test.ts`).
