# Sample quizzes — design plan v2 (2026-07-29, post 3-lens review)

Practice quizzes become a ladder of **"Sample quizzes"** — small, real-quiz-shaped
chunks — instead of one flat required set + an undifferentiated extras list.
Per-quiz sizing is adjustable at runtime from /admin, without re-seeding.
v2 folds in the 3-lens review (correctness / student-UX / operations).

## Decisions (settled with Peng, 2026-07-29)

1. **Model: samples over ONE pool.** Keep one-frozen-attempt-per-(account,
   module); the full pool is persisted once, in order. Samples are a
   *presentation-layer chunking*: sample k = `order_index` in `[k·S, (k+1)·S)`.
   No change to `attempts`/`attempt_items`. (Rejected: true separate attempts —
   migration-heavy; independent draws repeat questions.)
2. **Name:** "Sample quiz" (student-facing), swept across ALL quiz copy.
3. **Tiers: exactly two.** Required homework IS the first `expected_samples`
   samples (default 6). After that: extra practice. NO smaller graded subset;
   no "required/homework" wording on /quiz. Participation credit = completing
   all expected samples.
4. **Beyond the expected samples, sampling visibly continues** — same format,
   numbering keeps going, "+n extra done" chip; single celebration at the E
   boundary; honest endgame at bank exhaustion; partial final sample shown
   honestly; no recycling.
5. **Admin:** per-quiz runtime settings (questions per sample, expected
   samples) in app-owned `modules` columns that re-seeding never clobbers.
6. **Semantic shift owned explicitly:** `draws` now size one sample (S = Σ
   counts) and feed seeder satisfiability checks; the per-route counts no
   longer shape runtime composition, and the "count 0 = practice-only route"
   concept is RETIRED — the rotation dealer makes every labeled route
   homework-eligible. Docs updated accordingly (see Docs).

Target (Module 1): 6 samples × 2 questions = 12 required ≈ 90 min.

## Data model

`modules.required_count` (seeder-owned, = Σ draws) reinterpreted as the
**per-sample size**. New app-owned columns (NOT in the seeder upsert list at
`scripts/seed_questions.py:549-560` → verified preserved across re-seeds;
nothing else rewrites modules):

- `expected_samples int not null` — added with **default 1** (grandfathers all
  13 existing rows: R = required_count × 1 = today's targets), then default
  flipped to 6 for future rows. `check (expected_samples > 0)`.
- `sample_size_override int check (sample_size_override > 0)` — null = use
  seed's `required_count`.

**Migration `202616_sample_settings.sql`** (+ `_down`), pure DDL, idempotent,
one transaction, `applied:` header per 202615 precedent:

```sql
alter table modules add column if not exists expected_samples int not null default 1
  check (expected_samples > 0);
alter table modules alter column expected_samples set default 6;
alter table modules add column if not exists sample_size_override int
  check (sample_size_override > 0);
-- recreate export_responses: SAME column list & order, WITH (security_invoker = on),
-- only the is_homework expression changes:
--   (ai.order_index < coalesce(m.sample_size_override, m.required_count) * m.expected_samples)
```

NO data-ops in the migration (no quiz-1 UPDATE — that happens post-deploy via
the admin card; a fresh dev DB migrates identically). `_down`: drop view →
drop the two columns → recreate the 202615-era view VERBATIM (exact ordered
column list — `check_deident.py` asserts it — and `security_invoker = on`).
After apply: `check_rls.py` + `check_deident.py` (new int columns hit no
identity/time patterns; modules outside the enforced closure), update
`db/schema.sql` (incl. its `required_count` comment at :91 and the
attempt_items "first required_count rows" comment at :238) + `docs/DATA_MODEL.md`.

## The samples helper (single source of truth)

`web/src/lib/quiz/samples.ts`, pure + unit-tested; EVERY consumer goes
through it. Given `(required_count, sample_size_override, expected_samples,
pool_size)`:

- `S = sample_size_override ?? required_count` (≥ 1)
- `samplesSupported = ceil(pool_size / S)` (valid because the dealer makes
  every pool question homework-eligible — see dealer)
- `E_eff = min(expected_samples, samplesSupported)` — the DISPLAYED and
  TARGETED expected count; a pool too small to fill E samples caps the ladder
  honestly instead of promising an unreachable "of 6"
- `R = min(S × expected_samples, pool_size)` — the homework/participation
  target; done-state, nudge, meters, roster denominators all use R (fixes the
  "naturally capped" spec bug: completion stays reachable)
- `sampleSizeAt(k) = min(S, pool_size − k·S)` — partial final sample is
  labeled with its real size; a partial sample is complete when all its
  existing questions are committed
- `samplesCompleted(committedFlagsInOrder)` = fully-committed chunks; UI meter
  shows `min(samplesCompleted, E_eff)` of `E_eff`, extras chip
  `max(0, samplesCompleted − E_eff)`

## Pool ordering: the route-rotation dealer

`buildPoolOrder` (selection.ts) becomes a supply-aware route-rotation dealer:
per student, shuffle each route's questions (Math.random, frozen by
persistence as today); deal one question per route per pass, routes sorted
ascending by route id, skipping exhausted routes, until the pool is empty.
That is the persisted `order_index`; `is_homework = order_index < R`.

