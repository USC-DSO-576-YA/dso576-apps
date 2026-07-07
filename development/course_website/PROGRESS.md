# course_website — progress log

Append-only, newest on top. See `../README.md` for the entry format.

## 2026-07-06 — FINAL ENTRY: app consolidated, log retired
- `course_website/` was deleted in the 2026-07-06 consolidation (its setup
  pathway, provisioning, and roster admin now live in the single app under
  `web/`). This log is closed; new work is logged in
  `development/log/YYYY-MM-DD-<topic>.md`. The old backlog was removed (see
  git history). Docs for the one-app world: `docs/OVERVIEW.md`.

## 2026-07-04 — Returning-student code on load + tabs carry sign-in into the other apps
- **Code shows on return.** A returning linked student (profile has GitHub but no
  cached code) saw "You're all set" and an empty top bar. New read-only, gated
  `POST /api/my-code` ({email, github, section}) returns their code iff GitHub
  (+section) match the record (same gate as /api/profile, no upsert). New
  `CodeSync` (in the layout) calls it on load when linked-but-codeless and persists
  the code; nav + completion card + account box subscribe to the profile and light
  up. Verified against the real returning account.
- **Tabs/buttons carry the sign-in.** Setup has no session, so its Practice-Quiz /
  In-Class tabs (and the completion card's Open-app buttons) dumped students at the
  login screen. New `POST /api/handoff` ({code} → resolves access_code_id → signs
  the standard ~60s student SSO token) + `lib/ssoLink.openWithSso`; CourseNav +
  OnboardingComplete use it. Verified end-to-end: setup → quiz and setup → in-class
  both land signed in (authed, code shown) with no retype.

## 2026-07-03 — Unified top bar (code + Sign out in CourseNav); drop AccessCodeBanner
- `CourseNav` now carries the masked access code (Show/Copy) + a Sign out button
  (see the shared log) — the same bar the quiz + in-class apps show. Removed the
  separate sticky `AccessCodeBanner` (its job, code pinned at top, now lives in the
  unified bar, so the top of every setup page matches the other apps).
- The code still appears in FULL in the GitHub-signup box (unchanged) and on the
  completion card; the bar reads it from the local profile. Sign out clears the
  local profile. Build clean.

## 2026-07-03 — Access code always visible after GitHub link (gated) + shown in full at signup
- Problem: after linking GitHub, the access code often wasn't shown. Root cause was
  S1 — `/api/profile` returned the code ONLY on brand-new registration; existing
  students (re-tests, returning users, cleared storage) got `code: null`, so the
  sticky banner had nothing to read. A re-save also wiped any cached code to null.
- Invariant restored: GitHub-linked ⇒ access code visible. Changes:
  - **`app/api/profile/route.ts` (gated S1 relaxation):** POST now also returns the
    code to an EXISTING student who re-confirms **both** their GitHub username and
    section (compared against `v.existing`, captured before the upsert). Never a
    bare email-only lookup — a stranger who only knows a USC email still can't
    harvest the code. (Decision: user chose "show, but gate it".)
  - **`components/AccountLink.tsx`:** never overwrite a known code with null on
    re-save (`nextCode = data.code ?? code`); show the code **in full (unhidden)**
    right in the signup box with a Copy button (`.account-code`) — the moment they
    first see it — while the top banner keeps a masked, reveal-on-click copy.
- Masked display everywhere uses `lib/maskCode.ts` (first char + last two, e.g.
  `W•••••NF`); the quiz + in-class apps now mask identically (see their logs).
- Build clean. Deployed.

## 2026-07-03 — Editorial pass 2: extend the warm-collegiate system sitewide
- This app is the **reference implementation** of the shared "warm collegiate
  editorial" design language now used across all three apps (see
  `development/shared/PROGRESS.md`).
- Extended the treatment (previously only on the walk-through + completion card)
  to every remaining screen via one additive block in `app/globals.css`:
  - **Landing:** editorial hero with a cardinal uppercase kicker (new
    `.hero-eyebrow`, added in `app/page.tsx`) + gold-flanked rule; staggered
    entrance motion; `.summary` as a gold-topped card with green check bullets;
    refined `.os-card` tiles (gold hairline crown on the detected OS).
  - **Help:** cards that lift on hover, `[open]` accent, focus-ring on `.search`.
  - **Glossary:** restructured to a two-column definition list (`.gterm`/`.gdef`
    in `app/glossary/page.tsx`); terms set in Fraunces cardinal.
  - **Account form** (the key conversion moment): numbered step badges, warm
    panel, cardinal focus rings, access-code confirmation styled as a small reward.
  - **Step cards / expert mode:** Fraunces on `.step2 h4`; refined command box.
  - **Admin:** restrained polish — uppercase table headers, row hover, warm login card.
- All motion gated on `prefers-reduced-motion`. Verified live in-browser (Fraunces
  on headings, warm `#fbfaf8` canvas, new hero/summary/glossary render). Build clean.

## 2026-07-01 — BUG 3: duplicate GitHub username → friendly 400, not raw 500
- `POST /api/profile` threw an unhandled unique violation
  (`students_github_idx`, SQLSTATE 23505) when a GitHub username was already linked
  to a DIFFERENT student, surfacing as a 500 `server_error`.
- `lib/students.ts`: `upsertProfile` now detects the 23505 on `students_github_idx`
  (code + constraint/`github` in message/details) and throws a typed
  `GithubTakenError`. The route catches it → 400 `github_taken`. The normal
  `onConflict:"email"` update (same email re-submitting) is untouched.
