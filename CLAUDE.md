# DSO-576 Apps — repo guide for agents

This repo holds the **three deployable web apps** for DSO-576. Course content
(syllabus, design, exams, planning) lives in the separate
`dso576-course-contents` repo — not here.

## Where things are

- `course_website/`, `in_class_work_app/`, `practice_quiz_demo/` — the three
  apps. Each has its own `CLAUDE.md` — **read that app's `CLAUDE.md` before
  working in it.**
- `SHARED.md` — the only things that couple the apps (shared Supabase project,
  table-prefix isolation, the hand-synced `courseApps.ts` nav). Read it only when
  a change touches one of those.
- `development/` — feature backlogs + progress logs, one folder per app. Pick up
  work here and record what you did. See `development/README.md`.

## Working on an app (the normal case)

1. Scope yourself to **one** app folder. Read its `CLAUDE.md`.
2. Read that app's `development/<app>/BACKLOG.md` for what to do.
3. Make the change inside that app's folder only.
4. Append a dated entry to `development/<app>/PROGRESS.md`.

Stay inside one app unless the task is explicitly cross-app. If a change would
touch a shared contract, stop and read `SHARED.md` first.

## Shared contracts (short version — full detail in `SHARED.md`)

- **Same Supabase project**, isolated by **table prefix** (e.g. `icw_*` is the
  in-class app). Never read/write another app's tables.
- **Same `NEXT_PUBLIC_SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`** across apps.
  Rotating the key means updating all relevant Vercel projects.
- **`courseApps.ts`** is a hand-synced canonical copy in each app (the inter-app
  nav links). Change one → change all three.

## Deploys

Each app is its own Vercel project, connected to this repo with a per-app **Root
Directory** (`course_website`, `practice_quiz_demo/web`, `in_class_work_app/web`).
See the table in `SHARED.md`.

## Parallel agents

Different agents should take different apps. To run two at once without working-
tree collisions, use a **git worktree per app/branch** (`.claude/worktrees/` is
gitignored). Branch names: `feat/<app-short>/<thing>`.
