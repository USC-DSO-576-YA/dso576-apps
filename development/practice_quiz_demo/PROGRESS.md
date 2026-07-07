# practice_quiz_demo — progress log

Append-only, newest on top. See `../README.md` for the entry format.

## 2026-07-06 — FINAL ENTRY: app consolidated, log retired
- `practice_quiz_demo/` was deleted in the 2026-07-06 consolidation (the quiz
  engine, admin, cron, scripts and data moved into the single app: `web/`,
  `scripts/`, `data/`, `db/`). This log is closed; new work is logged in
  `development/log/YYYY-MM-DD-<topic>.md`. The old backlog was removed (see
  git history). Docs for the one-app world: `docs/OVERVIEW.md`.

## 2026-07-04 — Internal /api/code-by-id (lets in-class show the code) + nav font
- New **`POST /api/code-by-id`**: internal, server-to-server, `SESSION_SECRET`-guarded
  (`x-internal-key`), returns the raw code for an `access_code_id` (reuses `getCodeById`).
  The in-class app calls it so its top bar can show the code (see shared log).
- Reverted `.course-nav .brand` to Inter (weight 800) to match the setup app's
  header; it had been Fraunces here. Build clean; 94 tests green.

## 2026-07-03 — Unified top bar + GET /api/my-code
- `CourseNav` now carries the masked access code + Sign out (see the shared log).
  Removed the in-body `IdentityChip` from StudentApp (code+sign-out now in the bar),
  and its now-unused `signOut`/`localStorageCode`/`maskCode` import.
- New **`GET /api/my-code`** (+ `getCodeById` in `lib/attempt.ts`): returns the
  signed-in student's OWN code for their session cookie, so the top bar shows the
  code even after a cross-app SSO hand-off (whose token carries only the opaque
  access_code_id). Requires the student's own session; never a stranger-keyed lookup.
- `CourseNav` reconciles the `pq_code` cache with `/api/my-code`; Sign out =
  `DELETE /api/session` + clear cache. Build clean; 94 tests green.

## 2026-07-03 — Consistent access-code masking (first + last two)
- The signed-in `IdentityChip` masked the code as a fixed `••••••`. Now uses the
  shared `maskCode` (new `src/lib/maskCode.ts`): first char + last two, e.g.
  `W•••••NF`, with the same inline reveal. Identical treatment in setup + in-class
  so a student recognises their own code and can confirm they're signed in as
  themselves. Reveal stays local-only (never logged/sent).
- No logic change. Build clean; 94 tests green.

## 2026-07-03 — Adopt the shared warm-collegiate editorial system
- Brought this app in line with the cohesive design language now shared across
  all three apps (reference: `course_website`; see `development/shared/PROGRESS.md`).
- **Fonts:** wired Fraunces (display) + Inter (body) via `next/font` in
  `src/app/layout.tsx` (`--font-display` / `--font-inter`). Headings + `.course-nav`
  brand now use Fraunces; body uses Inter. (Was system-sans, no web fonts.)
- **Tokens:** warmed the neutrals to the shared palette (`--bg #fbfaf8`,
  `--panel-2 #f5f2ec`, `--border #e6e1d8`, `--muted #5c574e`, warm `--code-bg`),
  added `--border-strong`, `--good-bg`, `--radius*`, `--shadow`.
- **Surfaces/motion:** warm top-glow (`body::before`), 14px shadowed cards, cardinal
  input focus rings, gradient progress fill, gold-accented `.inputs-box`, warm
  `.ai-feedback`/`.banner`. Reveal/verdict/confirm entrance motion, button hover
  lift — all gated on `prefers-reduced-motion`. Deliberately did **not** animate
  `.card` (the quiz reuses one card node per question — would re-fire on each "Next").
- No behavior/logic changes. `npm run build` clean; all 94 tests green (incl.
  `copySync.test.ts` — `cookies.ts` untouched). Verified live in-browser.

## 2026-07-01 — Cross-app: GET /api/sections includes the shared (null-instructor) bucket
- Bug: `GET /api/sections` served `loadRealSections()` (is_real=true only), so the
  shared `debug` section (instructor_id IS NULL, is_real=false) was absent. The
  in-class app's `canActOnSection` resolves ownership from this list, so a scoped
  instructor (e.g. `ya`) opening an in-class question for `debug` got a 403 — even
  though the quiz app itself lets any instructor act on `debug` (isInScope allows
  instructor_id === null). Inconsistent.
