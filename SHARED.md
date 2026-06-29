# Shared contracts across the three apps

The apps in `apps/` are deployed and developed **separately**, but a few things
couple them. Read this before changing anything in the list below; otherwise stay
inside a single app folder and you won't touch any of it.

## The three apps

| App | Folder | Vercel project | Vercel **Root Directory** | URL |
|---|---|---|---|---|
| Setup site | `apps/course_website` | `dso576-setup` | `apps/course_website` | https://dso576-setup.vercel.app |
| Practice Quiz | `apps/practice_quiz_demo` | `dso576-practice-quiz` | `apps/practice_quiz_demo/web` | https://dso576-practice-quiz.vercel.app |
| In-Class Work | `apps/in_class_work_app` | `dso576-in-class-work` | `apps/in_class_work_app/web` | https://dso576-in-class-work.vercel.app |

> ⚠️ **After the move into `apps/`, update each Vercel project's Root Directory**
> (Settings → General → Root Directory) to the value above, or the next deploy
> builds from the wrong path. This is a one-time dashboard change.

## 1. One shared Supabase project

All three apps point at the **same** Supabase project and use the **same**
`NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. Isolation between
apps is **by table prefix**, not by database:

- In-Class Work owns `icw_*` tables.
- The Practice Quiz app owns the quiz tables (no `icw_` prefix).
- The Setup site uses its own tables / provisioning state.

**Rule:** an app only reads/writes its own tables. Never touch another app's
tables. Each app keeps its own `db/schema.sql` and it must be additive
(idempotent `create ... if not exists`) so applying one never disturbs another.

Rotating `SUPABASE_SERVICE_ROLE_KEY` (or a shared `SESSION_SECRET`) means
updating the env var in **every** Vercel project that uses it.

## 2. The `.env` story

Each app has its own `.env.example`. The Supabase URL + service-role key values
are identical across apps. Local dev env files (`.env.local`, `scripts/.env`)
are gitignored and live inside each app — they do not move with `git mv`, so move
them by hand if you relocate folders locally.

## 3. Inter-app navigation: `courseApps.ts`

Each app has `web/src/lib/courseApps.ts` (the Setup site keeps it under `lib/`)
holding the canonical list of app links shown in the cross-app nav. It is
explicitly marked **"CANONICAL COPY — keep in sync by hand across the 3 apps."**
If you change a URL or label, update the copy in **all three** apps in the same
change.

## When NOT to read this file

If your task lives entirely inside one app and doesn't touch the database schema,
env vars, or the cross-app nav, you don't need anything here — work in that app's
folder and log progress under `development/<app>/`.
