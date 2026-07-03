# DSO-576 — Apps

The three deployable web apps for **DSO-576 "Algorithmic Thinking with Python:
AI-Assisted Analytics"** (USC Marshall, MSBA). Course content (syllabus, design,
exams, planning) lives in the separate [`dso576-course-contents`] repo.

[`dso576-course-contents`]: https://github.com/pengshi-usc/dso576-course-contents

## The apps

| App | Folder | Live | Vercel project |
|---|---|---|---|
| Setup site | [`course_website/`](course_website/) | https://dso576-setup.vercel.app | `dso576-setup` |
| Practice Quiz | [`practice_quiz_demo/`](practice_quiz_demo/) | https://dso576-practice-quiz.vercel.app | `dso576-practice-quiz` |
| In-Class Work | [`in_class_work_app/`](in_class_work_app/) | https://dso576-in-class-work.vercel.app | `dso576-in-class-work` |

Each app has its own `CLAUDE.md` and `README.md`. **Read the app's `CLAUDE.md`
before working in it.** Environment variables for **all three apps + the scripts**
are documented in a single canonical template,
[`practice_quiz_demo/.env.example`](practice_quiz_demo/.env.example) (the other
apps have none, on purpose). The contracts the three apps share
(one Supabase project, table-prefix isolation, the hand-synced `courseApps.ts`
nav) are documented in [`SHARED.md`](SHARED.md).

## Tracking work

[`development/`](development/) holds a per-app `BACKLOG.md` + `PROGRESS.md` (plus
a `shared/` bucket for cross-app work). Pick up work from the backlog, do it
inside one app's folder, and log it in that app's `PROGRESS.md`. See
[`development/README.md`](development/README.md).

## Running an app

```bash
# Setup site (app at the folder root)
cd course_website && npm install && npm run dev

# Practice Quiz / In-Class Work (Next.js app under web/)
cd practice_quiz_demo/web && npm install && npm run dev
cd in_class_work_app/web   && npm install && npm run dev
```

Local dev env files (`.env.local`, `scripts/.env`) are gitignored and **not** in
this repo. The filled-in secrets live in the gitignored `practice_quiz_demo/.env`;
copy the vars each app needs into its own local env file (`course_website/.env.local`,
`*/web/.env.local`, `practice_quiz_demo/scripts/.env`). The single canonical list
of every variable is [`practice_quiz_demo/.env.example`](practice_quiz_demo/.env.example).

## Parallel agents

Different agents take different apps. To run two at once without working-tree
collisions, use a **git worktree per app/branch** (`.claude/worktrees/` is
gitignored). Branch names: `feat/<app-short>/<thing>`.