- Fix: added `loadSectionsForApi()` in `src/lib/sections.ts` selecting
  `is_real = true OR instructor_id IS NULL` (`.or("is_real.eq.true,instructor_id.is.null")`),
  and pointed the `/api/sections` route at it. `loadRealSections()` is UNCHANGED and
  still real-only — the cron `advanceSectionsBySchedule` (admin.ts) keeps looping
  real sections only, so `debug` is never auto-advanced. Shared `SECTION_SELECT` +
  `mapSectionRow` extracted to avoid duplication. `RealSection` shape unchanged.
- Setup picker (course_website `AccountLink.tsx`) already filters sections by the
  selected professor (`s.instructor_id === professor`) and disables the Section
  select until a professor is chosen — so the null-instructor `debug` never appears
  and students can't self-enroll into it. No change needed there.
- Tests: added `loadRealSections`/`loadSectionsForApi` unit tests (mock the Supabase
  builder, assert the real-only path uses `.eq(is_real,true)` with no OR, and the API
  path unions `instructor_id.is.null` and returns the shared row). Quiz app
  `npm test` 86 pass/1 skip + `npm run build` green; course_website build green;
  in_class_work_app test (74) + build green.
- Files: practice_quiz_demo/web/src/lib/sections.ts,
  practice_quiz_demo/web/src/app/api/sections/route.ts,
  practice_quiz_demo/web/src/lib/sections.test.ts

## 2026-07-01 — BUG 2: show the FULL access code, labelled ("Code: …")
- `IdentityChip` (StudentApp.tsx) rendered `code ••••<last2>` — no colon, masked,
  confusing. Now shows `Code: <FULL-CODE>` in monospace (falls back to "signed in"
  when no cached code), matching the in-class app exactly. Code is read from the
  same localStorage cache as before — not logged or sent anywhere new.
- (BUG 1 shared change also touched this app's `courseApps.ts` + `CourseNav.tsx`;
  see development/shared/PROGRESS.md.)

## 2026-06-30 — Phase 5 remainder: round-trip tooling, copy-sync guard, CI

- **Data round-trip tooling** (all connect via `DATABASE_URL`; each has a
  no-DB dry mode):
  - `scripts/export_core.py` (`--out`, `--dry`): read-only dump of instructors /
    sections (incl. `enrollment_open`) / quiz_schedule to `scripts/out/` in the
    SAME shape as `data/*` so the export can be edited and re-imported.
  - `scripts/import_core.py` (`--from`, `--prune`, `--dry-run`): symmetric with
    export; UPSERT-by-key reusing seed_core's `upsert_*` with
    `write_enrollment_open=True` (offline import CAN change the flag). NO deletes
    by default; `--prune` deletes rows absent from the files, FK-safe
    (quiz_schedule → sections → instructors), with a printed summary.
  - `scripts/import_roster.py` (`--roster`, col overrides, `--dry-run`): USC
    roster CSV → DB. Upsert-by-normalized-email, section_id set AUTHORITATIVELY
    from the roster's section_number, code minted for new students (reuses
    seed_roster's `ensure_code`), and `on_roster=false` for students in a covered
    section but absent from the file — SCOPED to the file's sections. No deletes.
  - `scripts/export_students.py` (`--out`, `--include-debug`, `--dry`): one row
    per student (name, email, section label+time, instructor, access_code,
    github_username, cw_repos.status, quiz progress = questions short of
    required_count) → `scripts/out/students.csv`. Local-only.
- **Security gitignore**: broadened `scripts/.gitignore` from `codes-week*.csv`
  to `codes*.csv` + `students*.csv` (seed_roster writes `codes.csv`; the new
  export writes `students.csv`). Confirmed `scripts/out/` is gitignored.
