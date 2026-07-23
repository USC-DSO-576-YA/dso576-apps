# 2026-07-23 — Parts-model implementation: build, migrate, seed, ship

Companion to the design plan (`2026-07-23-quiz-parts-model-plan.md`, DESIGN
FINAL). This log records the implementation, executed the same day by a
phased multi-agent build with review gates.

## What shipped

The practice quiz moved from two flat question types (`mcq`/`short_answer`)
to the six-kind parts model (choice, multi_select, table, blanks, text,
code). Everything landed together: DB migration (applied), web app, offline
pipeline, authoring contract, converted content, docs.

### Phases (each checkpoint-committed)

1. **Design + 3-lens review + 3 verification passes** — `1f72c8b`.
2. **DB migration artifacts** (`202613_parts_model.sql` + schema.sql +
   DATA_MODEL) — `a2d5411`. Validated on a scratch Postgres 16 cluster:
   migrated legacy DB's `pg_dump --schema-only` is byte-identical to a
   fresh schema.sql load; check_rls green. (Renamed from the plan's
   `202607` — that number was taken.)
3. **Parts registry core lib** (`parts.ts`, `parts-server.ts`, guards,
   shared answered fixtures; new files only) — `13aad63`.
4. **Handoff contract** (`docs/QUIZ_BANK_SPEC.md` + `data/quiz.schema.json`,
   17 machine-verified worked examples from the real bank incl. R/S/T/U
   pacing shapes) — `9bd6deb`. **This is the file to point the
   content-generation agent at.**
5. **Offline pipeline** (seeder w/ 14 semantic checks + exact spec error
   strings, `grading.py` TS-mirror, one-off `convert_legacy_bank.py`,
   exports on auto_parts semantics, answered.py fixture mirror; 160
   pytest) — `d093c3c`. All 13 modules converted in place.
6. **Web switchover** (lib/routes/UI/history in one green unit;
   questionTypes.ts deleted; part components in
   `components/shared/quiz-parts/` so me/admin reuse them under the layer
   rules; 825 vitest + build + tsc) — `a936d26`.
7. **QA slice** (29 real-bank questions, every part kind ≥2×) — `97544ef`.
8. **Docs alignment** (OVERVIEW/ARCHITECTURE/EXTENDING/OPERATIONS §16/
   READMEs/ANALYTICS/CLAUDE.md invariant) — `12d018e`.

### Integration (this log's commit)

- Migration **applied to the live dev DB** (2 test students, no real data —
  confirmed with Peng). Snapshot table captured 128 legacy
  choice-explanation rows; folded into converted files via the fill rule
  (`44f9c3b`). RLS check green.
- Seeded all 13 modules: **1581 questions** (1552 converted legacy under
  synthetic routes MCQ/R1/R2 + 29 QA-slice under real routes).
- Deployed to production (https://dso576.vercel.app) via Vercel CLI
  (preview URL is SSO-walled; Peng approved direct prod promote — nothing
  live).

### Production verification (API-level, full loop)

Throwaway QA student (`QA Parts Tester`, off-roster, pinned to quiz-01;
minted access code — note `resolveStudentByCode` UPPERCASES codes, so codes
must be stored uppercase):

- Attempt: 151-item pool, required 10, routes A/B/C/F/MCQ/R1/R2, all six
  part kinds present.
- **Strip boundary**: pre-commit payload contains no answer_key /
  model_answer / rubric / correct / accept / explanations (string-scan).
- **Auto grading**: table part committed with one planted wrong cell →
  per-cell marks exactly right, expected values + explanation revealed
  only post-commit, `auto_parts_correct 0/1`, no AI call (auto-only).
- **Hybrid/AI path**: text part committed → `is_correct: null`,
  `eval_status pending → done`, feedback correctly grounded in the hidden
  rubric (it called out the answer's mismatch with the rubric's ask).

### Production verification (visual, live Chrome — Linux)

The Linux extension's injection fault was cleared by enabling additional
extension site-access settings (restart/toggle alone did not fix it). Full
visual pass then ran on production with two throwaway QA students (second
one drew the QA slice as homework via temporarily repointed quiz-01 draws;
both students deleted and draws re-seeded to canonical afterwards).
Verified rendering + interaction end-to-end, per kind:

- **choice** — radio rows (whole-row click), autosave, commit confirm,
  reveal with ✗ on the wrong pick + per-option explanations, ✓ on correct.
- **blanks** — ordered-output line blanks AND inline template blanks
  (`answer` = __ · type __); reveal shows per-blank ✓ inline.
- **table** — cell-input grid; all-✓ and one-✗ reveals (student answer
  struck, expected shown); per-cell marks from stored part_correct.
- **table + pool** (matching) — per-cell selects with "— pick —",
  keyboard-selectable; reveal shows per-cell ✓ + derived "Unused: 6, 18".
- **multi_select** — checkboxes with "Choose exactly 2." hint; reveal
  marks "— your pick" with per-option explanations.
- **text/code** — model answer + AI-feedback reveal verified (input mode
  is the pre-existing textarea/CodeAnswer components).
- **Flow** — soft-complete gate live-counts empty cells ("7 cells still
  empty — they grade incorrect", inline + inside the commit confirm);
  commit confirm with "Don't ask again this quiz"; route section headers
  ("A · Expression reduction…"); progress meter; review page with
  Save-to-Markdown; sign-in/out; 8-char access-code field.

Two follow-ups noted (neither blocking):
1. **multi_select rows only toggle on the checkbox itself** — choice rows
   toggle anywhere on the row. Wrap the row in a label for parity.
2. "Next →" is disabled until the current item commits
   (QuizRunner.tsx:147) — intended commit-to-advance design; noting that
   the disabled state is visually subtle.

## Follow-ups

- **Cutover** (when the real bank replaces samples): purge synthetic
  routes (`route in ('MCQ','R1','R2')`) per module before the first real
  seed, then delete parsers.py, enrich_mcq_explanations.py, data/banks/,
  data/mcqs-*.json, convert_legacy_bank.py, the snapshot table, and
  data/_module-template.json (docs/OPERATIONS.md §16 has the checklist).
- Delete the QA Parts Tester student after visual QA.
- Content agent handoff: point it at `docs/QUIZ_BANK_SPEC.md` +
  `data/quiz.schema.json`; its per-module files land in `data/` and seed
  via `uv run seed_questions.py --dry-run` then `--all`.

Test state at ship: web 825 passed + build green; scripts 160 passed;
RLS green; prod responding 200 and full quiz loop verified via API.
