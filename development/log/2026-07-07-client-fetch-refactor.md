# 2026-07-07 — Client data layer: envelope everywhere + shared fetch hooks

## Why

Four routes still returned bare JSON instead of the app's standard
`{ ok: true, … }` envelope (a shape split that already caused one client drift
bug), and ~11 client components each hand-rolled the same
fetch/loading/error/retry state — `/api/auth/me` alone was fetched six
different ways.

## What changed

**Envelope normalization (additive — payload fields unchanged):**
- `GET /api/quiz/attempt` → `{ ok: true, …state }`
- `GET /api/sections` → `{ ok: true, instructors, sections }`
- `GET /api/class/live` → `{ ok: true, live, section_known, … }`
- `GET /api/class/my-submission` → `{ ok: true, found, … }`
- (audited every other route: all already enveloped, incl. the dossier)
- New route tests pin the envelope + guard order:
  `api/sections/route.test.ts`, `api/quiz/attempt/route.test.ts`,
  `api/class/routes.test.ts` (14 tests; the quiz/class strip guards run REAL).

**Shared hooks (`web/src/components/shared/`):**
- `useApiGet.ts` — `apiGet()` (fetch + JSON + the ok-check; a 2xx without
  `ok:true` throws `bad_envelope`) and `useApiGet(url | null)` with
  data/loading/error/retry/setData. `null` url = idle (wait for auth); url
  change refetches; stale data is kept through refetch failures; error is
  carried as `ApiGetError { status, code }`. No polling option — no migrated
  consumer needed one (StudentLive's live poll stays hand-rolled by design:
  it's a stateful realtime loop with session-change side effects).
- `useStudentAuth.ts` — the ONE reading of `GET /api/auth/me`, exposing
  `{ identity, sectionLabel, activeQuiz, loading, signedOut, error, retry }`.
  401 = `signedOut` (a state, not an error); any other failure nulls the
  identity so no page trusts a stale sign-in.
- 17 hook unit tests (`useApiGet.test.tsx`, jsdom + a minimal renderHook —
  new devDependency: `jsdom`; no @testing-library needed).

**Migrated consumers** (same UX — spinners, error copy, retry buttons):
TopBar, SignInCard (sections list), StudentLive (auth check; a poll 401 now
re-checks /api/auth/me), MePage (auth + profile/quiz-history/class-history/
calendar as four idle-until-authed useApiGet's; section retry buttons now
retry just their section), ProfilePage, Pathway, AccountStep (auth + sections;
post-signup identity stays a local override — no extra round-trip), and admin
OverviewTab, QuizzesTab, QuestionsTab, AdminHomework, StudentDossier
(status-mapped 401/403/404 states preserved; patchEval now via setData).
Left alone: all POST/mutation fetches, QuizApp (fetchRetry; the envelope is
additive so no edit was forced), AccountStep's provision-status read (part of
the mutation flow), and the files owned by other agents (hw views, RosterTab,
LiveClassTab).

**Docs:** ARCHITECTURE.md §3 now states the envelope invariant and the
hooks-for-loads rule.

## Numbers

- Existing routes/components: +328 / −528 (net −200 lines); hooks add 152.
- `npm test`: 63 files, 590 passed / 1 skipped. `npm run build`: green.
- Pre-existing (untouched): `tsc --noEmit` error in
  `api/admin/roster/participation.test.ts` (repo_error optionality) — present
  on the clean tree too; `next build` doesn't typecheck test files.
