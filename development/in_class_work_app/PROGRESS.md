# in_class_work_app — progress log

Append-only, newest on top. See `../README.md` for the entry format.

## 2026-07-06 — FINAL ENTRY: app consolidated, log retired
- `in_class_work_app/` was deleted in the 2026-07-06 consolidation (the live
  in-class flow now lives in the single app under `web/` at `/class` + the
  admin Live Class tab). This log is closed; new work is logged in
  `development/log/YYYY-MM-DD-<topic>.md`. The old backlog was removed (see
  git history). Docs for the one-app world: `docs/OVERVIEW.md`.

## 2026-07-04 — Show the access code in the top bar (parity with quiz) + nav font
- The top bar now shows the code even after an SSO-only entry (no typed code):
  new `GET /api/my-code` reads the session's `access_code_id` and fetches the raw
  code from the quiz app via `quizClient.fetchCodeById` → the internal
  `SESSION_SECRET`-guarded `POST {quiz}/api/code-by-id`. `CourseNav` now calls
  `/api/my-code` (same shape as the quiz nav) instead of `/api/me`.
- Reverted `.course-nav .brand` and `.brandbar .title` to Inter (weight 800) to
  match the setup app's header font. Build clean; 78 tests green.

## 2026-07-03 — Unified top bar + allow paste in the access-code box
- `CourseNav` now carries the masked access code + Sign out (see the shared log).
  Removed the inline code+reveal+Sign out from the signed-in pill (`identity-confirmed`),
  which now just shows "Signed in · section" and points to the top bar. Dropped the
  now-unused `logout`/`code`/`codeRevealed` state + the `maskCode` import in StudentLive.
- **Paste fix:** the global anti-cheat `keydown` handler blocked Ctrl/Cmd+V
  everywhere, including the access-code `<input>`. Now it blocks paste ONLY inside
  answer textareas (`inTextarea()`), so students can paste their access code but
  still can't paste answers. Copy/cut deterrents unchanged.
- `CourseNav` reads auth from `GET /api/me` (for Sign out) and the code from the
  `icw_code` cache. Build clean; 78 tests green.

## 2026-07-03 — Consistent access-code masking (first + last two)
- The signed-in pill masked the code as a fixed `••••••`. Now uses the shared
  `maskCode` (new `src/lib/maskCode.ts`): first char + last two, e.g. `W•••••NF`,
  with the same inline reveal — identical to the quiz + setup apps so a student
  recognises their own code and confirms they're signed in correctly. Reveal stays
  local-only.
- No logic change. Build clean; 78 tests green.

## 2026-07-03 — Adopt the shared warm-collegiate editorial system
- Brought this app in line with the cohesive design language now shared across
  all three apps (reference: `course_website`; see `development/shared/PROGRESS.md`).
- **Fonts:** wired Fraunces (display) + Inter (body) via `next/font` in
  `src/app/layout.tsx`. Headings, `.brandbar .title`, and `.course-nav` brand use
  Fraunces; body uses Inter. (Was system-sans, no web fonts.)
- **Tokens:** warmed neutrals to the shared palette + added `--border-strong`,
  `--good-bg`, `--radius*`, `--shadow`, warm `--code-bg`.
- **Live/projected surfaces:** the projected `.join-overlay` now uses Fraunces display
  type, a radial cardinal wash, and a gold-underlined mono join URL — reads
  intentionally on the projector. `.tally-bar` gets gradient fills (the projected
  engagement moment). Warm focus rings, gold-accented `.inputs-box`, timer depth,
  `.identity-confirmed` reward.
- **Motion:** added the reduced-motion-gated layer this app previously lacked
  (card/identity/timer/overlay entrances, choice hover) **and** a global
  `prefers-reduced-motion: reduce` guard (there was none before).
- No behavior/logic changes. `npm run build` clean; all 78 tests green
  (`cookies.ts` untouched). Verified live in-browser.

## 2026-07-01 — BUG 2: show the FULL access code, labelled ("Code: …")
- StudentLive's signed-in block showed section only — no code (the perceived
  "truncation" was really the quiz app's masked `••••<last2>`; here it was simply
  absent). Added `Code: <FULL-CODE>` (monospace) under the "Signed in" line, read
  from the cached `icw_code` (state set on auth, cleared on logout). Format is now
  identical to the quiz app so a student sees the same thing in both. Not logged/sent.
- (BUG 1 shared change also touched this app's `courseApps.ts` + `CourseNav.tsx`;
  see development/shared/PROGRESS.md.)

