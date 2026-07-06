# 2026-07-06 — Consolidation phase 4: setup area + week-1 provisioning + landing + /help

Plan §10.4. Suite: **202 passed + 1 skipped** (21 files; +28 tests over phase
3's 174), tsc clean, build clean (`/setup`, `/setup/[os]` ×3 SSG, `/help`, the
real `/` landing, `/api/setup/provision`, `/api/auth/admin/me` all in the route
table). `course_website/` DELETED. Old quiz app untouched and re-verified:
84 passed + 1 skipped, build clean.

## Ported (proven code, not rewritten)

- `lib/core/github.ts` — course_website `github.ts` REST wrappers (repoExists /
  createFromTemplate / inviteCollaborator / inviteToOrg, 422-race and
  best-effort-org semantics kept verbatim) + `provision.ts` provisioning +
  the cw_repos half of `students.ts` (getRepo/upsertRepo + new
  listReposForStudent for /me in phase 6). Changes:
  - **kind IS the prefix**: `studentRepoName(prefix, uscId)`; the
    `GITHUB_REPO_PREFIX` env is dead. Week-1 kind = `"01-onboarding"`
    (`ONBOARDING_KIND`); `createFromTemplate` takes an optional template
    override for phase-5 weekly repos, defaulting to `GITHUB_TEMPLATE_REPO`.
  - Org resolution student → section → `instructors.github_org` is now a
    direct core query (`resolveOrgForSection`) — the old findSection-over-HTTP
    hop died. Fallback `GITHUB_REPO_OWNER` → Peng-org constant, never aborts.
  - `provisionRepo` idempotent per (student, kind): existing invited row
    short-circuits (`skipped: true`, GitHub untouched); error rows are
    retried. Never throws; precondition failures return clean codes WITHOUT
    writing a row: `not_configured`, `not_provisionable` (debug student, NULL
    email — no uscId → no repo name), `no_github`. GitHub failures record
    status `error` (message truncated into cw_repos.error) and return
    `github_error` — raw GitHub text never reaches the browser.
  - `expectedRepo(kind, email, org)` (old expectedClone) kept for the /hw
    "repo not yet created" edge state (§5d) and the setup clone command.
