# Shared / cross-app — progress log

Append-only, newest on top. See `../README.md` for the entry format.

## 2026-07-06 — FINAL ENTRY: apps consolidated, log retired
- The three apps became ONE (`web/`), per `CONSOLIDATION_PLAN.md` in this
  folder — every cross-app contract this log tracked (shared keys, table
  prefixes, `courseApps.ts` nav, SSO hand-offs) is gone by design. This log is
  closed; new work is logged in `development/log/YYYY-MM-DD-<topic>.md`. The
  shared backlog was removed (git history has it). This folder keeps
  `CONSOLIDATION_PLAN.md` + its feedback file and `MIGRATION_PLAN.md` as
  history. Docs for the one-app world: `docs/OVERVIEW.md`.

## 2026-07-04 — Code shows on RETURN/after sign-in without a manual reload (all 3)
- Bug: the top-bar code appeared only when the app already had it cached. A
  returning setup student (linked profile, no cached code) saw "You're all set"
  with no code; and after signing into quiz/in-class the nav (fetched once on
  mount, logged-out) didn't refresh until a reload.
- **Setup:** new read-only, gated **`POST /api/my-code`** ({email, github, section})
  returns a returning student's code iff GitHub (+section) match the record — same
  gate as `/api/profile`, no upsert. New `CodeSync` (mounted in the layout) calls
  it on load when the profile is linked but codeless, and persists the code; the
  nav, completion card, and account box all subscribe to the profile, so they
  light up immediately. (`AccountLink` now subscribes too.)
- **Quiz + in-class:** sign-in now dispatches a `dso576:session` event; `CourseNav`
  re-runs its `/api/my-code` check on that event (and on cross-tab `storage`), so
  the code + Sign out appear the instant you sign in, no reload.
- Confirmed against a real returning account: the gated fetch returns the code
  (GitHub + section matched). Builds clean; quiz 94 + in-class 78 tests green.

## 2026-07-04 — In-class code in the top bar (cross-app fetch) + header font consistency
- **Code shows in the in-class top bar now too** (full parity with the quiz app,
  even after an SSO-only entry). Path: new **`POST /api/code-by-id`** on the quiz
  app (owns `access_codes`) — internal, server-to-server, guarded by the shared
  `SESSION_SECRET` via an `x-internal-key` header (never seen by a browser). The
  in-class server calls it from a new `GET /api/my-code` (via `quizClient.fetchCodeById`);
  the in-class `CourseNav` now uses `/api/my-code` (same shape as the quiz nav).
- **Header font unified:** the top-bar brand was Fraunces on quiz + in-class but
  Inter on setup — inconsistent. Reverted quiz + in-class `.course-nav .brand`
  (and the in-class `.brandbar .title`) to the setup treatment (Inter, weight 800),
  so the header chrome matches across all three. (Headings/body typography unchanged.)
- Builds clean; quiz 94 + in-class 78 tests green.

## 2026-07-03 — Unified signed-in top bar across all three apps
- `CourseNav` (hand-synced in each app) is now the ONE top bar for the whole suite:
  **brand · app tabs · masked access code (Show/Copy) · Sign out** — identical
  markup/classes so the three apps read as one signed-in app with three tabs.
- Per-app wiring (UI identical; only the source differs):
  - setup: code from the local profile; Sign out clears the profile.
  - quiz: code from cache + `GET /api/my-code` (authenticated) so it shows even
    after an SSO jump; Sign out = `DELETE /api/session`.
  - in-class: code from cache; auth via `GET /api/me`; Sign out = `DELETE /api/login`.
- Only the quiz owns `access_codes`, so only it can recover the raw code from a
  session (`/api/my-code`, self-owned, safe). In-class shows the code from the
  typed-in cache (the normal in-class flow); after an SSO-only entry it shows
  "Signed in" + Sign out without the code chip.
- Removed the now-duplicate surfaces: setup `AccessCodeBanner`, quiz `IdentityChip`,
  and the in-class signed-in pill's inline code+sign-out. Masked display everywhere
  still uses the shared `maskCode` (first char + last two).
- Switching tabs preserves the session (existing student SSO hand-off), so the bar
  never signs you out when moving between apps.

## 2026-07-03 — Shared access-code display convention + gated S1 relaxation
- **Masking convention (all 3 apps):** the access code is shown partly visible —
  first char + last two, e.g. `W•••••NF` — with an inline reveal, via a per-app
  `lib/maskCode.ts` (byte-identical copies). A student sees the same partial code
  in setup (top banner), quiz (identity chip), and in-class (signed-in pill), so
  they can recognise their own credential and confirm they're logged in correctly.
  The setup **signup box** shows the code in FULL (unhidden) at first provisioning.
