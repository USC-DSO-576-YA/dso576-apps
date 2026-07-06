# 2026-07-06 — Phase 6: /me + dossier (consolidation plan §3/§4/§5b/§5d/§6)

## What landed

**DB (piece already in `db/migrations/202610_consolidation.sql`, NOT yet applied
live — all tests mocked):** `student_profiles` (1:1, five text fields +
updated_at) and `student_checkins` (append-only status + optional message).

**lib/me (NEW feature area — profiles + check-ins ONLY):**
- `web/src/lib/me/profile.ts` — plan §4 shapes verbatim: `StudentProfile`
  {preferred_name, background, interests, goals, anything_else, updated_at}
  (anything_else = the catch-all; NO questions field), `CheckinStatus`
  going_well|getting_by|struggling, `Checkin` {status, message?, created_at}.
  `getProfile` (empty default when never saved), `upsertProfile` (PATCH-merge,
  caps enforced: name 80 / fields 2000, reject not truncate), `addCheckin`
  (closed enum + message ≤ 2000, trimmed), `listCheckins`, `lastCheckinAt`,
  `latestCheckins(scope)` — the phase-7 Overview feed rows (latest per student,
  scope-filtered via core/sections; NULL-section students treated as shared).
- `web/src/lib/me/limits.ts` — client-safe caps/enum (UI maxLength = API caps).
- `web/src/lib/me/nudge.ts` — pure nudge conditions: `homeworkJustCompleted`
  (crossing required_count during THIS visit) and `checkinStale` (> 7 days or
  never; unparseable = stale).

**The layer rule and the dossier:** `getStudentDossier` does NOT live in lib/me
— it needs quiz + class + repo reads and feature areas must never import each
other (lib/layers.test.ts stays untouched and green). The assembly lives in the
ROUTE layer: `web/src/app/api/admin/student/[id]/route.ts` composes lib/me
(profile/check-ins) + lib/quiz `listPastAttempts` + lib/class
`listStudentHistory` (end-of-session reflections ride along naturally) +
core/github `listReposForStudent`. `pickLatestAttempt` sits beside it in
`[id]/dossier.ts` (route files may only export verbs).

**Student APIs:** `GET/PATCH /api/me/profile` (GET also returns recent
check-ins, `last_checkin_at` for the /hw nudge, client-safe repos, and
`provisionable` for the §5d debug note), `POST /api/me/checkin` (requireStudent
first line; light rate limit keyed per student). All guards first-line.

**Admin:** `GET /api/admin/student/:id` — requireAdmin first, 404 unknown,
scope check on the student's section (NULL section = shared, any instructor),
full dossier + cheap participation numbers (attempts / committed items /
class submissions) + a clean note that whole-term rates land with phase 7's
Roster columns. Real `assertNoNeverClient` runs on the payload — the rubric
can never leave, even to an admin page. `/admin/student/[id]` page
(`components/admin/StudentDossier.tsx`) renders it: profile, check-in history
with struggling highlighted, latest quiz answers + AI feedback, in-class
responses, repos, participation placeholder. Reachable by URL now; roster
click-through comes with phase 7.

**/me page** (`app/me/page.tsx` + `components/me/MePage.tsx`): editable profile
card, check-in widget (three statuses + optional note + history), past quizzes
(GET /api/quiz/history — expandable committed items with AI feedback + model
answers), in-class work (GET /api/class/history), Repos section (every cw_repos
row, GitHub links). Debug student (§5d): name stands in for the email, history
works, repos section shows the non-provisionable note. Signed out → shared
inline SignInCard.

**Nudges (non-blocking, dismissible, visit-only):**
`components/me/CheckinNudge.tsx`; /quiz shows it once when homework_committed
crosses required_count during the visit (no nag on reloading an
already-complete quiz); /hw shows it when `last_checkin_at` (from the profile
GET) is stale. Post-setup: `OnboardingComplete` gained a "tell your instructor
about yourself →" /me prompt for signed-in finishers.

**Styles:** `styles/me.css` (scoped .me-area + .checkin-nudge + .dossier-*),
imported in layout after hw.css.

## Tests / verification

- `npx vitest run`: **290 passed + 1 skipped** (was 250 + 1; +40: lib/me
  profile 14, nudge 9, /api/me routes 9, dossier route 8). Layer guard green —
  untouched.
- `npx tsc --noEmit` clean; `npm run build` green (all new routes/pages in the
  manifest).
- No commits, no live DB writes, no secrets touched.

## Notes for phase 7

- Roster tab: link student names to `/admin/student/[id]`; Check-in column +
  Overview feed consume `latestCheckins(scope)` (already tested).
- Participation columns replace the dossier's placeholder numbers.
- The phase-6 migration piece still needs to be applied live before /me can
  save profiles/check-ins against prod.
