# Shared contracts across the three apps

This repo (`dso576-apps`) holds the three deployable apps for DSO-576. They are
developed and deployed **separately**, but a few things couple them. Read this
before changing anything in the list below; otherwise stay inside a single app
folder and you won't touch any of it.

## The three apps

| App | Folder | Vercel project | Vercel **Root Directory** | URL |
|---|---|---|---|---|
| Setup site | `course_website` | `dso576-setup` | `course_website` | https://dso576-setup.vercel.app |
| Practice Quiz | `practice_quiz_demo` | `dso576-practice-quiz` | `practice_quiz_demo/web` | https://dso576-practice-quiz.vercel.app |
| In-Class Work | `in_class_work_app` | `dso576-in-class-work` | `in_class_work_app/web` | https://dso576-in-class-work.vercel.app |

> Each Vercel project's **Git connection** points at this repo
> (`pengshi-usc/dso576-apps`) and its **Root Directory** is the value above.
> The Root Directory values match the original layout, so they are unchanged from
> before the repo split — only the connected Git repo changed.

## 1. One shared Supabase project

All three apps point at the **same** Supabase project and use the **same**
`NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. Isolation between
apps is **by table prefix**, not by database:

- In-Class Work owns `icw_*` tables.
- The Practice Quiz app owns the quiz tables (no `icw_` prefix), **including the
  shared core** (see below).
- The Setup site uses its own tables (`cw_*`) / provisioning state.

### The shared core (multi-instructor)

`instructors`, `sections`, `students`, `access_codes` are the **read-shared
core**. The **quiz app owns them** (reads + writes its own tables). Everyone
else reaches them **over HTTP, never by direct table reads** — the quiz app
exposes:

- `GET /api/sections` — real sections (with `enrollment_open`), used by the
  setup Professor→Section picker and the in-class app.
- `POST /api/resolve-code` — accepts `{ code }` (direct entry) **or**
  `{ access_code_id }` (the SSO path); returns `{ access_code_id, student_id,
  section_id }`.
- `POST /api/ensure-code` — idempotent mint/fetch of a student's access code
  (setup site shows it on screen).
- `POST /api/code-by-id` — **internal, server-to-server only.** Returns the raw
  code for an `access_code_id`, guarded by the shared `SESSION_SECRET` (sent as an
  `x-internal-key` header; never exposed to a browser). Lets the in-class app show
  a signed-in student their own code in the unified top bar (in-class can't read
  `access_codes` directly). A stranger without `SESSION_SECRET` can't call it.
- `GET /api/handoff`, `/sso` — cross-app SSO (below).

**Rule:** an app only reads/writes its own tables. Never touch another app's
tables. The **one direct-write exception** is the **setup site writing
`students` and its own `cw_repos`** (already the case). All other cross-app data
flows **over HTTP**. The in-class app touches **only `icw_*` tables** and reads
the core over HTTP, so it preserves the original isolation invariant.

**Exception — the setup site's professor admin (`/admin`) reads across apps
directly.** Because all three apps share one Supabase project, the setup admin
reads the shared core (`students`, `access_codes`, `sections`, `instructors`) AND
a read-only **participation summary** from the other apps' activity tables (the
quiz app's `attempts` / `attempt_items`, the in-class app's `icw_submissions` /
`icw_sessions`) **directly via the service-role key** — no HTTP hop. It also
**mints access codes directly** (inserts into `access_codes`, same 8-char format
as the quiz app's `codes.ts`). This deliberately relaxes the "HTTP-only" rule for
the professor admin only; it reads response *counts/timestamps/current step*,
never response *content*. Writes stay limited to `students` + `access_codes`
(never another app's tables). See `course_website/lib/adminRoster.ts`.

Each app keeps its own `db/schema.sql` and it must be additive (idempotent
`create ... if not exists`) — **except** for the one apply-order dependency
below.

**Every table is RLS deny-all**; only the service-role key / direct `postgres`
connection reach data. A CI-adjacent `practice_quiz_demo/scripts/check_rls.py`
guards that no table drops RLS.

Rotating `SUPABASE_SERVICE_ROLE_KEY` (or a shared `SESSION_SECRET`) means
updating the env var in **every** Vercel project that uses it.

### Apply-order dependency (relaxes "each schema is independently additive")

The shared-core migration
(`practice_quiz_demo/db/migrations/202609_multi_instructor.sql`) **plus**
`practice_quiz_demo/scripts/seed_core.py` must run **before** the in-class /
setup additive alters, which now depend on the core. An in-class or setup deploy
against an un-migrated DB **fails by design** until the core is applied — this is
the one place the "independently additive" property is intentionally relaxed.

### Section / schedule / roster data lives in checked-in files

`instructors`, `sections`, and `quiz_schedule` are sourced from checked-in data
files in `practice_quiz_demo/data/` (`instructors.json`, `sections.json`,
`quiz_schedule.csv`) and synced to the DB via `practice_quiz_demo/scripts/`:
`seed_core.py` / `import_core.py` load file→DB; `import_roster.py` makes the
roster authoritative. Workflow is **edit file → run sync → DB updated**; nobody
hand-edits the DB. Round-trip DB↔CSV via `export_core.py` / `import_core.py`
(upsert-by-key, **no silent deletes**; `--prune` is opt-in).

## 2. The `.env` story

**One canonical template for everything:** [`practice_quiz_demo/.env.example`](practice_quiz_demo/.env.example)
lists **every** variable used by all three apps + the Python scripts, grouped by
which app needs it. The setup and in-class apps deliberately have **no**
`.env.example` of their own — this single file is the source of truth so nothing
drifts.

**Where the real values live:** the filled-in secrets are in the **gitignored**
`practice_quiz_demo/.env`. At runtime each app reads its OWN local env file (or the
Vercel project's Environment Variables in production):
`course_website/.env.local`, `practice_quiz_demo/web/.env.local`,
`in_class_work_app/web/.env.local`, `practice_quiz_demo/scripts/.env`. None are in
git, so a fresh clone has none — copy the vars each app needs from
`practice_quiz_demo/.env` (or the Vercel project) before running locally. The
Supabase URL + service-role key + `SESSION_SECRET` + `ADMIN_PASSWORD*` values are
identical across apps.

### New multi-instructor env vars

- **All three apps** now share the admin login: `SESSION_SECRET` +
  `ADMIN_PASSWORD` (super-admin, scope `all`) + per-instructor `ADMIN_PASSWORD_PS`
  (username `ps`) / `ADMIN_PASSWORD_YA` (username `ya`). Username selects the
  scope. The setup site gained an admin (`/admin`) using these SAME values, so one
  credential set works everywhere — set `SESSION_SECRET` + `ADMIN_PASSWORD*`
  **identically** in all three Vercel projects.
- **Setup site:** `GITHUB_REPO_OWNER=USC-DSO-576-PS` (default org). The per-student
  org is resolved from the student's instructor.
- **Two GitHub orgs:** `USC-DSO-576-PS` and `USC-DSO-576-YA`; a student's repo is
  provisioned in the org for their instructor. The provision PAT needs admin on
  both.

## 3. Inter-app navigation + shared cookies (hand-synced)

The quiz and in-class apps keep `web/src/lib/courseApps.ts` holding the canonical
list of cross-app nav links. **The Setup site has no `courseApps.ts`** — its app
list is inlined as the `COURSE_APPS` literal in `content/site.ts`. All three are
the same canonical list; if you change a URL or label, update **all three**
copies in the same change. The links are production URLs, so the apps cross-link
correctly across the three separate Vercel projects.

The apps also share `cookies.ts` (`sign`/`verify`/`safeEqual` +
`signHandoff`/`verifyHandoff` + `signAdminHandoff`/`verifyAdminHandoff`),
hand-copied byte-identical. The setup site now has its own copy too
(`course_website/lib/cookies.ts`) — keep all three in sync.

**Copy-sync guard.** `practice_quiz_demo/web/src/lib/copySync.test.ts` enforces
the shared `cookies.ts` helper bodies **and** the `COURSE_APPS` literal
(extracted by content, not by filename, so it catches all three) across the apps.
It **excludes** `auth.ts`, which is intentionally divergent (cookie names +
admin TTLs differ per app). The guard runs in CI.

### Cross-app SSO

A logged-in student's cross-app nav click hands off a token: the source app mints
`GET /api/handoff` → `signHandoff({ access_code_id }, kind:"handoff")` on the
shared `SESSION_SECRET` (≈60s expiry), and navigates to the target app's `/sso`
route with `?sso=<token>`. Each app's `/sso` verifies the token, sets its own
session cookie, and 302-redirects with `sso` stripped. Bidirectional
(quiz ↔ in-class). Because it rides `SESSION_SECRET`, that value **must stay
identical across all apps**.

### Cross-app ADMIN SSO ("toggle" between admins)

The admin toolbar (all three apps) links to the other apps' admins **without a
re-login**, using the same hand-off pattern carrying the admin `scope` instead of
an access code. The source app mints `GET /api/admin/handoff` →
`signAdminHandoff({ scope }, kind:"admin_handoff")` (≈60s), and opens the target
app's `GET /admin/sso?sso=<token>`, which verifies it and sets that app's own
admin cookie (`pq_admin` / `icw_admin` / `cw_admin`) before 302-ing to `/admin`.
Each app also exposes `POST /api/admin/logout` (the toolbar's **Log out** button).
**Security:** every app's `readAdmin` rejects any token carrying a `kind`, so a
60s hand-off ticket can never be replayed as a full admin cookie. Rides
`SESSION_SECRET`, so that value must stay identical across all apps.

## When NOT to read this file

If your task lives entirely inside one app and doesn't touch the database schema,
env vars, or the cross-app nav, you don't need anything here — work in that app's
folder and log progress under `development/<app>/`.
