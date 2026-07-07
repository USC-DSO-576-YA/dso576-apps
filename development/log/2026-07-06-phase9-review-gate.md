# 2026-07-06 — Phase 9: review-gate fixes (三-reviewer findings + new tests)

Fixer pass over the phase-9 review gate: all 27 findings addressed, 4 new
test suites added (route-guard scan, cron auth, access-code exposure,
finalize semantics) plus unit coverage for the new core helpers.

Baseline: 378 passed + 1 skipped, build green.
After: **403 passed + 1 skipped (43 files)**, `tsc --noEmit` clean,
`npm run build` green. Net test delta: −4 (deleted `answered.test.ts` with
its dead module) + 29 new.

## Findings fixed

CRITICAL

1. **Lost-code recovery UI** — `SignInCard` grew a "Lost your code?" mode
   (email + GitHub username → `POST /api/auth/login {email, github_username}`,
   which the API already supported). The server `message` is surfaced
   verbatim — the roster_locked "Rosters are final…" text and the not_found
   guidance (with the /setup link only for not_found). Entry link sits in the
   code-entry mode's back-row.

MAJOR

2. **Row-cap truncation (grading data)** — new `core/chunk.ts` with
   `chunk()` (moved out of quiz/participation) and `fetchAllRows()` (a
   `.range()` pagination loop with a stable `.order()`, page size 1000, loops
   until a short page). Wired into `quiz/participation.ts` (attempts +
   committed items per chunk), `class/participation.ts` (sessions read,
   submissions join — now also chunked through `.in()`), and
   `class/sessions.ts` `listSessions` (sessions + the submission-count read).
3. **CSV formula injection in the roster export** — the neutralizing
   `escapeCsv` moved to `core/csv.ts`; `class/csv.ts` imports + re-exports it
   (layer-clean), and `core/roster.ts` `toCsv` now uses it instead of its
   RFC-4180-only `csvCell` (deleted).
4. **Landing quiz card printed a raw module UUID** — `GET /api/auth/me` now
   returns `active_quiz: { quiz_number, heading }` (route-layer composition:
   `getModuleById` + `quizHeading` from lib/quiz), and `app/page.tsx` renders
   "Quiz N — Title".
5. **rate_limited login UX** — SignInCard maps `rate_limited` →
   "Too many attempts — wait a minute and try again." on both the code and
   lost-code paths (no more misleading "No account found" + setup link).
6. **Markdown overflow outside `.qcontent`** — the `/me` quiz prompt, AI
   feedback and model answer, the dossier prompt + AI feedback, and the /hw
   instructions markdown are now wrapped in `.qcontent`, so fenced code
   blocks/tables scroll in place.