## 2026-06-30 — CourseNav SSO target fix (/sso route, not home)
- CourseNav minted the hand-off token but navigated to `<app>?sso=<token>` (via
  `new URL(href); searchParams.set`). Target apps receive SSO at their `/sso`
  ROUTE, so the token was dropped and the student had to re-enter their code.
  Now navigates to `${base}/sso?sso=<token>` (trailing slash stripped), matching
  the quiz app's CourseNav. Fallback-to-plain-link preserved.
- Confirmed StudentLive already auto-resumes from the icw_session cookie: mount
  effect probes `GET /api/me` and, if `authed && section_id`, skips the code gate.
  No change needed there.
- Files: in_class_work_app/web/src/components/CourseNav.tsx

## 2026-06-30 — Phase 3: multi-instructor in-class app (branch feat/inclass/mi)

Implemented Phase 3 (§2.4/§3.3/§3.4 of `shared/MIGRATION_PLAN.md`): sessions are
now per-SECTION, students authenticate by shared ACCESS CODE (the name-matching
identity stack is retired), and admin is per-instructor scoped.

- **Schema** (`db/schema.sql`): `icw_sessions.section_id` (backfilled to `debug`,
  NOT NULL); replaced global `icw_one_live` with `icw_one_live_per_section`
  (partial-unique on `section_id`); pre-close guarded to run only pre-migration.
- **Student auth**: `cookies.ts` gains `signHandoff`/`verifyHandoff`; `auth.ts`
  gains `icw_session` (`SessionPayload {access_code_id, section_id?, student_id?}`),
  `readSession`/`setSessionCookie`. New routes `/api/login`, `/api/me`, `/sso`
  (SSO receiver, strips `?sso=`), `/api/handoff` (mint token for CourseNav).
- **Section resolution**: `quizClient.ts` calls the quiz app over HTTP
  (`/api/resolve-code`, `/api/sections`); section_id resolved at login and cached
  in the signed cookie (no per-save upstream hop). `sections.ts` = pure scope +
  display-label helpers.
- **Per-section session layer**: threaded `section_id` through every `sessions.ts`
  helper and `/api/{live,submit,my-submission}` + `/api/admin/{open,close,extend,
  state,sessions,submissions,export}`. `/api/admin/export` now 403s on cross-
  instructor session ids; question bank stays shared/unscoped.
- **Per-instructor admin**: `/api/admin/login` = username+password → scope
  (`all`/`ps`/`ya`); `readAdmin` returns `{scope}`; new `/api/admin/sections`;
  AdminLive gains a username field + section picker.
- **Retired**: `lib/roster.ts`, `lib/nameKey.ts`(+test), `lib/cohorts.ts`,
  `components/IdentityField.tsx`, `data/roster.json`, `GET /api/roster`, the
  `.cohort-choice`/roster CSS; StudentLive rebuilt around a code gate.
- **Tests**: per-section `openSession` isolation (`sessions.test.ts`), handoff
  round-trip (`cookies.test.ts`), scope/label (`sections.test.ts`). 74 pass;
  `npm run build` green.
- Env: added `ADMIN_PASSWORD_YA` / `ADMIN_PASSWORD_PS` (`.env.example`).

<!-- ## YYYY-MM-DD — Short title
- What changed and why.
- Files: apps/in_class_work_app/...
- Backlog: closes "<title>" -->

## 2026-07-01 — Unified silent SSO + mask access code (fix/unified-signin)
- PART A: added `GET /api/sso-offer?return=<url>` mirroring the quiz app (validates
  `return` against COURSE_APPS SSO origins; mints a hand-off token from `icw_session`
  → `<return>/sso?sso=<token>`, else `<return>/?sso=none`). New `src/lib/sso.ts`
  (byte-identical copy of the quiz app's). `StudentLive` calls `trySilentSSO("inclass")`
  after `/api/me` reports unauthenticated (stays in "loading" during the bounce so the
  code gate doesn't flash), strips `?sso=none`, and clears the guard on login. The
  `dso_sso_tried` guard is set BEFORE the redirect → at most one round-trip.
- PART B: signed-in block masks the code (`••••••`) with an inline show/hide toggle,
  identical treatment/label to the quiz app.
- Files: web/src/lib/sso.ts (+test), web/src/app/api/sso-offer/route.ts,
  web/src/components/StudentLive.tsx
- Build + `npm test` green (78 tests).

## 2026-07-02 — Cross-app admin SSO + logout (for the new setup-app admin)
- Added `signAdminHandoff`/`verifyAdminHandoff` to `lib/cookies.ts` (identical to
  the quiz + setup copies). Hardened `readAdmin` (`lib/auth.ts`) to reject tokens
  carrying a `kind` (admin-handoff replay guard).
- Added mint `GET /api/admin/handoff` + consumer `GET /admin/sso`, and an
  `AdminNav` (cross-app admin links + Log out) rendered in `AdminLive`.
- Verified: `npm test` 78 pass, `npm run build` clean.
