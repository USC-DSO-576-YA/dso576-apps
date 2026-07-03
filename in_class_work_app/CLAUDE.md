# in_class_work_app — agent context

Live, instructor-driven **in-class response tool** (participation grade). The
instructor opens one timed question; students answer on their phones; drafts
autosave and auto-submit at the bell. Next.js 15 / React 19 / TS in `web/`,
deployed on Vercel as `dso576-in-class-work`. A simpler sibling of the quiz app.

## Layout

- `web/` — the Next.js app
  - `src/app/` — `page.tsx` (student), `admin/page.tsx`, `api/**`
  - `src/components/` — `StudentLive`, `AdminLive`, `QuestionManager`, …
  - `src/lib/` — `live.ts` (server-authoritative liveness, **unit-tested**),
    `questions`, `sessions` (per-section), `csv`, `sections`/`quizClient`
    (cross-app section + code resolution over HTTP), `auth` (student `icw_session`
    + admin), `adminScope.ts` (per-instructor scope), `cookies.ts`, `courseApps.ts`
  - `src/data/` — `questions.seed.json`

> The old name-matching roster stack (`roster.ts`, `nameKey.ts`, `cohorts.ts`,
> `IdentityField.tsx`, `data/roster.json`, `/api/roster`) was **removed** in the
> multi-instructor migration — identity now comes from the shared access code.
- `db/schema.sql` — `icw_*` tables (additive, RLS deny-all)
- `README.md` — full operational guide

## Run

```bash
cd in_class_work_app/web
npm install
npm run dev      # http://localhost:3000  (/ = student, /admin = instructor)
npm test         # vitest over pure logic — keep this green
npm run build
```

## This app's specifics

- **Owns the `icw_*` tables only** in the shared Supabase project. Never touch
  non-`icw_` tables — the shared core (sections, access codes) is read **over
  HTTP** from the quiz app.
- **Student auth via the SHARED access code.** A student authenticates with the
  same access code as the quiz app: either the `/sso` hand-off (verifies the
  `?sso=` token, sets the `icw_session` cookie) or direct code entry, which
  resolves through the quiz app's `POST /api/resolve-code`. The signed
  `icw_session` cookie caches `access_code_id`/`section_id`/`student_id`.
- **Live questions are PER-SECTION.** `icw_sessions.section_id` scopes each run,
  and the `icw_one_live_per_section` partial-unique index enforces at most one
  open question **per section** — opening in section A leaves section B untouched.
- **Per-instructor admin scope** (`adminScope.ts`): super-admin (`ADMIN_PASSWORD`)
  plus per-instructor logins (`ADMIN_PASSWORD_YA` / optional `ADMIN_PASSWORD_PS`);
  a scoped instructor only sees/controls their own sections.
- Env vars: `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`,
  `SESSION_SECRET` (same as the other apps — `SESSION_SECRET` MUST match the quiz
  app for cross-app SSO/hand-off), `ADMIN_PASSWORD` (super-admin), and the
  per-instructor `ADMIN_PASSWORD_YA` / optional `ADMIN_PASSWORD_PS`. This app has
  **no `.env.example`** — the single canonical list of every var (all 3 apps +
  scripts) is `../../practice_quiz_demo/.env.example`; real values live in the
  gitignored `../../practice_quiz_demo/.env`. Copy what this app needs into
  `in_class_work_app/web/.env.local`.
- Server-authoritative time: a question is live iff
  `closed_at IS NULL AND now < closes_at` — computed on read, no cron. The logic
  lives in `src/lib/live.ts`; add tests there when you change it.
- Anti-copy / closed-book protections and `correct_choice` stripping are
  security-relevant — preserve them. See README "Anti-copy & security".
- Vercel **Root Directory = `in_class_work_app/web`**.

## Before you touch shared things

Schema, the shared Supabase keys, or `courseApps.ts` are shared → read
`../SHARED.md` first. Otherwise stay in this folder. Log work in
`development/in_class_work_app/PROGRESS.md`.