7. **Admin tabs hanging on "Loading…"** — LiveClassTab, QuizzesTab and
   QuestionsTab got the RosterTab error+retry pattern (error card + "Try
   again"; QuestionsTab also stops masquerading a failed load as "No
   questions yet").
8. **/me masking fetch failures as empty states** — per-section error
   tracking (profile/check-ins/repos, quiz history, in-class work) with
   "Couldn't load …" + Try again cards instead of empty-state copy.
9. **SignInCard sections dropdown** — a failed `/api/sections` fetch shows an
   error note + Try again (re-arms the fetch effect); a genuinely empty list
   shows the "No class sections are open for sign-up yet" copy.

MINOR

10. Cron bearer compare → `safeEqual` (constant-time HMAC compare from
    auth/cookies).
11. `canActOnSection` now verifies the section EXISTS before the
    super-admin shortcut (garbage id → false → route 403/404, not an FK 500).
12. Deleted `lib/quiz/answered.ts` + its test — verified zero non-test
    consumers (`isAnswered`/`countAnswered`/`SHORT_ANSWER_WARN_THRESHOLD`
    appear nowhere else; QuizApp computes its own `answered`). Also removed
    the now-orphaned `DraftAnswer` interface from quiz/types.ts.
13. Stale refs: the `TODO(phase 7)` in quiz/advance.ts replaced with the
    factual note; the dossier's "arrive with phase-7" participation note
    replaced by ACTUALLY WIRING IN the two Roster-tab numbers
    (in-class submitted/held/rate + current-quiz committed/required) via the
    existing participation libs (route-layer composition), rendered in
    StudentDossier.
14. `guard()` widened to `() => Promise<Response>`; the hand-rolled
    try/catch copies in `admin/roster/export` and `admin/class/export` are
    gone (both now `return guard(...)`).
15. SignInCard signup fallback map: added `github_taken` + `rate_limited`
    entries (matching AccountStep's copy).
16. Docs: OPERATIONS.md notes the in-app quiz ZIP export was replaced by
    `scripts/pull_responses.py`; ANALYTICS.md notes the Roster tab covers the
    current quiz only — past-quiz class-wide view is
    `pull_responses.py --participation`.
17. `/setup/[os]`: sr-only `<h1>{OS} setup guide</h1>` in Pathway.
18. ARIA: AdminShell + help tabs got ids, `aria-controls`, `tabpanel`
    wrappers, roving tabindex, and Left/Right arrow-key handling. TopBar menu
    dropped `role="menu"`/`menuitem` (+ the stale `aria-haspopup`) in favor of
    a plain labelled popover (`role="group"`) — the simpler correct option.
19. LiveClassTab "N of M responded" is a polite `role="status"` live region.
20. Quiz Toast: keyboard-accessible ✕ close button (styled in
    components.css; stopPropagation so the click-anywhere close doesn't
    double-fire).
21. SignInCard one-time code Copy button shows "Copied ✓" for 1.6s (TopBar
    pattern).
22. Touch targets: `@media (max-width: 640px)` bumps `.checkbtn` to
    44×44 and `.modeswitch`/`.linkpill` to `min-height: 44px`.
23. `components.css` disabled-button slate hexes → `var(--muted)` /
    `var(--panel)` (warm palette tokens).
24. Stale "phase-5 minimal shell / only Homework live" comments removed from
    `app/admin/page.tsx` and `styles/admin.css` (also the "click-through
    lands with phase 7" line in StudentDossier).
25. HomeworkView due-items `key={item}` → composite `key={`${i}-${item}`}`.
26. QuestionsTab save/archive/move: network/HTTP failures now surface as
    user-visible messages (editor error for save; a `role="alert"` list
    message for archive/restore/reorder).
27. Label associations: QuestionsTab choices label ↔
    `role="radiogroup"` + `aria-labelledby`; LiveClassTab time-limit label ↔
    `role="group"` + `aria-labelledby`.

## New tests

- **T1** `lib/route-guards.test.ts` — static scan of every
  `app/api/**/route.ts`: must contain a sanctioned guard
  (requireStudent/requireAdmin/readStudentSession/allow(/CRON_SECRET);
  any direct db usage must come after the first guard; allowlist =
  `sections` (public) + `auth/admin/logout` (cookie-clear only) — note
  login/signup/admin-login pass via their `allow()` rate limiter, so the
  allowlist is smaller than the reviewer's sketch. 4 tests.
- **T2** `app/api/cron/advance-sections/route.test.ts` — unset secret in
  prod → 401 (advance never runs); wrong/missing bearer → 401; correct
  bearer → 200 + heartbeat; unset secret outside prod still runs. 5 tests.
- **T3** access-code exposure — `lib/core/access-code-exposure.test.ts`
  (static: only `core/identity.ts` + `core/roster.ts` may reference
  `access_codes`) + an explicit `"code" in row === false` assertion in the
  mocked roster-list route test. 2 new tests + 1 strengthened.
- **T4** `lib/class/sessions.test.ts` — the fake builder now captures upsert
  payloads; new test asserts the autosave payload OMITS the `submitted_at`
  key entirely (finalize stamps it), so conflict-update can never null-clear
  a finalize.
- Plus: `core/chunk.test.ts` (chunk + fetchAllRows pagination-until-short-
  page, exact window math, error propagation — 7 tests), `core/csv.test.ts`
  (escapeCsv passthrough/quoting/injection — 4), `canActOnSection` suite in
  `core/sections.test.ts` (existence check for 'all', empty id, scope matrix
  — 4), roster `toCsv` formula-injection test, dossier route tests updated
  for the wired-in participation numbers (+ a no-section null-rate test).

## Disagreements / notes

- **#12**: verified rather than assumed — `answered.ts` truly had zero
  non-test consumers, so it was deleted as instructed (with its orphaned
  `DraftAnswer` type).
- **T1 allowlist**: the reviewer listed auth login/signup + admin/login as
  allowlist entries; they actually carry the `allow()` rate-limit guard,
  which the scan recognizes as sanctioned — so they're covered by the rule,
  not exempted from it. Only truly guard-free routes (public sections list,
  logout cookie-clear) are allowlisted.
- **#13**: chose the "wire the numbers in" option over rewording the note —
  it was trivial via the existing participation libs and the dossier now
  matches the Roster tab.
- **Test count**: 378 → 403 passed (the 4 deleted `answered.test.ts` tests
  are more than replaced).

Verification: `npx vitest run` → 43 files, 403 passed + 1 skipped;
`npx tsc --noEmit` clean; `npm run build` green. No commits made.

## Round 2 (workflow code-review)

Second fixer pass over 10 verified findings from the workflow code review —
several were regressions introduced by round 1. Baseline 403 passed + 1
skipped; after: **412 passed + 1 skipped (43 files)**, `tsc --noEmit` clean,
`npm run build` green. No commits.

1. **SignInCard signup dead-end** — when /api/sections failed or came back
   empty, the required `<select>` was removed but the form stayed
   submittable → "Please pick your section." with no picker. Now a
   `sectionsReady` guard disables the submit button while the list is
   loading/failed/empty; the field-level error + "Try again" hint stays
   adjacent to the section field.
2. **`canActOnSection` blocked retired sections** — the round-1 existence
   check resolved via `loadSectionsForApi()` (is_real=true OR shared), so
   retired (is_real=false) sections 403'd even for the super-admin and the
   OWNING instructor (historical exports/dossiers unreachable). It now
   queries the `sections` table directly (`.eq(id).maybeSingle()`, any row
   counts); scope rule unchanged: 'all' → any existing section, ps/ya →
   owned (`instructor_id === scope`, retired or not) or shared (NULL).
   Tests: retired-section matrix (all/owner/other) + an assertion that the
   lookup filters by id only, never the is_real/shared API filter.
3. **Cron auth hidden SESSION_SECRET dependency** — round 1's `safeEqual`
   HMACs with SESSION_SECRET (throws when unset), so a CRON_SECRET-valid
   request 500'd on an unrelated missing env var. Replaced with a local
   `tokenEqual` (node:crypto `timingSafeEqual` on utf8 buffers behind a
   length-equality guard — fine for a high-entropy bearer). The test suite
   now runs with SESSION_SECRET deliberately UNSET + an explicit
   no-hidden-dependency test (6 tests).
4. **/api/auth/me 500 on cosmetic enrichment** — the section-label /
   active-quiz-heading lookups could throw → 500 → every page treated the
   student as signed out. The enrichment is now try/caught and degrades
   `section_label`/`active_quiz` to null; identity always returns.
5. **MePage check-in hidden by profile error** — `CheckinCard` was inside
   the profile-section error branch though the check-in POST doesn't depend
   on the profile GET. It now renders unconditionally; the error card covers
   profile/repos only (the history list, which does come from that payload,
   is simply empty).
6. **`fetchAllRows` duplicate rows under concurrent inserts** — offset
   pagination without snapshot consistency let a row be served by two
   windows (participation overcounts, e.g. 9/8 sessions). Drained rows are
   now deduped by a unique key (`keyOf` param, default the row's `id`;
   keyFn for composite keys; throws if the key column wasn't selected).
   The residual SKIP risk is documented as acceptable (momentary undercount,
   next poll self-heals). Callers updated to select the `id` key:
   quiz/participation attempt_items, class/participation sessions +
   submissions, class/sessions listSessions. +3 chunk tests (boundary-shift
   dedupe, composite keyFn, missing-key throw).
7. **QuestionsTab stale/contradictory errors** — `load()` never cleared
   `listErr` on success (permanent "Couldn't refresh") and an initial
   failure rendered two error blocks. Now: success clears `listErr`; the
   render shows ONE error state (`listState === "error"` → load-failed +
   retry block; `listErr` banner only over a ready list). `move()` re-stamps
   its reorder error after the reload so the clearing doesn't eat it.
8. **Dangling `aria-controls`** — AdminShell (+ /help, same pattern) gave
   each tab a per-tab panel id while only the active panel renders, so
   unselected tabs referenced nonexistent ids. Both now use ONE static panel
   id (`admin-panel` / `help-panel`) on the rendered panel, and every tab's
   `aria-controls` points at it.
9. **SignInCard mode-switch duplication** — the seven inline
   `onClick={() => { setError(null); setMode(x); }}` copies collapsed into a
   `switchMode(mode)` helper (also adopted by the two footer buttons that
   previously forgot the error reset).
10. **`listSessions` drained the whole submissions table** — the per-session
    counts read every `icw_submissions` row in the DB. It now fetches only
    the returned sessions' rows: `.in("session_id", ids)` chunked at 200 ids,
    each chunk drained via the deduped `fetchAllRows` (`id` key). New
    listSessions tests assert the scoped `.in()` (captured by the fake
    builder), per-session counts, and the empty-scope short-circuit.

Verification: `npx vitest run` → 43 files, 412 passed + 1 skipped;
`npx tsc --noEmit` clean; `npm run build` green. No commits made.
