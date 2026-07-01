# practice_quiz_demo — agent context

Reusable, closed-book **practice quiz app** (homework + quiz prep). One
deployment serves every module; the quiz a student sees is their **section's
current quiz** (resolved from their access code → section), not a URL param —
legacy `?module=` is ignored. Students enter an access code, take a
stratified-random equivalent quiz, submit (hard lock), and review their own
answers (never the key). Next.js (App Router, TS) in `web/`, plus an offline
Python pipeline in `scripts/`. Deployed on Vercel as `dso576-practice-quiz`.

**This app owns the shared multi-instructor core** (`instructors`, `sections`,
`students`, `access_codes`) and exposes it to the other two apps over HTTP —
see `../SHARED.md`.

**`PRD.md` is the source of truth for behavior.** See also `OUTLINE.md`,
`UPGRADE_PLAN.md`, `V2_HANDOFF.md`.

## Layout

- `web/` — Next.js app: `src/lib/` (auth, selection, strip, download, attempt,
  admin, `sections.ts` (`loadRealSections` — DB-backed real sections),
  `schedule-db.ts`, `cookies.ts`, `courseApps.ts`), `src/app/api/`,
  `src/components/` (`StudentApp`, `AdminApp`, `PromptView`)
- `data/` — content **and** the shared-core source of truth:
  - Quiz content: `<slug>.json` (blueprint+timing) + optional `mcqs-<slug>.json`.
    **Adding a module = drop JSON + run `seed_questions.py`, no code changes.**
  - Multi-instructor core: `instructors.json`, `sections.json`,
    `quiz_schedule.csv` (39 rows — three `(instructor_id, meeting_days)` tracks).
    Edit file → run the sync (below) → DB upserted. Nobody hand-edits the DB.
- `db/` — `schema.sql` + `migrations/` (incl. `202609_multi_instructor.sql`, the
  shared-core migration that must run before the in-class/setup alters — see
  `../SHARED.md`)
- `scripts/` — offline Python pipeline (uv): quiz content
  (`seed_questions.py`, `pull_responses.py`, `export_grades.py`,
  `grade_and_email.py`); core sync (`seed_core.py` file→DB, `export_core.py` /
  `import_core.py` DB↔CSV round-trip upsert-by-key, `import_roster.py` roster
  authoritative, `export_students.py`); `check_rls.py` (RLS deny-all guard)

## Run

```bash
# web app
cd practice_quiz_demo/web
npm install && npm run dev      # next dev
npm test                        # vitest — keep green
npm run build

# python pipeline
cd practice_quiz_demo/scripts
cp ../.env.example .env          # keep the SCRIPT vars (DATABASE_URL, …)
uv sync
```

## This app's specifics

- Uses the **shared** Supabase project; owns the quiz tables (the non-`icw_`
  ones) **plus the shared core**. RLS deny-all; only the service-role key /
  direct `postgres` connection reach data.
- **Cross-app HTTP surface (this app serves it):** `GET /api/sections`,
  `POST /api/resolve-code` (accepts `{ code }` OR `{ access_code_id }`),
  `POST /api/ensure-code`, `GET /api/handoff` + `/sso` (SSO hand-off), and the
  admin routes incl. `POST /api/admin/enrollment` (per-section `enrollment_open`
  toggle; single `section_id` or bulk `'in_scope'`).
- **Admin scope (super-admin + per-instructor).** Login is `{ username, password }`:
  `admin`/empty → `ADMIN_PASSWORD` scope `'all'`; `ya` → `ADMIN_PASSWORD_YA` scope
  `'ya'`; `ps` → optional `ADMIN_PASSWORD_PS` scope `'ps'`. The signed admin cookie
  carries `{ scope }`; every admin route filters queries through it (a scoped
  instructor sees only their sections ∪ the `instructor_id IS NULL` shared bucket).
- **Decoupled schedule.** `quiz_schedule` is re-keyed
  `(instructor_id, meeting_days, quiz_number, quiz_date)` — a **date only**; each
  section's `advance_at` is **computed at read** (`quiz_date @ section.meeting_time`,
  DST-safe Pacific wall-clock string). Peng's and Yegane's tracks are independent.
  `GET /api/admin/schedule` is **read-only** (edit via `data/quiz_schedule.csv` +
  sync); there is no in-app date editor.
- **Quiz transitions + observability.** Every advance (cron or manual "set quiz")
  flows through `setSectionQuiz` and writes a `quiz_change_log` row; the cron
  records health in `cron_health`. The cron (`/api/cron/advance-sections`,
  `vercel.json`) fires **every day** across candidate UTC hours (`0 16..22 * * *`,
  Hobby-tier friendly), advancing each section by its schedule.
- Env: APP vars (`NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`,
  `SESSION_SECRET`, `ADMIN_PASSWORD` + `ADMIN_PASSWORD_YA` /
  optional `ADMIN_PASSWORD_PS`) for the web app; SCRIPT vars (`DATABASE_URL`,
  optional LLM keys) for `scripts/`. Full breakdown in `.env.example`.
- Quiz equivalence (same shape/difficulty for everyone) and answer-key stripping
  are core invariants — don't leak correct answers to the client.
- Vercel **Root Directory = `practice_quiz_demo/web`**.

## Before you touch shared things

Schema, the shared Supabase keys, or `courseApps.ts` are shared → read
`../SHARED.md` first. Otherwise stay in this folder. Log work in
`development/practice_quiz_demo/PROGRESS.md`.
