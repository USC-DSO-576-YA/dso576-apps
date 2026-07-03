# Setup site — backend (accounts + repo provisioning)

The setup site now links each student to their GitHub account and provisions a
private onboarding repo. This is **optional infrastructure**: the site runs fine
without it (the account step shows a friendly "your repo will be set up before
class" note and falls back to the shared public starter project). Turn it on by
doing the three steps below.

## What it does

1. In **Set up Python → "Link your GitHub account and get your project"**, the
   student enters their **name, USC email, section, and GitHub username**. This
   upserts a row in the shared `students` table (the same roster the quiz app
   uses) — now with `github_username`.
2. They click **"Provision my private repo"**. The server creates
   `pengshi-usc/dso576-01-onboarding-<username>` as a **private copy of the
   template repo** and invites them with **push** access. The repo + status are
   recorded in `cw_repos`.
3. A **daily Vercel cron** (`/api/cron/provision-repos`, 12:00 UTC ≈ early
   morning Pacific, before both class times) provisions any student who linked
   an account but hasn't gotten a repo yet — a backstop so everyone is ready.
4. The student's linked account shows at the top of the walkthrough
   ("GitHub linked: @username ✓") and can be edited anytime.

The `students` + `cw_repos` join is the roster you can reuse to provision future
per-quiz repos (the `cw_repos.kind` column is built for that — `01-onboarding`
today, `quiz-NN` later).

## 1. Create the template repo (once)

```bash
cd apps/course_website
GITHUB_REPO_OWNER=pengshi-usc ./scripts/create-template-repo.sh
```

This pushes `onboarding-template/` to **public** `pengshi-usc/dso576-01-onboarding`
and marks it as a GitHub **Template repository** (required for the per-student
`/generate` copy). Edit the contents there anytime; it's the seed every student
repo is cloned from.

## 2. Run the DB migration (once)

In the **shared Supabase project** → SQL editor, run
[`db/schema.sql`](db/schema.sql). It adds `students.github_username` and creates
`cw_repos` (idempotent — safe to re-run).

## 3. Set environment variables (Vercel → this project)

See the single canonical template
[`../practice_quiz_demo/.env.example`](../practice_quiz_demo/.env.example) for the
full list (this app has no `.env.example` of its own). The minimum to go live:

| Var | What |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Same as the other two apps |
| `SUPABASE_SERVICE_ROLE_KEY` | Same as the other two apps (server-only) |
| `GITHUB_PROVISION_TOKEN` | PAT that can create repos under the owner + add collaborators. Classic PAT with `repo` scope, or fine-grained (Administration R/W + Contents R/W + Metadata R). **Server-only.** |
| `GITHUB_TEMPLATE_REPO` | `pengshi-usc/dso576-01-onboarding` (default) |
| `GITHUB_REPO_OWNER` | `pengshi-usc` (default) |
| `CRON_SECRET` | Any random string; Vercel sends it to the cron route |

Set these for Production (and Preview if you want to test on the branch deploy).
The site activates the moment they're present — no code change needed.

## Notes

- **No login by design.** The only gate on the public write endpoint is
  validation: USC email required, section must be one of the two real sections,
  GitHub username must be well-formed. Provisioning is idempotent (one repo per
  student, keyed by `(student_id, kind)`).
- **Branch deploys** (e.g. `claude/*`) get a Vercel *preview* URL and do **not**
  change the live `dso576-setup.vercel.app` until merged to the production
  branch. Crons run only on the production deployment.