Properties: chunks mix routes; consecutive samples rotate through route
families (6 routes at S=2 → all families in 3 samples); ALL students share
the same route sequence (equivalent-per-student), per-student choice within
routes. Position-based `is_homework` is sound because the dealer fills every
position from the homework-eligible (= entire) pool.

Consequences, accepted + documented: legacy modules 2–13 homework composition
changes from draw proportions to rotation for NEW attempts (pre-term,
equivalence preserved, banks being rebuilt; the deployed quiz-01 A/B/C/F
pilots surfacing early is desirable). Zero-count routes in legacy quizzes 2–8
(previously practice-only) rotate into homework — the retired concept, called
out in the docs sweep. Stale comments in `types.ts:64,124` and
`selection.ts:73-74` updated.

## Compatibility

Persisted pools are never reordered. Pre-change attempts re-chunk their old
order (homework-first, route-grouped) — works; early samples may be
same-route pairs; accepted pre-term. Admin S/E changes re-chunk live attempts
at next load; connected clients recompute from stale per-item flags until
reload (accepted, one-line note). `homework_committed` recomputes against new
R automatically (derived at read time).

## Client contract

`ClientModule` gains `sample_size` (S), `expected_samples_effective` (E_eff),
`required_total` (R) — replacing ALL client uses of `required_count`.
`homework_committed` keeps name/meaning (committed among first R).

Complete `required_count` consumer sweep (all through the helper):
- `attempt.ts` — `MODULE_COLUMNS` gains the two columns; `toClientItem`,
  `getAttemptState`, `listPastAttempts` use R
- `participation.ts:27,41` (`currentModuleBySection` selects new columns,
  returns R) → `assemble.ts:97` roster "committed vs required" denominator
- `api/admin/account/[id]/route.ts:92,110` (dossier)
- `lib/me/nudge.ts` (`homeworkJustCompleted` crosses at R)
- `MePage.tsx`, `AccountDossier.tsx` display
- offline: `pull_responses.py:85` (shared `iter_student_grading` computes
  effective R → fixes `export_grades.py` too; update both scripts' test
  fixtures; note: re-pulls recompute `is_homework` under new semantics)

## Student UI (folds in the UX lens)

- **Header owns the position above the card:** "Sample quiz k of E_eff ·
  Question j of sampleSizeAt(k)" — a real heading element. Extras: "Sample
  quiz 7 (extra) · Question 1 of 2". (Folding E into the header also
  disambiguates "Quiz 3" vs "Sample quiz 2".)
- **Route header demoted:** the per-question route line
  (`QuizRunner.tsx:124-127`) is removed as a standalone header (rotation makes
  it per-question noise) and folded into the QuestionCard pill row ("A ·
  Expression reduction…").
- **Meter with in-progress sub-state** (never looks stuck): "Sample quizzes:
  2 of 6 · sample 3 in progress (question 1 of 2)"; past E_eff: "6 of 6 ✓ ·
  +2 extra done". `aria-valuetext` mirrors the full sentence; chip/✓ are real
  text.
- **Sample boundary = re-labeled Next button, zero extra clicks, never a
  separate screen:** after committing a sample's last question the reveal (and
  arriving AI feedback) stays fully visible; the existing Next-button card
  shows "Sample quiz k complete ✓" with the primary button reading "Start
  sample quiz k+1 →". Transient: derived from a commit THIS visit, not from
  position — a returning student lands directly on the next question.
- **E boundary = the single celebration.** One card: "All 6 sample quizzes
  done — recorded for participation ✓. Everything past this point is optional
  extra practice." It absorbs the check-in ask (link inline) and suppresses
  CheckinNudge for that visit; `PRACTICE_DONE_MESSAGE` becomes the quiet
  steady-state one-liner on later visits (no quadruple celebration).
- **Title card signposts stakes once, gently:** "6 sample quizzes each week —
  completing all 6 counts for participation. More are available after."
- **Endgame precedence:** boundary/E cards render below the just-committed
  reveal; GenerateMore replaces the runner only on navigation after FULL pool
  exhaustion; if the E boundary coincides with exhaustion, the celebration
  line renders inside the GenerateMore card.
