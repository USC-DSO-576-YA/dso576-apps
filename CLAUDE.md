# DSO-576 — agent contract

ONE app now (the 2026-07 consolidation). The three old apps are deleted; their
code exists only in git history. Do not resurrect old paths, envs, or SSO.

## Repo map

- `web/` — THE app (Next.js 15.5.x, Vercel project `dso576` — no hyphen,
  https://dso576.vercel.app). Tests: `cd web && npm test`.
- `db/` — canonical `schema.sql` (reflects the live 20-table state) +
  `migrations/` (`202610_consolidation.sql` = 4 new tables + icw rebuild +
  preview piece, **applied to live in full, 2026-07-06/07** — see its
  per-piece applied markers).
- `data/` — quiz content + core config (instructors/sections/schedule/
  calendar). Source of truth; synced by scripts.
- `scripts/` — offline Python pipeline (`cd scripts && uv run <script> --help`).
- `docs/` — the reference docs. **`docs/OVERVIEW.md` is the routing table**:
  "changing X? → edit code at Y, tests at Z, doc W". Start there.
- `development/` — plans + dated logs (`development/log/YYYY-MM-DD-<topic>.md`).
  History, not reference.

## Definition of done — every change, no exceptions

1. **Read the relevant doc before editing an area** (find it via
   `docs/OVERVIEW.md`'s routing table).
2. **Behavior change ⇒ tests in the same change** (colocated `*.test.ts`;
   route tests for auth/scope/strip behavior).
3. **Schema change ⇒ migration + `docs/DATA_MODEL.md` + run
   `scripts/check_rls.py`** (new tables enable RLS in the same transaction).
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
- Quiz questions are revised under the **same `source` id**; never prune
  `questions` (cascade kills student history).
- Dead env vars stay dead: `INTERNAL_API_SECRET`, `QUIZ_APP_URL`,
  `GITHUB_REPO_PREFIX`, `GITHUB_PAT`.

Secrets live in gitignored `.env` (repo root) + `web/.env.local` — never
commit them; templates are `.env.example` / `web/.env.example`.
