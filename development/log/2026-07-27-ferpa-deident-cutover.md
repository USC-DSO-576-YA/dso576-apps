# 2026-07-27 — FERPA de-identification: full implementation + live cutover

Implemented `development/shared/FERPA_DEIDENT_PLAN.md` (v4 final, signed off
2026-07-26) end to end and cut the live system over. The app is now fully
pseudonymous: an account is a public handle (`S-` + 6) + a secret 12-char
access code minted offline from the roster; the DB stores no name, email,
GitHub username, or time-of-day on any account-linked row.

## What landed (checkpoint commits on main)

1. **24e6414** — `db/migrations/202614_deidentify.sql` (+`_down`),
   `db/schema.sql` rewrite (19 tables + 1 view; pg_dump-equivalence-verified
   byte-identical on a scratch Postgres 16), scripts pipeline rewrite
   (deleted: import_roster/provision_week/export_students/roster.csv/
   db-backup.yml; new: identifiers.py + shared fixture, mint_accounts.py,
   deident_tables.py, check_deident.py, purge_term.py, export_accounts.py,
   github_invites.py), web mechanical rename students→accounts.
2. **01abd7f** — auth rewrite: no signup surface, code-only login
   (uniform `ok`/`bad_code`/`rate_limited`), `first_login_on`,
   `lib/core/identifier.ts` + `core/pacific.ts`, mintAccount, SignInCard
   with lost-code panel.
3. **907220b** — student surface: /me account card (PUBLIC handle / SECRET
   code badging, Reveal), instructor-note banner, /profile deleted,
   check-ins date-only, shared FreeTextNotice, /hw clone-only
   (clone command + ZIP + private-week note), setup/help/glossary rewrites.
4. **cf98d31** — admin console: Accounts tab (chips incl. Never-signed-in,
   at-risk filter + identity-free export, emergency Add, Reveal/Re-mint,
   Delete w/ preview-refusal, find-by-handle), dossier redaction (check-in /
   in-class / clear-answer with hash-before-clear; participation credit
   survives), warm-up toggle excluded from BOTH participation sides,
   late-enrollee fairness via created_on, submitted-boolean live class.
5. **7ca7320** — quiz date-only (`committed_on`), AI failure marker
   `{error,message,attempts,prompt_version}` + capped auto-retry,
   enrollment_open fully removed (landing: signed-out → /hw), identity-sweep
   + serialization guard tests, telemetry posture verified, final-week
   download nudge, full docs rewrite (OVERVIEW/ARCHITECTURE/DATA_MODEL/
   ANALYTICS/OPERATIONS/EXTENDING/CLAUDE.md — OPERATIONS is the complete
   runbook with exact commands).
6. **d7c3238** — security-review fixes (adversarial opus review: no
   blockers; all 9 surfaces PASS): check_deident segment-based identity
   matching + unlinked-account-table guard, dossier 404/403 oracle closed,
   /api/sections admin-gated, dead bulk code helper deleted.
7. **be43b48** — cutover: migration applied to live (2026-07-27), wipe
   (only the 2 preview rows existed), check_rls + check_deident green on
   live, GITHUB_* env vars removed from Vercel, prod deployed.
8. (final checkpoint) — E2E + quality-review fixes: formatWhen date-only
   TZ bug, mint --sync dry-run false-fail, reactivation upsert, mask-length
   unification, doc polish.

Syllabus (course_contents repo, commit 67e3675): plan §6 compact set folded
in; per-student-repo/"timestamped" contradictions fixed; both syllabi rebuilt.

## Verification

- Scratch-DB rehearsal: old schema + fixtures → migration → assertions →
  down → re-up; new schema.sql pg_dump byte-identical; checkers green.
- Gates at every checkpoint: `npm test` + `npm run build` (final ~806 tests)
  and `uv run pytest` (207) + ruff.
