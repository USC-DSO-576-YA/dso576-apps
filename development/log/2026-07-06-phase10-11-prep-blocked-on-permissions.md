# 2026-07-06 — Phases 10–11: everything prepared; four actions permission-gated

Phases 1–9 are COMPLETE and pushed (suite 412 passed + 1 skipped, tsc + build
clean, review gate passed with all findings fixed). This log records the
prepared-but-blocked cutover state.

## Done this session (phase 10 + 11 prep)

- `check_rls.py` → passes against live (16 tables, RLS all-on).
- Pre-reset data verification (counts only): 26 students (13 non-debug),
  7 attempts, 15 icw_sessions, 3 cw_repos — matches the plan §12 snapshot;
  still test data. Reset script written: `db/reset_test_data.sql` (keeps
  instructors/sections/modules/questions/schedule/debug students/eval_cache).
- Vercel project **dso-576 created and linked** (web/.vercel/project.json;
  team peng-shi-s-projects). No env vars set yet (blocked, below). Old
  projects untouched.

## Blocked in auto mode (classifier denies; needs Peng present or allow-rules)

1. **Apply `db/migrations/202610_consolidation.sql`** (psql): phase-3 FKs +
   icw_submissions rebuild (drops 2 test rows), phase-5 hw_weeks +
   calendar_sessions, phase-6 student_profiles + student_checkins.
   Down-migration ready: `202610_consolidation_down.sql`. Pre-flight
   validated (0 FK orphans).
2. **Run `db/reset_test_data.sql`** (after #1).
3. **Push the 11 env vars** to the dso-576 Vercel project (production +
   preview) from `web/.env.local`.
4. **Deploy**: preview → Chrome e2e (per plan §10.11) → `vercel --prod` →
   smoke → **delete** dso576-setup, dso576-practice-quiz,
   dso576-in-class-work, dso576-apps (stale) + remove repo-root `.vercel/`
   (links to the stale project). `quiz-project` must NOT be touched.

Unblock options: approve the permission prompts outside auto mode, or add
allow rules (e.g. `Bash(psql *)`, `Bash(vercel *)`) in .claude/settings.

## Seeding note for after the migration

`calendar_sessions` seeds from `data/calendar.csv` via
`cd scripts && uv run python import_core.py` (calendar coverage added in
phase 5). `hw_weeks` needs NO seed (ensureDefaultWeeks auto-creates on first
admin visit / first read).

## E2E checklist for the preview (plan §10.11)

signup → week-1 provision → quiz with real LLM feedback → live class open +
student submit → /hw /calendar /me → all six admin tabs in both scopes (ps +
admin) → phase-2 lock behavior (toggle enrollment off on a test section →
email+GitHub sign-in refuses with the roster message) → custom 404 → cron
endpoint with CRON_SECRET.
