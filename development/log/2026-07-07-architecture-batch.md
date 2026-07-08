# 2026-07-07 — architecture batch (durability refactors, behavior identical)

Final batch from the verified architecture review. Pure refactors + guard
tests — no behavior change; `npm test` (692 passed) + `npm run build` + `tsc`
green.

## 1. Server clock/countdown deduplicated

The server-authoritative clock (offset = `server_now` − client now, 1s tick,
remaining = `closes_at` − adjusted now) was hand-rolled three times. Now ONE
module, `web/src/components/shared/useServerClock.ts`:

- `useServerClock(serverNow?)` — offset ref; declarative sync from the latest
  `server_now` string (synced **during render**, so the first painted frame
  after a poll already counts on the server clock) + imperative `sync()` for
  hand-rolled poll loops.
- `useLiveCountdown(clock, closesAt)` — 1s tick, null when no deadline,
  negative past expiry.
- `fmtRemaining` — the ONE copy (was in StudentLive, ProjectorView, and
  admin/liveClass.ts).

Migrated `class/StudentLive.tsx` (expiry flush is now an effect on the
countdown crossing 0), `admin/LiveClassTab.tsx`, `admin/ProjectorView.tsx`.
Poll loops stayed put. Pure parts tested in `useServerClock.test.tsx`
(offset math, fmtRemaining edges, server-vs-client countdown smoke).

## 2. Anti-copy deterrent deduplicated

Quiz (QuizApp keydown + quiz/messages.ts blockHandlers) and class
(StudentLive's own BLOCK + handlers) had drifted copies. Now
`web/src/components/shared/useAntiCopy.ts`: pure `decideKeydown()` +
`readActiveContext()` + `useAntiCopy()` + `blockSurfaceHandlers()`,
parameterized by per-area messages/rules so each area's behavior is EXACT:

- quiz (`QUIZ_ANTI_COPY_RULES` in quiz/messages.ts): paste blocked everywhere
  (code-editor variant in `.code-answer`), copy/cut allowed in textareas +
  `.inputs-box` selections, devtools blocked even on the sign-in phase.
- class (`CLASS_ANTI_COPY_RULES` in StudentLive): paste blocked only in answer
  textareas, no inputs-box allowance, nothing blocked signed out.

Decision logic pinned in `useAntiCopy.test.ts` for both rule sets.

## 3. Components layer guard + moves

`web/src/components/layers.test.ts` (sibling of the lib guard): feature dirs
(`quiz/ class/ admin/ me/ hw/ setup/`) import only `shared/` + non-component
code + their own dir, never each other; `shared/` never imports a feature dir.
Pre-existing violations fixed by moving the genuinely shared pieces:

- `me/CheckinNudge.tsx` → `shared/CheckinNudge.tsx` (used by quiz + hw).
- `class/QuestionField.tsx` → `shared/QuestionField.tsx` (used by class +
  admin QuestionsTab/LaunchCard).
- MePage's exports: `CHECKIN_LABELS` → `lib/me/limits.ts`; `formatWhen` →
  `shared/format.ts` (were imported by admin/StudentDossier + me/ProfilePage).

## 4. useApiGet through fetchRetry

`lib/quiz/clientFetch.ts` → `lib/clientFetch.ts` (foundation; imports
nothing); `apiGet` now fetches through `fetchRetry`, so cold-start transients
(5xx/429/non-JSON 400) retry before any consumer sees an error; app JSON
errors still surface on the first try. Hook tests extended
(retry-then-success, no-retry-on-app-error; transient tests fake setTimeout).

## 5. instructors.ts test

`lib/core/instructors.test.ts` pins `INSTRUCTOR_IDS`, `isInstructorId`
(rejects `"all"`, wrong case, non-strings), `adminPasswordEnvVar`.

## 6. Docs

ARCHITECTURE.md: new "Components layer" subsection (§1) with the shared-hooks
inventory; §3 envelope paragraph notes the fetchRetry path.