- `AccountLink.messageFor` maps `github_taken` to: "That GitHub username is already
  linked to another student — make sure you entered your own username."
- (BUG 1 shared change also touched `content/site.ts`; see development/shared.)

## 2026-06-30 — Multi-instructor migration Phase 4 (setup site code)
- Made the setup site data-driven + multi-instructor per MIGRATION_PLAN §3.1/§3.1b/§2.5/§3.4.
- Sections/instructors now come from the quiz app's `GET /api/sections` over HTTP
  (via a thin same-origin proxy); removed the hardcoded `SECTIONS`/`SectionId`/`isSection`
  from `content/site.ts`. Added `RealSection`/`Instructor` types, a `formatMeeting`
  day/time formatter, and a `quizAppUrl()` helper (derived from `COURSE_APPS`, overridable
  by `QUIZ_APP_URL`).
- `AccountLink.tsx` is async: fetches `/api/sections` on mount with loading/error/empty
  states; adds a Professor select that filters the Section select; renders option labels
  from `meeting_days`+`meeting_time`; shows the access code + per-instructor org copy.
- Enrollment lifecycle gate (§3.1b): `validateProfile` is async — resolves email existence
  first (existing → relink, section/professor ignored; new → require section∈professor AND
  `enrollment_open`, else `enrollment_closed`). `upsertProfile` splits new-vs-existing.
- Per-instructor org provisioning (§2.5): `github.ts`/`provision.ts` thread `org`, resolved
  from student→section→instructor→github_org; `cw_repos.org` column added; stale
  `USC-DSO-576-Shi` defaults → `USC-DSO-576-PS`.
- Access code minted+displayed (§3.1/E1) via quiz app `POST /api/ensure-code`, surfaced in
  `/api/profile` + `/api/provision` responses and the saved UI.
- Files: content/{site.ts,stages.ts}, components/{AccountLink.tsx,Pathway.tsx},
  lib/{sections.ts(new),validate.ts,students.ts,provision.ts,github.ts,profile.ts},
  app/api/{sections(new),profile,provision}/route.ts, db/schema.sql, .env.example
- Verify: `npm run build` passes (typecheck clean). `npm run lint` not runnable repo-wide
  (no ESLint config in any of the three apps; `next lint` prompts interactively) —
  pre-existing, unchanged. No test runner in this app (quiz app owns tests).

<!-- ## YYYY-MM-DD — Short title
- What changed and why.
- Files: apps/course_website/...
- Backlog: closes "<title>" -->

## 2026-07-01 — Fix /api/provision access-code leak (fix/unified-signin, PART C)
- `/api/provision` (UNAUTHENTICATED, email-keyed) no longer returns `code` — removed
  the `ensureAccessCode` call + `code` from the JSON (H1 credential leak). AccountLink
  `onProvision` no longer reads `data.code`; the on-screen code for a genuinely new
  self-registration now comes solely from `POST /api/profile` (unchanged — returns
  `code` only when `created`). Provision `persist` keeps the existing `code` state.
- Files: app/api/provision/route.ts, components/AccountLink.tsx
- Build green.

## 2026-07-02 — Professor admin: roster · codes · GitHub · participation · CSV
- Added a full admin at `/admin` (previously no auth at all in this app).
- **Auth (Phase 1):** bootstrapped `lib/cookies.ts` (byte-identical shared copy +
  admin-handoff), `lib/auth.ts` (`cw_admin` cookie, `readAdmin` with kind-guard),
  `lib/adminScope.ts`; `POST /api/admin/{login,logout}`. Same logins as the other
  apps (`SESSION_SECRET` + `ADMIN_PASSWORD*`).
- **Roster (Phase 2):** `lib/adminRoster.ts` reads the shared core + cw_repos
  DIRECTLY from Supabase (per user decision — all 3 apps share one project), folds
  in a cross-app PARTICIPATION SUMMARY (quiz: attempts/attempt_items last-activity
  + committed count; in-class: icw_submissions/icw_sessions last-activity + current
  question), and mints access codes itself (`lib/codes.ts`). Inline edit of
  name/email/github (writes `students`, GithubTakenError handling); CSV export (no
  response content). UI: `app/admin/page.tsx` + `components/AdminApp.tsx` (self-gates
  to a login form on 401). API: `GET roster`, `GET roster/export`, `PATCH student`,
  `POST ensure-code`. Scope-filtered throughout.
- **Cross-app toggle + logout (Phase 3):** `components/AdminNav.tsx`, admin-handoff
  mint `GET /api/admin/handoff` + consumer `GET /admin/sso` (sets cw_admin from a
  60s ticket). One login → toggle to the quiz/in-class admins with no re-login.
- **Docs (Phase 4):** documented new shared contracts in `../SHARED.md`.
- Verified: `npm run build` clean (all admin routes present); shared cookies stay
  byte-identical (quiz copySync green). Live smoke test against the real DB: login
  (super + scoped `ya`), roster (13 seeded students, participation summary), mint
  code, and CSV export all work. See `../SHARED.md` for the relaxed direct-read
  exception and the admin-SSO contract.
- **Env consolidation:** removed this app's `.env.example` (and the in-class one).
  `../practice_quiz_demo/.env.example` is now the SINGLE canonical template for all
  three apps + scripts; real values live in the gitignored `../practice_quiz_demo/.env`.
  Created `course_website/.env.local` (gitignored) from those shared values.