- Adversarial security review (opus): no blockers; findings fixed pre-deploy.
- Full §8-step-5 E2E against PRODUCTION (Chrome + API + psql): mint
  rehearsal (dry-run/apply/sync/mass-change guard/rebuild), student flow
  (login normalization, account card, check-in + notice, quiz commit +
  reveal + live AI feedback, first_login_on), admin flow (chips, reveal/
  re-mint incl. old-code death, at-risk export, warm-up excluded both
  sides, dossier note→/me banner, all three redactions, preview-delete
  refusal, cascade delete), negative checks (signup 404, sections 401,
  ya/ps scope isolation, export_responses identity-free). DB left clean
  (2 preview accounts only); check_deident green.

## Residue cleanup

ALL DONE (completed 2026-07-27 with Peng's explicit authorization):
Vercel stale deployments (28 identity-era + legacy-project deployments
removed; only current prod remains), the three empty legacy Vercel projects
deleted by Peng (dso-576, quiz-project, dso576-apps), Vercel GITHUB_* env
vars (all environments), log drains verified absent, local scripts/out/
artifacts deleted, db-backup.yml deleted from the repo, all 20 db-backup
Actions artifacts (the old DB dumps) deleted, all 6 per-student/test
provisioning repos deleted (PS org keeps only 01-onboard-template +
example-assignment as potential week-1 seeds; YA org is empty), and the
dead GITHUB_PAT revoked by Peng at the source.

## Notes / accepted state

- `GITHUB_PAT` is revoked and removed from the env files; the only GitHub
  token the pipeline ever needs now is a short-lived `GITHUB_INVITE_TOKEN`
  for invite waves (local only, never in Vercel).
- `SESSION_SECRET` exists only in one Vercel environment (production);
  preview deploys would need it added if preview testing is wanted.
- Supabase free-tier platform backups can't be disabled by us; they age out
  in ~7 days (plan §2.8 accepts this; do not add PITR).
- `hw_weeks.clone_repo` is NULL everywhere — the per-week course repos
  don't exist yet; create them + fill the Homework tab before term.
- legacy_choice_explanations_snapshot + converter scripts remain pending
  the separate content cutover (unrelated to FERPA).

## Post-cutover amendments (Peng, 2026-07-27, same day)

1. **Landing rule**: `/` signed-out → `/setup` in week 1, `/hw` from week 2
   (`SETUP_LANDING_UNTIL_ISO` in `core/term.ts`), plus an admin override —
   `app_settings.landing_mode` ("auto"/"setup"/"hw"), toggled on the Overview
   tab. New migration `202615_app_settings.sql` (applied to live; 20 tables
   now). Recreates the old enrollment-phase landing without enrollment_open.
2. **Public onboarding**: /setup requires no sign-in anywhere (account step
   optional — "codes arrive by USC email before term"); the week-1 public
   repo clone command shows to everyone; new Pre-Course Survey stage
   (Brightspace: preferred name, background, project preferences, GitHub
   username); /hw signed-out points to /setup.
3. **Identifier visibility (supersedes plan §2.1 display rules)**: students
   see NEITHER their handle NOR their access code anywhere in the app — no
   /me reveal, no top-bar code menu, `/api/auth/my-code` route deleted,
   `getCodeById` removed. Handles are instructor-side only (admin console,
   never masked there — not projected; paper lookup table in class); the
   code's only display is the admin CodeCell masked Reveal. Lost code =
   USC email ("DSO-576 access code") or instructor re-mint. Residual: the
   student's own downloaded quiz .md embeds their handle (on-disk only).
4. **Sign-in card design**: the auth rewrite had left `.signin-lost*`
   classes unstyled (browser defaults — the "downgrade"); proper secondary
   tier restored in components.css; dead signup-era CSS removed.
5. **Calendar sync**: units/due dates updated from course_contents
   (Unit I +2 sessions; Vision due → Quiz 4; One-shot prompt due → Quiz 8;
   quiz dates unchanged); applied to live calendar_sessions (155 rows × 5
   sections).
