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
    `questions`, `sessions`, `csv`, `nameKey`, `roster`, `courseApps.ts`
  - `src/data/` — `questions.seed.json`, `roster.json`
- `db/schema.sql` — `icw_*` tables (additive, RLS deny-all)
- `README.md` — full operational guide

## Run

```bash
cd apps/in_class_work_app/web
npm install
npm run dev      # http://localhost:3000  (/ = student, /admin = instructor)
npm test         # vitest over pure logic — keep this green
npm run build
```

## This app's specifics

- **Owns the `icw_*` tables only** in the shared Supabase project. Never touch
  non-`icw_` tables.
- 4 env vars: `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (same as
  the other apps), `SESSION_SECRET`, `ADMIN_PASSWORD`. See `.env.example`.
- Server-authoritative time: a question is live iff
  `closed_at IS NULL AND now < closes_at` — computed on read, no cron. The logic
  lives in `src/lib/live.ts`; add tests there when you change it.
- Anti-copy / closed-book protections and `correct_choice` stripping are
  security-relevant — preserve them. See README "Anti-copy & security".
- Vercel **Root Directory = `apps/in_class_work_app/web`**.

## Before you touch shared things

Schema, the shared Supabase keys, or `courseApps.ts` are shared → read
`../SHARED.md` first. Otherwise stay in this folder. Log work in
`development/in_class_work_app/PROGRESS.md`.
