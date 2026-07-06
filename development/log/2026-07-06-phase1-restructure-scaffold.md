# 2026-07-06 — Consolidation phase 1: preserve + restructure + scaffold

Plan: `development/shared/CONSOLIDATION_PLAN.md` (§10 phase 1, facts in §12).
Everything below ended green: new `web/` suite **48/48** + build ✓, old quiz
suite **94 pass / 1 skip**, old in-class suite **78 pass**, scripts pytest ✓.

## What happened

1. **Secrets preserved FIRST**: `practice_quiz_demo/.env` → repo-root `.env` +
   `web/.env.local` (both gitignored, verified; all 14 vars present).
2. **Restructure**: `scripts/`, `data/`, `db/` git-mv'd from
   `practice_quiz_demo/` to the repo top level. The two old quiz tests that
   read `../../../data/*` were re-pointed one level up; `db.py` already
   accepted a repo-root `.env`, and `check_rls.py` passes from the new
   location.
3. **Merged canonical `db/schema.sql`**: all 16 live tables +
   `export_responses` view + 16 `enable row level security` statements, in one
   file organized core / quiz / in-class / provisioning / views / RLS,
   introspected against live prod (column order, constraint names, FK actions
   match live). Drift documented in-file: `modules_quiz_number_uniq` is a named
   index live (not the old inline unique); migration-added columns trail their
   tables. `db/README.md` rewritten. `db/migrations/` untouched;
   `202610_consolidation.sql` starts when phase 3 makes the first DB change.
4. **Scripts audit (§5c)** — full log: `2026-07-06-scripts-audit.md`.
   Deleted `seed_roster.py` (code-mint helpers absorbed into
   `import_roster.py`), `grade_and_email.py` + `email_template.md`. Deviation:
   `skills-lock.json` KEPT — it locks the vendored skills in
   `scripts/.agents/skills/`, not orphaned. Found+fixed: `seed_questions.py`
   default banks path broken by the move; `enrich_mcq_explanations.py` used
   undeclared `requests`. All 11 surviving CLIs now argparse + `--help`;
   `roster.csv` confirmed fictional sample data.
5. **CI rewritten**: matrix gains `web`; the three old apps stay until their
   folders are deleted (remove each entry in the same commit that deletes its
   folder). New `scripts` job runs pytest via uv (verified green with a clean
   env — no secrets needed).
6. **`web/` scaffolded** (pinned: Next ^15.5.19, React 19.1.0, TS strict,
   vitest ^2.1.2, supabase-js ^2.108.x — NOT Next 16, no Tailwind):
   - `lib/`: `db.ts`, `http.ts` (+`HttpError` so guards are a route's first
     line), `auth/cookies.ts` (sign/verify/safeEqual only — SSO/handoff halves
     NOT ported), `auth/session.ts` (`dso_session` {access_code_id} HMAC ~120d
     httpOnly Lax; `dso_admin` {scope}; requireStudent/requireAdmin; admin
     mapping admin/ps/ya), `core/identity.ts` (THE signup fn — rejects existing
     email, no relink; email+GitHub login gated on `enrollment_open`, distinct
     `roster_locked` result checked BEFORE the GitHub match so a locked roster
     can't confirm pairs; uscId; GH_RE), `core/sections.ts`, `core/maskCode.ts`
     (full mask), `core/ratelimit.ts` (ported from in-class).
   - API: `POST /api/auth/signup` + `POST/DELETE /api/auth/login` (both
     rate-limited, uniform errors), `GET /api/auth/me`, `GET /api/auth/my-code`,
     `POST /api/auth/admin/login|logout`, `GET /api/sections`.
   - UI shell: layout + TopBar (menu with masked code, Show/Copy via
     `/api/auth/my-code`, no localStorage), inline `SignInCard` (two buttons,
     code-shown-once signup), landing stub, `styles/` tokens→base→chrome→
     components (USC palette, Inter+Fraunces, light only).
   - Tests (48): cookie round-trip/tamper/expiry, full masking, email+GitHub
     matching incl. roster_locked, signup-rejects-existing-email, ratelimit,
     layer guard (features↛features, core↛features), uscId.
   - Post-review fix (Peng's agent review): `ensureCodeRow` now re-reads on ANY
     duplicate insert error so a concurrent same-student mint returns the
     winner's row instead of retrying to a 500.
   - Favicon is a placeholder `icon.svg` — no old app shipped a favicon asset.
7. Old-app baselines re-run and green after all of the above.

## State for the next session

- Phases 2–11 remain. Next: **phase 2 — quiz area** (port under the 94-test
  safety net; then `/quiz`, APIs, cron, `listPastAttempts`).
- No DB changes made this phase (first one lands at the start of phase 3).
- Old apps still deployed and untouched functionally; `web/` not yet linked to
  a Vercel project (that's phase 11 territory, `vercel link` from `web/`).
