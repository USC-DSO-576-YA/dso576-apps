# 2026-07-08 — Smart polling (load reduction for 350 students)

## Why

Capacity analysis at 350 students: the flat 4s `GET /api/class/live` poll was
~88% of ALL function invocations (~3.6M/mo vs Vercel Hobby's 1M cap), and the
admin monitor re-pulled every student's full submissions every 4s (~300MB/wk
of Supabase egress). Peng's directive: 5s instead of 4, fast polling only while
a question is actually live, plus smarter data handling.

## What changed

1. **Shared adaptive poll hook** — `web/src/components/shared/useAdaptivePoll.ts`:
   pure `nextPollDelay({live, hidden, liveMs, idleMs})` decision + a
   setTimeout-chain hook. Fast cadence only while live; slow "discovery" poll
   while idle; **no polling while the tab is hidden** (immediate catch-up poll
   on visibilitychange→visible); the idle→live transition poll resumes the
   fast cadence at once; `resetKey` re-fires the immediate poll (new session);
   `immediate:false` for useApiGet callers that already own the initial load.
   Tests: `useAdaptivePoll.test.tsx` (fake timers + stubbed visibilityState).

2. **Student `/class`** (`StudentLive.tsx`): 4s flat → **5s live / 25s idle /
   0 hidden**. The beacon-flush-on-hide handler is untouched (separate
   visibilitychange listener); useServerClock sync unchanged (clock.sync still
   fed by every poll).

3. **Admin Live Class tab** (`LiveClassTab.tsx`): state+sessions 5s flat →
   **5s live / 15s idle**; monitor 4s → 5s (live-only, as before); both pause
   hidden. **Projector** (`ProjectorView.tsx`): 3s flat → 5s live / 15s idle,
   hidden pause (`immediate:false` — useApiGet owns the initial/section load).

4. **Incremental monitor poll** (the Supabase-egress win):
   `GET /api/admin/class/submissions?session=…&since=<cursor>` now returns only
   rows with `updated_at >= cursor` (GTE, not GT — same-millisecond commits;
   the merge is idempotent), while `cursor` (max updated_at), `total`,
   `submitted_count` and `non_submitters` stay server-authoritative every poll
   via a new lean index (`listSubmissionIndex`: student_id + updated_at +
   preview flag, **no responses jsonb**). Full fetch on first load, session
   change, unparseable cursor, and on client/server `total` mismatch (reset
   detection). Client merge is the pure `mergeMonitor` in
   `components/admin/liveClass.ts`. Rendering, the "(preview)" pill and
   `correct_choice` handling are unchanged; SessionsCard still full-fetches.
   `icw_submissions.updated_at` already existed — no schema change.

## Steady-state request math (per student on /class)

- Old: 4s flat → 900 req/hr, whether or not anything is live.
- New idle (the common case): 25s → **144 req/hr** (−84%); hidden tab → 0.
- New live (during an open question): 5s → 720 req/hr, only while live
  (questions run ~5–15 min/class).
- 350 students × a 3h week on the page: was ~945K req/wk-equivalent at 4s;
  now ~10 min live (5s) + rest idle (25s) ≈ **~186 req/student/class** vs
  ~2,700 — roughly **14× fewer** class-poll invocations.
- Monitor egress: full submissions payload now travels once per session (+
  changed rows only thereafter); the recurring cost is the lean index +
  roster (ids/names), not every student's response text every 4s.

## Files

- `web/src/components/shared/useAdaptivePoll.ts` (+ `.test.tsx`) — new
- `web/src/components/class/StudentLive.tsx`
- `web/src/components/admin/LiveClassTab.tsx`
- `web/src/components/admin/ProjectorView.tsx`
- `web/src/components/admin/liveClass.ts` (+ `.test.ts`: mergeMonitor)
- `web/src/lib/class/sessions.ts` (+ `.test.ts`: since filter, lean index)
- `web/src/app/api/admin/class/submissions/route.ts`
  (+ `../route.test.ts`: cursor filtering, full path unchanged, scope intact)
- `docs/ARCHITECTURE.md` §3 — "Live-class polling" contract paragraph

## Verification

`npm test`: 76 files, 718 passed / 1 skipped. `npx tsc --noEmit` clean.
`npm run build` green. Not committed (per instruction); live verify in the
browser still to do before deploy.

Out of scope tonight (explicit): quiz pool persistence restructuring — the
big DB lever if ever needed.

---

**REVERTED same day (Pengs call):** any polling saving trades against
responsiveness, and responsiveness wins — students watching /class must never
wait longer than the flat cadence, with zero "refresh your tab" instructions.
This commit was git-reverted in full (hook, cadences, hidden-tab pause, and
the incremental monitor cursor); only the capacity analysis + OPERATIONS §14
monitoring runbook survive. The capacity plan is therefore: **upgrade the
platforms rather than throttle the product** (see
2026-07-08-capacity-analysis.md).
