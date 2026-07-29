# Sample quizzes — design plan (2026-07-29)

Practice quizzes become a ladder of **"Sample quizzes"** — small, real-quiz-shaped
chunks — instead of one flat required set + an undifferentiated extras list.
Per-quiz sizing is adjustable at runtime from /admin, without re-seeding.

## Decisions (settled with Peng, 2026-07-29)

1. **Model: samples over ONE pool.** Keep the existing one-frozen-attempt-per-
   (account, module) design — the full pool is persisted once, in order. Samples
   are a *presentation-layer chunking* of that order: sample k = the questions
   with `order_index` in `[k·S, (k+1)·S)`. No change to `attempts` /
   `attempt_items`. (Rejected: true separate attempts — migration-heavy, and
   independent random draws would repeat questions across samples; the frozen
   pool never repeats until exhausted.)
2. **Name:** "Sample quiz" (student-facing). Signals "formatted like the real
   thing" without colliding with the graded weekly quiz.
3. **Tiers: exactly two.** The required homework IS the first
   `expected_samples` samples (default 6). After that: extra practice. There is
   NO smaller graded subset inside the ladder, and no visible required/homework
   split on /quiz — the sample meter is the whole story. Homework credit
   (participation) = completing all `expected_samples` samples.
4. **Beyond the expected samples, sampling visibly continues.** Numbering keeps
   going ("Sample quiz 7 …"), identical format; the meter stays "6 of 6 ✓" and
   an "+n extra" chip accumulates. A congratulation card marks the boundary
   ("all 6 expected sample quizzes done — the bank has more"). When the bank is
   exhausted: honest endgame ("you've worked through every question in this
   module's bank"; the existing GenerateMore card). If the pool doesn't divide
   evenly, the final sample is shorter and labeled honestly — never hide
   questions. No recycling/repeats (would need schema changes; a cleared bank
   is done).
5. **Admin:** per-quiz runtime settings on /admin (Quizzes tab): *questions per
   sample* and *expected samples*. They live in app-owned columns so
   **re-seeding never clobbers them**.

Target model (Module 1): 6 samples × 2 questions = 12 required questions
≈ 90 minutes — matches the course practice model.

## Semantics shift: what `required_count` means now

`modules.required_count` (seeder-owned, = Σ draws) is **reinterpreted as the
per-sample size**. The homework target is now derived. Seeder unchanged.

New app-owned columns on `modules` (NOT in the seeder's upsert column list at
`scripts/seed_questions.py:550` → preserved across re-seeds):

- `expected_samples int not null default 6` — **backfilled to 1 for all
  existing rows** (grandfather clause: R = required_count × 1 = today's exact
  homework target for modules 2–13, so nothing changes for them until Peng
  adjusts). New module rows seeded in the future get the default 6.
- `sample_size_override int null` — runtime override of the per-sample size
  (null = use the seed's `required_count`).

Effective values, computed in ONE place (`web/src/lib/quiz/samples.ts`, pure +
unit-tested; every consumer goes through it):

- `S = sample_size_override ?? required_count` (sample size)
- `R = S × expected_samples` (homework/participation target; naturally capped
  by the pool since `order_index < pool_size` — no explicit cap needed for
  `is_homework`)
- `samples_supported = ceil(pool_size / S)`; last sample may be partial.

**Migration `202616_sample_settings.sql`** (+ `_down`): add the two columns;
backfill `expected_samples = 1`; set quiz 1 to `sample_size_override = 2,
expected_samples = 6` (R = 12, effective immediately on the deployed legacy
bank — no waiting for the deferred bank sync); recreate `export_responses`
with `is_homework = ai.order_index < coalesce(m.sample_size_override,
m.required_count) * m.expected_samples`. Apply via
`psql "$DATABASE_URL" -f …`, stamp `applied:`, update `db/schema.sql`, run
`scripts/check_rls.py` + `scripts/check_deident.py` (columns are content
config — no identity, no time-of-day). Update `docs/DATA_MODEL.md`.

## Pool ordering: the route-rotation dealer (the mapping rule)

`buildPoolOrder` (web/src/lib/quiz/selection.ts) becomes a **supply-aware
route-rotation dealer**:

- Per student: shuffle each route's questions (plain `Math.random`, frozen by
  persistence exactly as today).
- Deal one question per route per pass, routes sorted ascending by route id,
  skipping exhausted routes, until the pool is empty. That IS the persisted
  `order_index`.
- Sample chunking is derived at read time from `order_index` and S — so an
  admin changing S later just re-chunks the same frozen order (works, degrades
  gracefully; see Compatibility).

Properties: every consecutive chunk mixes routes (variety within a sample);
consecutive samples rotate onward through the routes (topic coverage across
samples — with 6 routes at S=2, three samples cover all six families); ALL
students get the SAME route sequence (equivalent-per-student preserved), with
per-student question choice inside each route.

`draws`' runtime role shrinks to defining the default S (Σ draws) plus the
seeder's satisfiability/stale-route checks. The per-route draw counts no
longer shape runtime composition — the rotation does. Documented consequence:
**legacy modules 2–13** (old seeds, draws MCQ:5/R1:3/R2:2) get homework
composition by rotation rather than by draw proportion for NEW attempts.
Accepted: pre-term, equivalence preserved, banks being rebuilt under
QUIZ_BANK_SPEC anyway, and the legacy quiz-01 bank's tiny A/B/C/F routes are
the new parts-model pilot questions — surfacing them early is desirable.

## Compatibility with existing persisted attempts

Persisted pools are NEVER reordered (frozen by design). A pre-change attempt
re-chunks its old order (homework-first, then route-grouped) into samples —
functional, but early samples may be same-route pairs. Accepted: pre-term,
few/no real attempts. Changing S or E mid-term re-chunks live attempts the
same way; `homework_committed` recomputes against the new R automatically
(it's derived at read time, nothing stored).

## Client contract + UI

`ClientModule` gains `sample_size` (S), `expected_samples` (E), and
`required_total` (R) — replacing client uses of `required_count`. Server-side
`toClientItem`/`getAttemptState`/`listPastAttempts` compute against R via the
samples helper. `homework_committed` keeps its name/meaning (committed among
the first R).

- **QuizRunner:** header "Sample quiz k · Question j of S" (route section
  header line stays). Meter: "Sample quizzes: X of E" where X = fully
  committed samples among the first E; past E it renders "E of E ✓ · +n
  extra". Sample-boundary interstitial after committing a sample's last
  question ("Sample quiz k complete ✓ → Start sample quiz k+1"); a stronger
  congratulation at the E-boundary ("recorded for participation"). Title card
  signposts up front: "E sample quizzes expected · more available after".
  `PRACTICE_DONE_MESSAGE` copy reworded to samples; fires at R (unchanged
  mechanism — the CheckinNudge trigger `homework_committed` crossing R now
  crosses at sample E completion automatically).
- **/me + admin dossier:** "X of E sample quizzes (+n extra)" phrasing;
  underlying counts unchanged.
- **No homework/required wording on /quiz.** Participation still keys off R.

## Admin control

Quizzes tab, new card **"Sample quiz settings (per quiz)"**: one row per
seeded module — quiz number, label, seed sample size (`required_count`),
override input, expected-samples input, pool size, "supports K samples" (warn
when K < E). Global knob (not section-keyed) → `requireAdmin` only, the
`landing_mode` pattern (`api/admin/settings/landing/route.ts`).

- `GET /api/admin/quiz/sample-settings` — modules + per-module question count.
- `POST /api/admin/quiz/sample-settings` — `{module_id, sample_size_override:
  int|null, expected_samples: int}`; validate 1 ≤ E ≤ 50, override null or
  1 ≤ S ≤ 200; route tests for auth + validation.

## Seed change (course-contents ONLY — deferred-sync rules respected)

`dso576-course-contents/modules/01-onboard/quiz-01.json`: draws →
`A:1, B:1, C:0, D:0, E:0, F:0` (Σ = 2 = S). Rotation covers C–F in samples
2–3, so variety across samples comes from the dealer, not the draw mix.
Validate against `data/quiz.schema.json` + run the seeder's semantic checks
against the file (checks are callable on a loaded doc; do NOT copy the file
into `dso576-apps/data/` — the sync has known id collisions and stays
deferred; `dso576-apps/data/quiz-01.json` untouched).

## Offline pipeline + docs

- `export_responses` view: `is_homework` uses S×E (in the migration).
- `scripts/pull_responses.py`: select the new columns, compute effective R for
  its "required" figure.
- Docs: `DATA_MODEL.md` (columns + view + semantics shift), `OPERATIONS.md`
  (professor: how/when to adjust sample settings), `ANALYTICS.md`
  (participation now against R = S×E), `EXTENDING.md` (draws = one sample's
  size), dated log entry.

## Tests

- `samples.ts`: effective S/E/R, chunk math, samples_supported, partial last
  sample, X-completed-samples counting.
- `selection.ts` dealer: rotation order, exhaustion skip, same-route-sequence
  equivalence across students, determinism under a seeded `rand`, partial
  final chunk.
- `attempt` state with overrides (S/E changed after persistence → re-chunking).
- Admin route: auth, scope, validation.
- Participation with E > 1. Existing suites stay green; `npm test`,
  `npm run build`, lint.

## Rollout order

1. Migration on prod DB → stamp marker → update schema.sql.
2. Deploy app (quiz 1 already S=2/E=6 via the migration).
3. Verify end-to-end: /admin settings card; student flow (sample header,
   boundary card, extras chip) on the deployed app.