- **Copy-sync guard** `web/src/lib/copySync.test.ts` (vitest): normalizes
  (strip comments + whitespace) then asserts byte-equality of the shared
  `sign/verify/safeEqual/signHandoff/verifyHandoff` bodies in both `cookies.ts`
  copies + the `COURSE_APPS` literal across all three apps (extracted by content,
  not filename). Excludes `auth.ts` (intentionally divergent).
  - **Real drift found + fixed**: `signHandoff`/`verifyHandoff` differed — quiz
    took `(accessCodeId: string)`, in-class took `(payload: HandoffPayload)`.
    Wire format matched, but bodies didn't. Aligned BOTH to the object form
    (added `HandoffPayload` to the quiz copy; dropped the in-class
    `HANDOFF_TTL_SECONDS` const for the literal `60`), and updated the quiz
    caller (`api/handoff/route.ts`) + `cookies.test.ts` to the object arg.
- **CI** `.github/workflows/ci.yml`: matrix over the three app dirs; each runs
  `npm ci` + `npm run test --if-present` + `npm run build` on Node 20.
  check_rls.py deliberately NOT in CI (needs live DB).
- **Nav polish**: quiz `CourseNav.go()` now has the modifier/middle-click guard
  (`defaultPrevented|meta|ctrl|shift|alt|button!==0`) so cmd/ctrl/middle-click
  opens in a new tab, matching the in-class CourseNav.
- Verified: 4 scripts `py_compile` + dry modes OK (incl. roster col auto-detect +
  unknown-section rejection); quiz `npm test` 84 pass/1 skip incl. copySync (6);
  in-class `npm test` 74 pass; both apps `npm run build` typecheck clean; CI yaml
  parses.
- Files: practice_quiz_demo/scripts/{export_core,import_core,import_roster,
  export_students}.py, practice_quiz_demo/scripts/.gitignore,
  practice_quiz_demo/web/src/lib/{cookies.ts,cookies.test.ts,copySync.test.ts},
  practice_quiz_demo/web/src/app/api/handoff/route.ts,
  practice_quiz_demo/web/src/components/CourseNav.tsx,
  in_class_work_app/web/src/lib/cookies.ts, .github/workflows/ci.yml

## 2026-06-30 — Cross-app SSO: resolve-code by access_code_id
- `/api/resolve-code` now accepts `{ code }` OR `{ access_code_id }` (same
  `{access_code_id, student_id, section_id}` shape out; 404 on unknown). The
  in-class `/sso` hand-off carries only the access_code_id, so it could not
  resolve a section before this.
- Added `resolveStudentById()` in `lib/attempt.ts` (mirrors resolveStudentByCode,
  keyed by access_codes.id) + `lib/attempt.test.ts` (3 unit tests, supabase stubbed).
- Verified quiz StudentApp already auto-resumes an SSO session: mount calls
  `loadAttempt()` → `GET /api/attempt` (cookie-backed) before any pq_code fallback,
  so a valid pq_session loads the quiz with no code entry. No change needed there.
- Files: practice_quiz_demo/web/src/app/api/resolve-code/route.ts,
  practice_quiz_demo/web/src/lib/attempt.ts, .../lib/attempt.test.ts

## 2026-06-30 — Multi-instructor migration Phase 2 (quiz app code)

- Implemented the quiz-app code from `development/shared/MIGRATION_PLAN.md`
  §3.2/§3.4/§5/§5b (branch `feat/quiz/mi`). Reads DB only; no live-DB writes.
- **Data-driven sections:** new `src/lib/sections.ts` (`loadRealSections()`,
  `loadInstructors()`, `isInScope`/`sectionsInScope` scope helpers, `AdminScope`).
  Dropped the `RealSectionId` section-id union + `REAL_SECTIONS`; section ids are
  now `string`. Kept `MeetingDays = "mon_wed"|"tue_thu"` (schedule key only) in
  `src/data/schedule.ts` (`SCHEDULE`/`resolveActiveQuiz` retained as empty-DB
  fallback). Updated every call site (schedule.ts, schedule-db.ts, admin.ts,
  AdminApp.tsx dropdowns, api/admin/{roster,students,sections,schedule,download,
  progress,codes}).