- **Terminology sweep** (bare "quiz" no longer collides with the real weekly
  quiz): sign-in header, `no_active_quiz` message ("Your section's sample
  quizzes for the week open at class time"), the no-quiz card, GenerateMore
  copy, download filename, CheckinNudge/WeekLine copy, /me empty state.
- **Review + Markdown download group by sample:** "## Sample quiz k" headers
  in ReviewSummary and the download; numbering within sample ("Sample 3 ·
  Q2"). Per-item mdCache survives; only render-time assembly changes.
- **/me history, one unit system:** "2 of 6 sample quizzes (+1 extra) · last
  on Jul 27"; raw question counts stay admin-side.

## Admin control

Quizzes tab, new card "Sample quiz settings (per quiz)": per module — quiz
number, label, seed sample size, override input, expected-samples input, pool
size, "supports K samples" with a visible warning when K < E (settings are
accepted but E_eff caps the ladder; POST rejects only nonsense: E outside
1..50, override outside 1..200). Global module-keyed knob → `requireAdmin`
first line, no `canActOnSection` (landing_mode precedent at
`api/admin/settings/landing/route.ts:20-36`) — explicit decision: any admin
scope may adjust it (flagged to Peng). GET/POST
`/api/admin/quiz/sample-settings`; route tests for auth + validation.

## Seeder + seed change

- `seed_questions.py` gains `--data-dir` (default `data/`) + colocated test —
  the sanctioned way to validate a course-contents bank in place (CLI today
  hard-codes `DATA_DIR/<slug>.json`; DB-backed check 13 still runs only at
  real seed time). Do NOT copy the file into `dso576-apps/data/` (deferred
  sync, known id collisions; `dso576-apps/data/quiz-01.json` untouched).
- New seeder WARNING: on upsert, if the module's existing `expected_samples`
  is 1 and the incoming Σ draws is smaller than the DB `required_count`, warn
  that R will collapse unless `expected_samples` is raised — the bank-cutover
  time bomb, also welded into the OPERATIONS runbook.
- `dso576-course-contents/modules/01-onboard/quiz-01.json`: draws →
  `A:1, B:1, C:0, D:0, E:0, F:0` (Σ = 2 = S; schema-legal, satisfiable
  against A:5/B:3). Rotation covers C–F in samples 2–3. Validate via
  `--data-dir` + JSON-schema check.

## Docs

`DATA_MODEL.md` (columns, view, semantics shift), `OPERATIONS.md` (professor
runbook: the R formula and where each factor lives; quiz-1 override is a
legacy-bank shim — CLEAR it at the module's bank cutover; per-module cutover =
seed new bank + set expected_samples=6 + clear override in ONE step; re-pulls
recompute is_homework; how to read "supports K samples"), `ANALYTICS.md`
(participation against R), `EXTENDING.md` (draws = one sample), plus:
`QUIZ_BANK_SPEC.md` + `QUIZ_BANK_GENERATION.md` (draws semantics, practice-
only routes retired), `data/quiz.schema.json` draws description, `db/README.md`,
`db/schema.sql` comments. Dated `development/log` entry.

## Tests (CLAUDE.md DoD)

- `samples.ts`: S/E_eff/R math, pool caps, `sampleSizeAt`, partial-sample
  completion, samplesCompleted counting.
- selection dealer: rotation order, exhaustion skip, same-route-sequence
  equivalence, determinism under seeded rand, partial final chunk.
- attempt state with overrides (S/E changed after persistence → re-chunk).
- sample-settings route: requireAdmin-first, validation bounds.
- participation/assemble with E > 1; nudge at R.
- pull_responses/export_grades fixtures updated.
- Existing suites green; `npm test` + `npm run build` + lint.

## Rollout (exact order; checkpoint commits bracket each step)

1. Implement + tests green + build green; commit/push dso576-apps.
2. `psql "$DATABASE_URL" -f db/migrations/202616_sample_settings.sql` — the
   deploy window is behavior-identical (view reduces to required_count × 1;
   old code ignores new columns; no data-ops).
3. `uv run check_rls.py && uv run check_deident.py`; stamp `applied:` marker;
   update schema.sql + DATA_MODEL; commit/push.
4. `cd web && vercel` (preview) → click through → `vercel --prod`.
5. Verify end-to-end on prod with a test account (ladder, boundary, extras).
6. NOW set quiz 1 → sample_size_override=2, expected_samples=6 via the admin
   card; verify a fresh attempt shows "of 6" with 2-question samples (R=12).
7. course-contents draws edit + validation; commit/push course_contents.
8. Dated log entry; final commit/push both repos.
