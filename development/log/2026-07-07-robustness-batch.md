# 2026-07-07 — Robustness batch (lazy advance, chunked provisioning, cron health, schedule warnings)

Findings from the verified robustness review, implemented as one batch.

## 1. Lazy quiz advance (P1)

Vercel Hobby cron precision is ±59 min, so the 8 class-aligned
`advance-sections` fires in `web/vercel.json` can land before class start
(no-op) and not again until after class — a section could sit on last week's
quiz for a whole period. The advance now **self-heals on quiz load**:

- `healSectionQuiz(sectionId)` in `web/src/lib/quiz/advance.ts` — reads the
  section row + its schedule (`getScheduleRows` now accepts a
  `ScheduleSection` subset), and advances a behind-schedule REAL section
  forward-only through `setSectionQuiz`. Debug/shared sections, ahead/equal
  sections, and unresolvable schedules are strict no-ops.
- `setSectionQuiz` is now **concurrent-safe**: the UPDATE is conditional
  (`current_module_id is null OR neq target`), and the change-log row is
  written only by the caller whose UPDATE actually flipped the row — two
  students opening the quiz at class start produce one update, one log row.
  New trigger value `'heal'` (schema comment + DATA_MODEL updated; text
  column, no constraint, no migration needed). It also returns `module_id`.
- `GET /api/quiz/attempt` runs the heal before `loadQuizContext` (skipped for
  preview identities; heal failures are logged and never break the load; a
  pinned `active_module_id` is never overridden — the flip applies only when
  the identity was following the section's stale module).
- The cron stays as backstop; docs updated (ARCHITECTURE cron/advance section,
  OPERATIONS §2/§9, OVERVIEW routing row).

## 2. Chunked section provisioning

`provisionSectionWeek` looped every student sequentially (~4 GitHub calls +
up to ~12s backoff each) in one request → 504 + partial work on big sections.
Now: `opts.limit` caps GitHub attempts per call (already-invited students are
detected in one `cw_repos` read, report "skipped", never eat the limit), and
the result carries `{ done, remaining }`. The route
(`/api/admin/hw/provision`) passes `limit: 15` and `maxDuration = 60`;
`AdminHomework.tsx` loops until `done`, showing "N/M students processed…" and
merging per-student rows (invited wins over a later skipped).
`scripts/provision_week.py` untouched (documented bulk path; no-limit call
processes everyone).

## 3. maxDuration on /api/setup/provision

`export const maxDuration = 60` — single student, but the same GitHub retry
backoff applies.

## 4. Cron health error recording

`/api/cron/advance-sections` now records
`recordCronHealth("advance-sections", "error", message)` when the advance
throws (then 500s via guard) — `last_status` can no longer read a stale "ok"
through failing runs.

## 5. Unresolvable schedule = loud admin warning

`buildQuizStatusRows` now sets `schedule_unresolvable: true` for an
instructor-owned section with no resolvable schedule entries (null/malformed
meeting_time, unseeded track with no code fallback) — previously
indistinguishable from the shared bucket's normal "no schedule".
`QuizzesTab.tsx` renders "⚠ no meeting time — never auto-advances" in the
Schedule-says cell. OPERATIONS §2 documents the fix path.

## Tests

New/updated: `lib/quiz/advance.test.ts` (new, 10 tests: heal semantics +
conditional-update race safety), `adminStatus.test.ts`,
`hw/homework.test.ts` (chunking: limit respected, done/remaining math,
idempotent re-run), `api/quiz/attempt/route.test.ts` (heal wiring, pin
survival, preview skip, failure isolation), `api/cron/advance-sections/
route.test.ts` (error heartbeat), `api/admin/hw/route.test.ts` (limit +
done/remaining passthrough). Full `npm test` + `npm run build` green.
