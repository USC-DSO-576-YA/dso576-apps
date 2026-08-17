# DSO-576 — agent contract

ONE app now (the 2026-07 consolidation). The three old apps are deleted; their
code exists only in git history. Do not resurrect old paths, envs, or SSO.
The app is **fully pseudonymous** (the 2026-07 FERPA de-identification cutover,
completed 2026-08-17): an account is a public **handle** (`S-` + 6) + a secret
**access code**, provisioned offline as ANONYMOUS handle+code pairs, N per
section. **No identity anywhere in this repo** — no roster, no name↔handle
mapping, no emails, no GitHub usernames; who holds which code is decided outside
the repo, on USC systems. The student SEES their handle (top-bar menu, /me,
setup) — it is their name in this app; the code is never rendered. There is no
self-signup. Decision record: `development/shared/FERPA_DEIDENT_PLAN.md`.

## Repo map

- `web/` — THE app (Next.js 15.5.x, Vercel project `dso576` — no hyphen,
  https://dso576.vercel.app). Tests: `cd web && npm test`.
- `db/` — canonical `schema.sql` (post-`202614_deidentify.sql` +
  `202615_app_settings.sql` end-state: **20 tables + 1 view**, pseudonymous) +
  `migrations/`. `202614_deidentify.sql`
  is the FERPA cutover (`students`→`accounts`, identity columns dropped, handle
  added, date-only timestamps, `student_profiles`/`cw_repos` dropped) — treat
  schema.sql as live truth only once its `applied:` marker is stamped.
- `data/` — quiz content + core config (instructors/sections/schedule/
  calendar). Source of truth; synced by scripts. Banks are `ps-quiz-NN.json`
  — ALWAYS owner-prefixed (202620); these are the COURSE DEFAULT tier every
  section falls back to. A co-instructor's variants (`ya-quiz-NN`) live in
  THEIR own repo and are pushed with a scoped DB role, never through this
  repo — see `docs/AUTHORING_HANDOFF.md`.
- `scripts/` — offline Python pipeline (`cd scripts && uv run <script> --help`).
  Account desk + de-identification: `provision_codes.py` (THE minter — N
  anonymous handle+code pairs per section), `export_accounts.py` (weekly
  glean/at-risk), `purge_term.py` (end-of-term wipe), `check_deident.py` (the
  guard), `identifiers.py` (the shared handle/code spec). **Never add a script
  that reads names, emails or GitHub usernames** — that is why the roster desk
  (`mint_accounts.py`) and `github_invites.py` were deleted on 2026-08-17.
- `docs/` — the reference docs. **`docs/OVERVIEW.md` is the routing table**:
  "changing X? → edit code at Y, tests at Z, doc W". Start there.
- `development/` — plans + dated logs (`development/log/YYYY-MM-DD-<topic>.md`).
  History, not reference. EXCEPT `development/memory/` — durable agent memory
  (cutover procedures, working conventions); READ ITS README before major work.

## Definition of done — every change, no exceptions

1. **Read the relevant doc before editing an area** (find it via
   `docs/OVERVIEW.md`'s routing table).
2. **Behavior change ⇒ tests in the same change** (colocated `*.test.ts`;
   route tests for auth/scope/strip behavior).
3. **Schema change ⇒ migration + `docs/DATA_MODEL.md` + run
   `scripts/check_rls.py` AND `scripts/check_deident.py`** (plus
   `scripts/check_authoring_role.py` when policies or roles changed) (new tables enable
   RLS in the same transaction; a table reaching `accounts` must carry no
   identity/time-of-day columns).
4. **Professor-facing change ⇒ update `docs/OPERATIONS.md`.**
5. **`npm test` + `npm run build` green** (in `web/`) before calling it done.
6. **Dated log**: append `development/log/YYYY-MM-DD-<topic>.md` describing
   what changed and why.
7. **Runtime change ⇒ verify end-to-end** (run it and watch it work — dev
   server or preview deploy, not just tests).

## Hard invariants (docs/ARCHITECTURE.md §4 has the full list)

- lib layers: feature areas (`quiz/class/setup/hw/me`) import only `core/` +
  foundations, never each other — cross-area composition happens in routes.
  Enforced by `web/src/lib/layers.test.ts`.
- The quiz `rubric` NEVER reaches a student client; the `answer_key` is
  reveal-only — returned solely inside a committed item's reveal
  (`strip.ts` + `parts.ts` guards: `assertStudentSafeParts`,
  `assertNoPreCommitLeaks`, `assertNoNeverClient`). Raw access codes never
  appear in list payloads.
- Admin routes: `requireAdmin` first line, `canActOnSection` before any
  section-keyed read/write.
- Quiz questions are revised under the **same `source` id** (the normal edit
  path); never DELETE `questions` rows (cascade kills student history) —
  wholesale bank replacement retires instead, via
  `seed_questions.py --replace-bank` (202617: `retired_on` stamped, `source`
  archived) so attempt history survives.
- **Pseudonymity (FERPA plan §7 — enforced by `check_deident.py` + the web
  identity-sweep test)**: no identity columns (`name%`/`email%`/`github%`/
  `usc%`) and no time-of-day columns on the enforced set (inbound-FK closure of
  `accounts` ∪ `{eval_cache}`; content/system parents like `icw_sessions`/
  `cron_health` keep clock time). The handle/code spec has ONE source of truth,
  the shared fixture `web/src/lib/core/fixtures/identifier-fixtures.json`
  (TS `identity.ts` ⇄ Python `identifiers.py`). Codes never appear in list
  payloads and are never displayed on the student surface (admin CodeCell
  reveal only). The HANDLE, by contrast, IS shown to the student (2026-08-17):
  top-bar menu, /me account card, setup signed-in indicator — it is their name
  in this app, and they were emailed it with their code. There is
  no signup surface (login is the only unauthenticated
  write); redaction is content-clear, never row-delete (participation credit
  survives); warm-up sessions (`icw_sessions.is_warmup`) are excluded from BOTH
  sides of participation.
- **Module ownership** (202618/202620): every `modules` row has a NOT NULL
  `instructor_id` and an owner-prefixed slug; `quiz_number` is unique PER
  OWNER. A section prefers its own instructor's variant and falls back to
  `DEFAULT_CONTENT_OWNER` ('ps'). That rule has ONE home,
  `web/src/lib/quiz/ownership.ts` — never re-derive it with a bare
  `.eq("quiz_number", n)`, which can now match two rows.
- **RLS stays deny-all except `TO authors`** (202619): the co-instructor
  authoring role is the only policy set in `public`, and every policy targets
  the `authors` group. `scripts/check_authoring_role.py` fails if any policy
  targets anything wider — that guard is what keeps the anon surface closed.
- Dead env vars stay dead: `INTERNAL_API_SECRET`, `QUIZ_APP_URL`,
  `GITHUB_REPO_PREFIX`, `GITHUB_PAT`, `GITHUB_PROVISION_TOKEN`,
  `GITHUB_TEMPLATE_REPO`, `GITHUB_REPO_OWNER` (per-student provisioning is
  gone; `GITHUB_INVITE_TOKEN` joined them on 2026-08-17 when
  `github_invites.py` was deleted — org invites are now a `gh` CLI copy/paste
  block on the USC laptop, docs/OPERATIONS.md §9, never a repo script).

Secrets live in gitignored `.env` (repo root) + `web/.env.local` — never
commit them; templates are `.env.example` / `web/.env.example`.