- **Decoupled schedule:** `schedule-db.ts` reads the re-keyed `quiz_schedule` by
  `(instructor_id, meeting_days)` and composes `advance_at = quiz_date @
  section.meeting_time` (per-section), keyed by section id; SAFE fallback (skips a
  section with no track — never indexes undefined). `advanceSectionsBySchedule`
  loops `loadRealSections()`.
- **New HTTP contracts (consumed by the other two apps):** `GET /api/sections`,
  `POST /api/resolve-code`, `POST /api/ensure-code`, `GET /api/handoff`, `/sso`.
- **Super-admin + per-instructor scope (D2):** login reads `{username,password}`
  → scope `all`/`ps`/`ya`; cookie payload `{scope}`; `readAdmin` returns
  `{scope}|null`. Every admin route scopes its queries; section-targeted writes
  403 out of scope. Added a username field to the admin login form.
- **Enrollment toggle:** `POST /api/admin/enrollment {target,open}` (single id or
  `'in_scope'` wildcard), scoped + reversible, plus admin UI panel.
- **quiz_change_log** written at the single `setSectionQuiz` choke point
  (`"trigger"` quoted; covers manual + cron); **cron_health** upserted at the end
  of a successful advance-sections run.
- **Cross-app SSO (§3.4):** `signHandoff`/`verifyHandoff` in `cookies.ts`
  (`kind:"handoff"`, 60s, shared `SESSION_SECRET`); `/api/handoff` mints a fresh
  token; `/sso` verifies + sets `pq_session` + 302 to home with `sso` stripped;
  `CourseNav` (now a client component) intercepts cross-app clicks → fetch
  `/api/handoff` → navigate to `<app>/sso?sso=<token>` (fallback: plain nav).
- **Cron:** `web/vercel.json` now 7 every-day once-daily entries (`0 16..22 * *
  *`) — Hobby-legal, holiday/DST robust.
- **Schedule write path dropped** (`POST /api/admin/schedule` gone); schedule
  view is read-only; the `ScheduleEditor` datetime inputs/Save were removed.
- **Tests:** hand-off round-trip/≤60s/tamper/kind-guard (cookies.test.ts), admin
  scope (sections.test.ts), advance_at composition across the Nov 1 2026 DST
  fall-back + per-section behavior, and a self-contained `data/quiz_schedule.csv`
  ↔ seed guard (schedule.test.ts; dropped the build_syllabi cross-repo block).
- Validated: `npm run build` OK; vitest 75 pass / 1 skip.

## 2026-06-30 — Multi-instructor migration Phase 1 (shared DB foundation)

- Implemented the DB/data/scripts foundation from `development/shared/MIGRATION_PLAN.md`
  §1/§2/§4/§8 step 1. No app code, no live-DB writes (files + local validation only).
