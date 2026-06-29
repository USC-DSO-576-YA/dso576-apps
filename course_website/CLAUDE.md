# course_website — agent context

Student-facing **install / onboarding site** for DSO-576. Next.js (App Router,
TypeScript), deployed on Vercel as `dso576-setup`.

## Layout (note: app lives at the folder root, NOT in a `web/` subdir)

- `app/` — routes + API (`app/api/{provision,profile,cron}`)
- `components/`, `content/` (site copy/config), `lib/` (`supabase.ts`,
  `provision.ts`, `github.ts`, `profile.ts`, …)
- `db/schema.sql` — this app's tables
- `onboarding-template/` — the student starter repo template
- `SETUP-BACKEND.md`, `installation-plan.md` — setup/design docs

## Run

```bash
cd apps/course_website
npm install
npm run dev      # next dev
npm run build    # Vercel parity
npm run lint
```

## This app's specifics

- Talks to the **shared** Supabase project via the service-role key, server-side
  only (see `lib/supabase.ts`). Also provisions per-student **GitHub repos**
  (`GITHUB_PROVISION_TOKEN`, `GITHUB_TEMPLATE_REPO`, …) and runs a daily cron
  (`CRON_SECRET`). Full env list in `.env.example`.
- The site degrades gracefully: without env values, account-linking / repo
  provisioning show a "coming soon" state rather than breaking.
- Vercel **Root Directory = `apps/course_website`**.

## Before you touch shared things

Schema, the shared Supabase keys, or `lib/courseApps.ts` (cross-app nav) are
shared with the other two apps → read `../SHARED.md` first. Otherwise stay in
this folder. Log work in `development/course_website/PROGRESS.md`.
