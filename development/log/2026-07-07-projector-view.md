# 2026-07-07 — Anonymous projector view + /hw live-question banner

Peng approved a "like Poll Everywhere, but don't need to do crazy things"
classroom feature: an anonymous projected view of the live in-class question,
plus a slim "live question open" banner on /hw. Deliberately simple — no
reactions, animations, QR codes, or websockets; plain 3 s polling like the
Live Class tab.

## What was built

**`/admin/projector`** (admin cookie required; auth enforced by the API, same
pattern as `/admin/student/[id]`):

- Big-type, high-contrast view: question title + prompt (markdown via the
  shared `PromptView` components), `InputsBox` when the question has input
  data, a 1 s countdown to `closes_at` (server-clock offset), and a live
  "N responded" count. Polls every 3 s via `useApiGet` + `setInterval(retry)`.
- Two toggles, OFF by default and reset when the session changes:
  **Show results** (anonymous per-choice horizontal tally bars for MCQs,
  "N answered" for text fields) and **Reveal answer** (highlights the correct
  MCQ choice; turning it on implies Show results, hiding results re-hides it).
- Open-ended fields NEVER show student text on the projector — count only.
  No student names anywhere. `?section=` param + picker; default = the
  caller's first in-scope section with a live question. Calm "No live
  question" screen otherwise. The global top bar is hidden via
  `body.projector-mode` so F11 gives a clean projected screen.
- Entry point: a **Projector ↗** link beside the admin tab bar in
  `AdminShell.tsx` (kept OUTSIDE the `role="tablist"` element, and outside
  `LiveClassTab.tsx`, which another agent owns today).

**`GET /api/admin/class/projector?section=`** — one small admin route
(`requireAdmin` first line, `canActOnSection` on the requested section)
composing existing lib/class helpers: `getLiveSession` +
`listSubmissionsWithStudents`, with the anonymous math in a new pure module
`web/src/lib/class/tally.ts` (`computeFieldTallies`, `countedSubmissions`).
Preview submissions are excluded from the responded count and every tally
(the live monitor's rule). The payload carries `correct_choice` (admin-only,
for the reveal toggle) but no names/emails/ids/response text.

**/hw banner** — `GET /api/hw` now also returns `live_class: { open: boolean }`,
computed in the ROUTE (route-layer composition; lib/hw still never imports
lib/class) from `getLiveSession` for the student's section. The boolean is
ALL that crosses — nothing about the question. `HomeworkView.tsx` renders a
slim gold banner ("A live question is open in class — Go to Class →" →
`/class`) when open. Skipped the optional `useApiGet` migration of
HomeworkView to keep the diff small (its 401→sign-in + nudge follow-up fetch
would have grown it).

## Files

- `web/src/lib/class/tally.ts` + `tally.test.ts` (pure tally math, 6 tests)
- `web/src/app/api/admin/class/projector/route.ts` + `route.test.ts`
  (7 tests: 401 first-line, out-of-scope 403, tally correctness with preview
  excluded, no-live shape, default-section pick, anonymity assertion)
- `web/src/app/admin/projector/page.tsx`,
  `web/src/components/admin/ProjectorView.tsx`
- `web/src/app/api/hw/route.ts` + NEW `route.test.ts` (5 tests: 401, flag
  present/absent, section-less identity, exact-shape strip assertion — no
  `correct_choice`/title/prompt/`closes_at` anywhere in the /hw payload)
- `web/src/components/hw/HomeworkView.tsx` (banner),
  `web/src/components/admin/AdminShell.tsx` (tabs-row wrapper + link)
- `web/src/styles/admin.css` (`.projector-*`, `.admin-tabs-row`,
  `.admin-projector-link`; tokens only, no horizontal scroll, sized for
  1280×720+), `web/src/styles/hw.css` (`.hw-live-banner`, gold surface with
  `--gold-ink` text)
- Docs: `docs/OPERATIONS.md` §1 (projector workflow + student banner note),
  `docs/ARCHITECTURE.md` route map, `docs/OVERVIEW.md` URL map + live-class
  routing row.

## Verification

`cd web && npm test` — 66 files, 608 passed (1 skipped, pre-existing).
`npm run build` — green; `/admin/projector` and `/api/admin/class/projector`
both in the route manifest. No dev server was run against the live DB.