- `content/`: `stages.ts` (543 ln) + `help.ts` + `glossary.ts` + `types.ts`
  ported VERBATIM; `site.ts` ported minus the COURSE_APPS literal,
  CourseAppKey and quizAppUrl() (§3 "deleted forever" list) — REPO_URL/CLONE/
  FOLDER, helpdesk contacts, formatMeeting/sectionDisplay, OS helpers kept.
  (`RealSection` renamed `SectionInfo` to avoid shadowing core/sections'.)
- `components/setup/`: `Pathway.tsx` (frontier gating, walk/expert modes,
  per-OS progress, ack chapters — logic verbatim), `CommandBlock.tsx`
  (verbatim), `OnboardingComplete.tsx`, and `AccountStep.tsx` (the old
  AccountLink, rebuilt — see below). `SetupFooter` = the old Chrome Footer;
  the old Header died (suite-wide TopBar).
- `lib/setup/progress.ts` — device-local step progression (loadDone/saveDone/
  mode), ported minus the unused detail toggle keys.
- Pages: `/setup` (the old OS-picker landing, now under the hero/kicker house
  style), `/setup/[os]` (SSG ×3), `/help`.
- CSS: setup styles ported into `styles/setup.css` SCOPED under `.setup-area`
  / `.help-area` (same pattern as quiz.css/class.css), imported after
  class.css; token duplicates dropped (tokens.css already carries the palette
  byte-for-byte). No favicon/brand assets existed in course_website (no
  public/, no app icons) — `web/src/app/icon.svg` from phase 1 stands.

## The signup seam (§3) — how /setup creates accounts now

- `AccountStep` signed out → the 2-minute form (professor → section pickers
  from GET /api/sections) → **POST /api/auth/signup** (THE one signup
  function; sets the session cookie; code shown IN FULL once, transient state
  only) → **POST /api/setup/provision** (week-1 repo). That call order is the
  only difference from the inline SignInCard, per plan.
- NEW `POST /api/setup/provision` — requireStudent first line; provisions the
  SIGNED-IN student's own 01-onboarding repo via core/github; idempotent; 200
  with per-student status. NEW `GET` same path — status only, zero side
  effects, powers the returning-student view (repo state + expected name).
  The old unauthenticated email-keyed /api/provision (takeover surface) died.
- Returning students see the code MASKED with [Show]/[Copy] via
  GET /api/auth/my-code (fetched on click, never stored) — in AccountStep and
  in OnboardingComplete, which lost its `code` prop and its openWithSso
  buttons (plain `/quiz` / `/class` links now).
- `/` landing rebuilt from the phase-1 stub: signed out = hero + SignInCard +
  setup nudge; signed in = status cards — live class question PROMOTES itself
  (GET /api/class/live) above the grid, quiz card shows
  `identity.active_module_id`, /hw · /calendar · /me stay "coming soon"
  placeholders (phases 5–6), plus Setup and an **Admin console card only when
  a valid dso_admin cookie is present** via NEW `GET /api/auth/admin/me`.
- `/help` is ONE page: Setup & IT help tab (search + FAQ entries + the
  "screenshot the exact error and email your instructor" guidance, prominent)
  and a Glossary tab; escalation block with the Marshall HelpDesk contacts.

## Died (by design)

- `CodeSync`, `lib/profile.ts` (localStorage profile/code cache),
  `lib/ssoLink.ts` + handoff/sso routes, `CourseNav`, Chrome `Header` — the
  one cookie + TopBar replace all of it.
- **AccountLink relink behavior** (upsert-by-email + "relink audit" warn) —
  the takeover hole; signup now rejects existing emails, GitHub edits are
  admin-only (roster editor, phase 7).
- Old `lib/students.ts` profile half, `validate.ts`, `codes.ts`,
  `sections.ts`, `maskCode.ts`, `cookies.ts`, `auth.ts`, `http.ts` — already
  absorbed into core/foundations in phase 1; NOT duplicated.
- `StuckDrawer` (was dead code — imported nowhere), the standalone
  `/glossary` page (folded into /help as a tab), the daily provision cron +
  `vercel.json` cron entry (§6a: provisioning is on-demand), the admin
  roster app (`AdminApp`, `adminRoster.ts`, `adminScope.ts`, admin API
  routes) — phase 7 rebuilds the console; roster/participation reads live in
  git history.
- `onboarding-template/` — deleted with the folder; the GitHub template repo
  (`USC-DSO-576-PS/01-onboarding-template`) is canonical.
- Old `db/schema.sql`, `SETUP-BACKEND.md`, `installation-plan.md`,
  `create-template-repo.sh` — superseded by the top-level `db/` + docs
  (phase 8).

## Deletions

- `git rm -r course_website/` + untracked leftovers wiped from disk
  (`.env.local`, `.vercel/`, `node_modules`, `tsconfig.tsbuildinfo`).
  Canonical secrets live in repo-root `.env` / `web/.env.local` (phase 1).
- `.github/workflows/ci.yml`: `course_website` matrix entry removed
  (matrix = web, practice_quiz_demo/web; + the python scripts job).

## Tests added (28)

- `core/github.test.ts` (20): config fallback order (arg > env > constant),
  template parsing, repo naming (kind-as-prefix, uscId dot-collapse case),
  org resolution incl. debug/unknown/error fallbacks, preconditions
  (not_configured / NULL-email not_provisionable / no_github — all no-throw,
  no side effects), idempotent skip vs error-row retry, happy path (generate
  targets the week-1 template + the SECTION'S org; cw_repos row shape),
  existing-repo path skips generate, best-effort org invite, GitHub-failure
  error row, expectedRepo. Mocked db + scripted global fetch — no real
  GitHub/DB ever.
- `api/setup/provision/route.test.ts` (8): 401 on both verbs, POST happy /
  idempotent-skip / debug-student / github-failure (raw error text does NOT
  leak to the client but IS recorded), GET status with-repo / pre-provision /
  debug. requireStudent mocked; real core/github underneath.
- Layer guard stays green automatically: `lib/setup/` imports core +
  `@/content` only.

## Deviations from the letter of the plan

- GET /api/setup/provision added alongside the specified POST — §3's
  "signed-in users who revisit see their status" needs a read that doesn't
  re-run provisioning side effects on page load.
- uscId edge-case tests were NOT re-duplicated into github.test.ts
  (core/identity.test.ts already owns them since phase 1); github.test.ts
  covers one integration case (dots → hyphens flowing into the repo name).
- The signed-out landing also shows the Admin console card when dso_admin is
  present (an instructor isn't a student — hiding the card behind the student
  session would lock admins out of their own entry point).
- `/setup`'s old "First, pick your computer" H2 inline styles became CSS
  classes; the Pathway's `.bar .container` became `.bar-inner` (base.css
  `.container` carries page padding that the slim bar must not inherit).