- **S1 (setup credential exposure) — gated relaxation.** Previously the setup site
  returned the access code to the browser ONLY on brand-new registration. It now
  also returns it to an EXISTING student who re-confirms **GitHub username + section**
  (checked against the pre-upsert record). Still never a bare email-only lookup, so
  the anti-harvest property holds. Rationale: the invariant "GitHub linked ⇒ code
  visible" must hold on any device; students forget the code and need it to sign in.

## 2026-07-03 — Unified "warm collegiate editorial" design language (all 3 apps)
- The three apps now share one deliberate visual system so they read as one course.
  This is a **visual convention**, not a code contract — nothing shared is imported;
  each app keeps its own `globals.css` + `layout.tsx`. Recorded here so future agents
  keep them consistent.
- **Type:** Fraunces (variable serif, `opsz` axis) for display/headings + brand,
  Inter for body — both via `next/font` (`--font-display` / `--font-inter`).
- **Palette (warm neutrals over USC cardinal/gold):** `--bg #fbfaf8`,
  `--panel #ffffff`, `--panel-2 #f5f2ec`, `--border #e6e1d8`,
  `--border-strong #d6cfc1`, `--text #1c1b19`, `--muted #5c574e`,
  `--good #1f8a4c`, warm `--code-bg #201f1c`; radii 14/9; soft warm `--shadow`.
- **Depth + motion:** fixed cardinal `body::before` top-glow; 14px shadowed cards;
  cardinal focus rings (`0 0 0 4px rgba(153,0,0,.10)`); gold hairline accents on
  the one copyable/important affordance; purposeful entrance/reveal motion —
  **always** gated on `prefers-reduced-motion`.
- Reference implementation + fullest expression lives in `course_website`
  (landing, onboarding walk-through, completion card). Per-app notes in each app's
  PROGRESS. If you restyle one app, mirror the tokens/recipes in the other two.

<!-- ## YYYY-MM-DD — Short title
- What changed and why.
- Files: apps/shared/...
- Backlog: closes "<title>" -->

## 2026-07-01 — BUG 1: don't hand off SSO to the login-less Setup site
- Logged-in `CourseNav` (quiz + in-class) appended `/sso?sso=<token>` to EVERY
  cross-app link, but `course_website` (Setup) has no `/sso` route → clicking
  "Setup" from a signed-in app 404'd.
- Added an `sso` boolean to the canonical `COURSE_APPS` literal (byte-identical
  across all three copies): `sso: true` for practice + inclass, `sso: false` for
  setup. Both `CourseNav`s now only fetch `/api/handoff` + append `/sso?sso=` when
  the TARGET entry has `sso === true`; a non-SSO target follows its plain `href`
  (no token, no `/sso`). Modifier/middle-click guard + fetch-failure fallback kept.
- `copySync.test.ts` guard still green (it normalizes then compares the whole
  literal; no extraction change needed).
- Files: practice_quiz_demo/web/src/lib/courseApps.ts,
  in_class_work_app/web/src/lib/courseApps.ts, course_website/content/site.ts,
  both `CourseNav.tsx`.

## 2026-06-30 — Multi-instructor migration (Peng + Yegane)
- Introduced a **shared core** (`instructors`, `sections`, `students`,
  `access_codes`) **owned by the quiz app**, exposed to the other apps over HTTP
  (`/api/sections`, `/api/resolve-code`, `/api/ensure-code`, `/api/handoff`,
  `/sso`) — the in-class app now touches only `icw_*` and reads the core over HTTP.
- Data-driven sections (setup Professor→Section picker), per-instructor +
  super-admin admin scope (`{scope}` cookie), decoupled per-instructor
  `quiz_schedule` (`advance_at` computed at read), two-phase enrollment
  (`enrollment_open`), per-instructor GitHub org provisioning
  (`USC-DSO-576-PS`/`USC-DSO-576-YA`), on-screen access codes (no email), shared
  `data/` + `scripts/` core sync tooling, cross-app SSO via `?sso=` hand-off, and
  a copy-sync guard + CI.
- **Security fix:** every table is now **RLS deny-all**, guarded by
  `practice_quiz_demo/scripts/check_rls.py`.
- Plan: `development/shared/MIGRATION_PLAN.md` (authoritative design; §7 = the
  SHARED.md contract changes reflected here).
- Files: `SHARED.md`, `practice_quiz_demo/CLAUDE.md`, `in_class_work_app/CLAUDE.md`,
  `course_website/CLAUDE.md` (docs); implementation on `feat/multi-instructor/core`.
- Backlog: multi-instructor migration.
