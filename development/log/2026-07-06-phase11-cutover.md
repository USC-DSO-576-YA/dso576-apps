# 2026-07-06 — Phase 11: cutover

- Peng-requested post-review restructure: split `/me` into `/profile` (the
  profile form, filled once) and `/me` (student home: check-in → one-line
  week/session reminder → quiz/in-class history + repos); added the "Me" nav
  tab (after Setup) and the account-menu "Edit profile" link; setup completion
  now points at `/profile`; fixed the empty week-1 `<code>` repo-name span on
  `/hw` and the doubled "Quiz N — Quiz N —" history headings (all composition
  sites now go through `quizHeading`).

## Cutover executed (2026-07-06 evening, all four gated actions approved by Peng)

1. `202610_consolidation.sql` applied to live (4 new tables, icw_submissions
   rebuilt on student_id, both FKs; RLS verified on=all, off=0). Calendar
   seeded via import_core.py (155 rows / 5 sections).
2. `reset_test_data.sql` run: 13 debug students kept, all non-debug data
   cleared; modules/questions/schedule/eval_cache intact.
3. 11 env vars pushed to Vercel (production + preview). CLI upgraded 54.9.1 →
   54.21.0 (old CLI had a broken non-interactive `env add preview`).
4. **Domain**: Peng switched the target to **dso576.vercel.app** (no dash).
   Project renamed dso-576 → dso576 + domain attached (rename alone doesn't
   move the canonical alias; `vercel alias set` puts it behind deployment
   protection — `vercel domains add dso576.vercel.app dso576` is the right
   move). Stale repo-root `.vercel/` removed after it hijacked one deploy to
   the old dso576-apps project.
5. **Landing** (Peng): `/` now server-redirects — student→/hw, admin→/admin,
   signed-out→/setup while any section enrolling, else /hw.
6. **/me split** (Peng): /profile = one-time profile form (account menu "Edit
   profile"); /me = student home (check-in first, one-line "Week N · Session
   S — date" reminder, past quizzes / in-class / repos); nav gains Me tab.
   Fixed: /hw empty inline-code, "Quiz N —" duplicated headings.
7. **Live prod e2e (Chrome, macOS browser; Linux extension instance was
   wedged — script injection hung on every domain)**: setup signup →
   code-shown-once → auto-signin → real GitHub repo provisioned from template
   (verified private, correct template) → /hw → MCQ commit+reveal+choice
   explanations → live-class loop (admin curl open → student saw countdown,
   submitted, autosave → monitor + CSV (section/instructor/mcq_score) →
   close) → /calendar merged-cell render → /me check-in + profile save +
   history + repos → code Show/Copy → sign out → wrong-code guidance →
   code sign-in → lost-code UI present → /profile → custom 404 →
   short-answer commit → REAL OpenRouter eval returned personalized feedback
   → enrollment lock → exact "Rosters are final" refusal → unlock → all three
   admin scopes authenticate → cron 401/ok±secret. Admin-tab visual
   walkthrough pending (Peng types the password; no credential in transcript).
8. Old Vercel projects DELETED via REST (CLI rm is interactive-only):
   dso576-setup, dso576-practice-quiz, dso576-in-class-work, dso576-apps.
   `quiz-project` untouched.
9. Test data still live for Peng's admin walkthrough: student "E2E Test
   Student" (e2e.test.student@usc.edu, mon_wed) + 1 closed icw session + repo
   USC-DSO-576-PS/01-onboarding-e2e-test-student. Clean up after.

Preview-mode design approved → development/shared/PREVIEW_MODE_PLAN.md
(implement post-cutover; deletes the debug section + 13 students).