- New idempotent, FK-safe migration `db/migrations/202609_multi_instructor.sql`:
  creates `instructors` (seeds ps/ya), extends `sections`
  (instructor_id/meeting_days/meeting_time/section_number/enrollment_open + backfill
  + ya_a/ya_b/ya_c insert), re-keys `quiz_schedule` to
  (instructor_id, meeting_days, quiz_number, quiz_date) — dropping the v1 shape and
  any `quiz_calendar` (guarded so re-runs don't drop live data), adds
  `cron_health` + `quiz_change_log`, adds `students.on_roster`, and sets
  `export_responses` to `security_invoker=on`. Every new table has RLS enabled
  (deny-all, no policies).
- Updated canonical `db/schema.sql` to match the new shape (additive/idempotent).
- Neutralized `db/migrations/202606_quiz_schedule.sql`: legacy INSERT wrapped in a
  column-existence guard + header note (superseded, must not be replayed as-is).
- Data files (source of truth, §4): `data/instructors.json`, `data/sections.json`
  (6 sections incl debug), `data/quiz_schedule.csv` (39 rows; ya/mon_wed = copy of
  ps/mon_wed dates).
- Scripts: `scripts/seed_core.py` (idempotent FK-safe upsert, no silent deletes,
  enrollment_open insert-only unless `--write-enrollment-open`, `--dry-run` needs no
  DB) and `scripts/check_rls.py` (asserts RLS on every public base table; `--dry`).
- Validated: `npm run build` passes; `vitest run` 55 pass / 3 skip; both scripts
  `py_compile` + `--dry-run`/`--dry` OK; CSV = 39 rows + header; ya/mon_wed dates
  equal ps/mon_wed.
- Files: practice_quiz_demo/{db/migrations/202609_multi_instructor.sql,
  db/migrations/202606_quiz_schedule.sql, db/migrations/202608_practice_v2.sql,
  db/schema.sql, data/*.json, data/quiz_schedule.csv,
  scripts/seed_core.py, scripts/check_rls.py}

<!-- ## YYYY-MM-DD — Short title
- What changed and why.
- Files: apps/practice_quiz_demo/...
- Backlog: closes "<title>" -->

## 2026-07-01 — Unified silent SSO + mask access code (fix/unified-signin)
- PART A: added `GET /api/sso-offer?return=<url>` — validates `return` against the
  SSO-capable COURSE_APPS origins (open-redirect guard), and if `pq_session` exists
  mints a hand-off token → `<return>/sso?sso=<token>`, else → `<return>/?sso=none`.
  New `src/lib/sso.ts` (copy-synced with in-class) holds `validReturnOrigin`,
  `trySilentSSO` (sets the `dso_sso_tried` sessionStorage guard BEFORE redirecting →
  provably ≤1 bounce), `clearSsoTried`, `stripSsoNoneParam`. `StudentApp` calls
  `trySilentSSO("practice")` only after `/api/attempt` returns a true 401 (401 vs 409
  now distinguished via a `LoadResult` union), strips `?sso=none`, and clears the
  guard on manual login. copySync.test now also guards sso.ts byte-identity.
- PART B: `IdentityChip` masks the code (`••••••`) with an inline show/hide toggle.
- Files: web/src/lib/sso.ts (+test), web/src/app/api/sso-offer/route.ts,
  web/src/components/StudentApp.tsx, web/src/lib/copySync.test.ts
- Build + `npm test` green (95 tests, 1 skipped).

## 2026-07-02 — Fix: OpenRouter AI feedback hangs forever
- **Symptom:** Short-answer AI feedback "takes forever and hangs."
- **Root cause:** Primary model `qwen/qwen3.7-plus` silently began emitting an
  extended-thinking `reasoning` trace (not present at the 2026-06 bake-off),
  turning a ~2.5s grade into ~23s. Reproduced live: 23.3s w/ reasoning vs 2.7s
  with it disabled. Two amplifiers made "slow" into "hang": (1) `gradeShortAnswer`
  `fetch` had no timeout; (2) `GET /api/evaluation` re-kicks `evaluateItem` on
  every "pending" poll, so 23s evals stack overlapping calls on the same item →
  rate-limit/failover → never converges, client polls forever.
- **Fix (both are config knobs — llm-config.ts owns all LLM knobs):**
  - `disableReasoning: true` → sends OpenRouter `reasoning:{enabled:false}`.
    23.3s → 2.7s, clean English feedback, reasoning_len=0. Harmless for
    non-reasoning fallbacks (glm-5.2, gemini-3.1-flash-lite).
  - `timeoutMs: 30_000` → `AbortSignal.timeout` on the fetch; on timeout it throws
    (caught → item marked failed/retryable), never stuck "pending".
- Files: web/src/data/llm-config.ts, web/src/lib/llm.ts
- Verified: tsc clean; `npm test` 94 pass / 1 skipped; live slug validation green.

## 2026-07-02 — Cross-app admin SSO + logout (for the new setup-app admin)
- Added `signAdminHandoff`/`verifyAdminHandoff` to `lib/cookies.ts` (kept the 5
  copySync-guarded fns untouched; new pair is not guarded but mirrored into
  in-class + setup identically).
- Hardened `readAdmin` (`lib/auth.ts`) to reject any token carrying a `kind` — a
  60s admin-handoff ticket must not be replayable as a full pq_admin cookie. Added
  `clearAdminCookie` + `POST /api/admin/logout` (this app had no logout route).
- Added mint `GET /api/admin/handoff` + consumer `GET /admin/sso`, and an
  `AdminNav` (cross-app admin links + Log out) rendered in `AdminApp`.
- Verified: `npm test` 94 pass / 1 skipped (copySync green), `npm run build` clean.
