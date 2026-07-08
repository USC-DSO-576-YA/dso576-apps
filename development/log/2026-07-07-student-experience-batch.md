# 2026-07-07 — Student-experience batch (verified review findings)

Ten fixes from the live student-experience review (bar: "verify that your work
registered" must be obvious; never strand a stuck student). All student-facing,
no schema changes, no route renames.

1. **Lost-code dead loop (P1)** — `SignInCard` lost-code `not_found` no longer
   links to signup (which rejects `email_exists` and points back — a full
   lockout loop). New copy: double-check email + GitHub, or email your
   instructor. Signup `email_exists` server message now points at "Lost your
   code?" and the instructor as the last resort (`api/auth/signup/route.ts`).
2. **Commit failure persistence** — `QuestionCard` keeps a persistent inline
   error + Retry next to the Commit button until a retry succeeds (the 5s toast
   alone left the question looking committable). Tested in
   `QuestionCard.test.tsx` (fail → inline error → retry → reveal).
3. **Auth rate limit vs classroom NAT** — new `allowAuth()` (120 hits/10s/IP,
   own bucket) on student login + signup; everything else (admin login,
   class submit, checkin) keeps the default 20. Code-space (30^8) + uniform
   errors stay the primary defense. Tests in `ratelimit.test.ts`;
   `route-guards.test.ts` scan now sanctions `allowAuth(`.
4. **Gate signup next step** — `SignInCard`'s post-signup code screen adds
   "Next: set up your laptop & get your class repo → Setup" (/setup link).
5. **No-quiz copy is now true** — verified against `advance.ts`/`schedule.ts`:
   once a quiz opens it stays current all week. `messages.ts` + `QuizApp`
   no-quiz card now say first quiz opens at class time and each week's quiz
   stays open all week for practice.
6. **Drafts count, say so** — verified `tally.ts` (drafts counted) +
   `sessions.ts` (close auto-finalizes): `StudentLive` shows "Saved answers are
   recorded even if you don't tap Submit." while unsubmitted.
7. **Done-for-the-week visibility** — `QuizRunner` shows "Week's practice
   complete ✓ — recorded for participation. Extra questions are optional
   practice." at the meters AND at the question position; `/me` week line
   echoes it (computed from data already on the page, no new fetch).
8. **/hw deadline** — `/api/hw` now route-composes `hw_due_before` (the NEXT
   quiz's `advance_at` from `lib/quiz/schedule-db`, best-effort null);
   `HomeworkView` renders "Due before your quiz on Wed, Sep 9, 12:30 pm (start
   of class)." with a truthful static fallback. Route tests + `formatDueBefore`
   tests added.
9. **github_taken copy** — clear typo/instructor guidance in `SignInCard` +
   `AccountStep`.
10. **Terminology** — the weekly quiz obligation is "required practice" on
    /quiz + /me ("Required practice: 2/3", meter aria-label, nudge message);
    "Homework" is reserved for /hw repo work. UI copy only — ids/fields
    (`is_homework`, `homework_committed`), routes, CSS untouched.

`npm test` (664 passed / 1 skipped), `tsc --noEmit`, `npm run build` all green.
