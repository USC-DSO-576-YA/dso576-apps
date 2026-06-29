# development/ — feature backlogs + progress logs

One place to track what we *want* to build and what we *have* built across the
three apps in `../apps/`. Organized by app so an agent (or you) can focus on one
app's work without wading through the others.

```
development/
  course_website/      BACKLOG.md  PROGRESS.md
  in_class_work_app/   BACKLOG.md  PROGRESS.md
  practice_quiz_demo/  BACKLOG.md  PROGRESS.md
  shared/              BACKLOG.md  PROGRESS.md   # cross-app work (DB schema, courseApps.ts nav, env)
```

Two files per app, on purpose — kept few so the file count doesn't explode:

- **`BACKLOG.md`** — desired features / change requests. A checklist. You add
  items here; agents pick from here.
- **`PROGRESS.md`** — a dated, append-only log of what was done. Newest on top.

## How to use it

**Requesting a feature (you):** add a checkbox line to the right
`<app>/BACKLOG.md`. One line is enough; add a short `Notes:` block if it needs
detail. If a request spans multiple apps, put it in `shared/BACKLOG.md`.

**Picking up work (an agent):**
1. Read the target app's `../apps/<app>/CLAUDE.md` and this folder's
   `<app>/BACKLOG.md`.
2. Do the work **inside that one app's folder** in `../apps/<app>/`.
3. Check off the backlog item and append a dated entry to `<app>/PROGRESS.md`.
4. If the change touches a shared contract (DB schema, the shared Supabase keys,
   or `courseApps.ts`), read `../apps/SHARED.md` first and log it under
   `shared/PROGRESS.md` instead.

**Keep agents separate:** one agent → one app. To run several at once without
working-tree collisions, give each its own git worktree/branch
(`feat/<app-short>/<thing>`). Because the apps isolate their data by table prefix
in the shared database, parallel work won't corrupt each other's data.

## Entry formats

Backlog item:

```
- [ ] Short title — one-line description.
      Notes: optional detail, acceptance criteria, links.
```

Progress entry (newest on top):

```
## YYYY-MM-DD — Short title
- What changed and why (1–3 lines).
- Files: apps/<app>/path/...
- Backlog: closes "<backlog title>"  (or: partial)
```
