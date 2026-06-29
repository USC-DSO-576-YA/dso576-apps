# practice_quiz_demo — agent context

Reusable, closed-book **practice quiz app** (homework + quiz prep). One
deployment serves every module; content is selected by `?module=<slug>`.
Students enter an access code, take a stratified-random equivalent quiz, submit
(hard lock), and review their own answers (never the key). Next.js (App Router,
TS) in `web/`, plus an offline Python pipeline in `scripts/`. Deployed on Vercel
as `dso576-practice-quiz`.

**`PRD.md` is the source of truth for behavior.** See also `OUTLINE.md`,
`UPGRADE_PLAN.md`, `V2_HANDOFF.md`.

## Layout

- `web/` — Next.js app: `src/lib/` (auth, selection, strip, download, attempt,
  admin, `courseApps.ts`), `src/app/api/`, `src/components/` (`StudentApp`,
  `AdminApp`, `PromptView`)
- `data/` — content as pure data: `<slug>.json` (blueprint+timing) and optional
  `mcqs-<slug>.json`. **Adding a module = drop JSON + run `seed_questions.py`,
  no code changes.**
- `db/` — `schema.sql` + `migrations/`
- `scripts/` — offline Python pipeline (uv): `seed_questions.py`,
  `seed_roster.py`, `pull_responses.py`, `export_grades.py`, `grade_and_email.py`

## Run

```bash
# web app
cd apps/practice_quiz_demo/web
npm install && npm run dev      # next dev
npm test                        # vitest — keep green
npm run build

# python pipeline
cd apps/practice_quiz_demo/scripts
cp ../.env.example .env          # keep the SCRIPT vars (DATABASE_URL, …)
uv sync
```

## This app's specifics

- Uses the **shared** Supabase project; owns the quiz tables (the non-`icw_`
  ones). RLS deny-all; only the service-role key / direct `postgres` connection
  reach data.
- Env: APP vars (`NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`,
  `SESSION_SECRET`, `ADMIN_PASSWORD`) for the web app; SCRIPT vars (`DATABASE_URL`,
  optional LLM keys) for `scripts/`. Full breakdown in `.env.example`.
- Quiz equivalence (same shape/difficulty for everyone) and answer-key stripping
  are core invariants — don't leak correct answers to the client.
- Vercel **Root Directory = `apps/practice_quiz_demo/web`**.

## Before you touch shared things

Schema, the shared Supabase keys, or `courseApps.ts` are shared → read
`../SHARED.md` first. Otherwise stay in this folder. Log work in
`development/practice_quiz_demo/PROGRESS.md`.
