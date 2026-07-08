# 2026-07-07 — LLM evaluation robustness (failure detail, auto-retry, admin force re-eval)

Why: Peng won't hand-debug failed AI feedback. OpenRouter routes across
providers, so most failures are transient — the app should self-heal, keep a
bounded retry count, and give the instructor a one-click force re-grade.

## What changed

- **Failure detail** (`web/src/lib/quiz/attempt.ts`): a failed grade now
  writes `ai_evaluation = {error:true, message (provider error, ≤300 chars),
  at, attempts}` instead of a bare `{error:true}`. `attempts` is cumulative
  across retries (carried through the clear as `priorAttempts`). Old bare rows
  still read as failed (attempts unknown → counted as 1). The diagnostics are
  server-only: `buildReveal` (strip.ts) maps any error marker to
  `eval_status:"failed"` with a null body — strip tests assert
  message/at/attempts never appear in a reveal payload.
- **Auto-retry** (GET `/api/quiz/evaluation`): a failed eval with
  `attempts < 3` that is ≥20s old is re-kicked via `after()`, mirroring the
  still-pending self-heal. `retryFailedEvaluation` clears the marker with a
  guarded conditional UPDATE (`ai_evaluation->>error = 'true'`, `.select()` to
  detect the winner) so concurrent polls can't stampede. `eval_cache` still
  stores successes only (tested — failures never poison it).
- **Student "Try again"** (POST): unchanged UX; now carries the attempts
  count forward so the auto-retry cap stays honest.
- **Admin force re-eval**: new `POST /api/admin/quiz/evaluate`
  (requireAdmin first line; student's section scope-checked, NULL = shared)
  → `forceReevaluate`: deletes the `eval_cache` row for (question,
  answer_hash), clears the item's eval (even a successful one), re-grades
  synchronously. Dossier (`StudentDossier.tsx`) shows per-item eval state
  (failed/pending chips) + a "Re-evaluate" button with spinner/done/failed
  states that patches the card in place.
- **maxDuration 60** on `/api/quiz/commit`, `/api/quiz/evaluation`, and the
  new admin route — after()-run grades have a 30s upstream timeout; the
  platform default could kill them mid-flight.
- **Honest comment** in `llm.ts`: prompts are ~1.3k–4.7k tokens (not
  "~235"); the static system prompt is the provider-prefix-cacheable part.
  Injection defenses (sanitizeStudentAnswer, CLOSING_INSTRUCTION,
  containsRubricLeak) untouched.

## Tests

- `attempt.test.ts`: +9 (failure marker detail + trim, priorAttempts
  carry, success-caches/failure-never-caches, guarded clear + race-loss,
  retry policy: cap/min-age/legacy rows/no-stampede, forceReevaluate happy
  path incl. cache-row deletion + error paths).
- `strip.test.ts`: +2 (detailed failure marker → failed with no body;
  legacy bare marker).
- New `api/quiz/evaluation/route.test.ts` (auth-first, pending re-kick,
  failed → retryFailedEvaluation kick, done → no kick, POST carry).
- New `api/admin/quiz/evaluate/route.test.ts` (auth, scope, shared NULL
  section, happy path, failed re-run, 400/404 paths).

`npm test`: 57 files, 546 passed / 1 skipped. `npm run build` green.

## Docs

- `docs/DATA_MODEL.md`: ai_evaluation jsonb shapes; eval_cache = successes
  only + admin force re-eval deletes rows.
- `docs/ARCHITECTURE.md` §6: failure marker + full retry story.
- `docs/OPERATIONS.md` §7: the dossier Re-evaluate button.
