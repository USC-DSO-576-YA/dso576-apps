# course_website — agent context

Student-facing **install / onboarding site** for DSO-576. Next.js (App Router,
TypeScript), deployed on Vercel as `dso576-setup`.

## Layout (note: app lives at the folder root, NOT in a `web/` subdir)

- `app/` — routes + API (`app/api/{provision,profile,cron,sections}`)
- `components/`, `content/` (site copy/config — incl. the inlined `COURSE_APPS`
  nav literal in `site.ts`; there is **no** `courseApps.ts` here), `lib/`
  (`supabase.ts`, `provision.ts`, `github.ts`, `profile.ts`, `sections.ts`,
  `students.ts`, `http.ts`, …)
- `db/schema.sql` — this app's tables
- `onboarding-template/` — the student starter repo template
- `SETUP-BACKEND.md`, `installation-plan.md` — setup/design docs

## Run

```bash
cd course_website
npm install
npm run dev      # next dev
npm run build    # Vercel parity
npm run lint
```

## This app's specifics

- Talks to the **shared** Supabase project via the service-role key, server-side
  only (see `lib/supabase.ts`). It is the **one** app allowed to write the shared
  `students` table (plus its own `cw_repos`); all other core data it reads **over
  HTTP** from the quiz app.
- **Professor→Section picker (data-driven).** The setup form lists instructors and
  their sections from the quiz app's `GET /api/sections` (`lib/sections.ts`) — no
  hardcoded section list.
- **Two-phase enrollment lifecycle.** Each section carries an `enrollment_open`
  flag (read from `/api/sections`). While open (Phase 1), any new student may
  self-enroll. After cutoff (Phase 2, flag off), only a student whose email matches
  the imported roster may relink their GitHub.
- **Per-instructor GitHub org provisioning.** The org is resolved from the
  student's instructor (`USC-DSO-576-PS` / `USC-DSO-576-YA`); `GITHUB_REPO_OWNER`
  is only the default. Provisions per-student **GitHub repos**
  (`GITHUB_PROVISION_TOKEN`, `GITHUB_TEMPLATE_REPO`, …) and runs a daily cron
  (`CRON_SECRET`).
- **Access code shown on screen, no email.** After provisioning, the student's
  access code is displayed on the page, fetched via the quiz app's
  `POST /api/ensure-code` (idempotent mint/fetch). Full env list is in the single
  canonical template `../practice_quiz_demo/.env.example` (this app has none of its
  own); real values live in the gitignored `../practice_quiz_demo/.env`. Copy the
  vars this app needs into `course_website/.env.local`.
- The site degrades gracefully: without env values, account-linking / repo
  provisioning show a "coming soon" state rather than breaking.
- Vercel **Root Directory = `course_website`**.

## Before you touch shared things

Schema, the shared Supabase keys, the shared-core HTTP contract, or the
`COURSE_APPS` nav literal in `content/site.ts` are shared with the other two apps
→ read `../SHARED.md` first. Otherwise stay in this folder. Log work in
`development/course_website/PROGRESS.md`.
