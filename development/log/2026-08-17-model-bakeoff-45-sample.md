# 2026-08-17 — AI-feedback chain re-picked and confirmed at 45 samples

**What.** Re-ran the OpenRouter bake-off for the practice-quiz open-part
feedback. The deployed chain does not change. Two candidates that looked good in
the wide pass are now explicitly ruled out, and the harness gained the machinery
that caught them.

**Final numbers** (5 finalists x 45 samples = 3 passes over 5 hard cases x 3
answer qualities, judge `anthropic/claude-sonnet-5`, abandon over a 1200ms
running median). Full run in `/tmp/bo-final.json` — copy it somewhere durable if
you want to diff the next re-pick against it.

| | quality | false | median | p80 | max | $/call | |
|---|---|---|---|---|---|---|---|
| `openai/gpt-5.6-luna` | 5.00 | 0 | 385ms | 462ms | 723ms | $0.000248 | **chain 1** |
| `mistralai/mistral-small-2603` | 4.96 | 0 | 548ms | 642ms | 1008ms | $0.000166 | **chain 2** |
| `qwen/qwen3.7-plus` | 4.91 | 0 | 610ms | 709ms | 937ms | $0.000344 | **chain 3** |
| `google/gemini-3.5-flash-lite` | 4.93 | 0 | 442ms | 510ms | 870ms | $0.000441 | excluded — reasoning-mandatory |
| `openai/gpt-5.4-nano` | 4.24 | **5** | 363ms | 479ms | 1256ms | $0.000319 | **vetoed** |

**Why gpt-5.4-nano is out, despite being the fastest thing tested.** Five of its
45 answers were scored 0 by the judge — it told a student a wrong answer was
fine. At 15 samples the same model scored 4.67 with ZERO false feedback and read
as a straight upgrade to the primary. Cheap and fast bought nothing; this is the
entire argument for the second stage.

**Why gemini-3.5-flash-lite is out.** It mandates reasoning (400s on
`reasoning:{enabled:false}`). Peng, 2026-08-17: "No need to do the thinking
models if I can't enable it on one in the chain. Enabling thinking on all models
is too much latency and expensive." Now recorded as policy in
`llm-config.ts` (`LlmModel.disableReasoning`) and the bake-off memory. Worth
noting the premise has actually been removed by this session's own change — our
walk is one request per model, so it *could* carry reasoning for one link — but
the model doesn't earn a slot anyway: priciest finalist, and below luna.

**The chain is ours, not OpenRouter's `models` array.** `llm.ts` now walks
`LLM_CONFIG.models` one request at a time. Measured, because the docs don't say
and the first guess in these comments was wrong: `models:[gemini-3.5-flash-lite,
luna] + reasoning:{enabled:false}` returns **200 served by luna** — OpenRouter
DOES fail over past a model that rejects the parameters, it does not 400. The
real limit is that request parameters are global, so such a model is silently
skipped, dead weight. Our walk also fails over on things OpenRouter cannot see
as failures at all: an empty (reasoning-only) reply and a rubric-leaking reply
both arrive as a perfectly good HTTP 200. That, plus per-attempt timeouts, is
why the walk stays even though the per-model-reasoning motivation is now moot.

**Harness changes** (`llm-bakeoff.test.ts`): `LLM_BAKEOFF_REPEATS`,
`LLM_BAKEOFF_MODELS`, `LLM_BAKEOFF_OUT`, `LLM_BAKEOFF_MAX_MEDIAN_MS` (abandons a
model after 5 samples if its running median is over budget, and after 3 leading
failures), p80 reported alongside the median, and raw `latenciesMs` persisted so
any percentile can be recomputed without re-spending a run. Fixtures are five
manufactured HARD questions, not bank items — Peng: "the quiz-01 questions are
too easy… that's when the AI actually is needed."

**Method corrections Peng made, all now in the memory file.** Judge latency on
the median, not the max ("sometimes occasionally something returns slowly"), with
p80 as the slower-than-usual number, not p95 ("eighty percent robust, not the
ninety-five percent"). Abandon slow models mid-run rather than finishing them.

**Checks.** `npx tsc --noEmit` clean; 977 tests pass, 1 skipped (the bake-off
itself, gated on `LLM_BAKEOFF=1`); `llm-config.test.ts` live slug validation ran
against a real key — all three chain slugs resolve on `/models`. Note `npm test`
does NOT typecheck; run `tsc` separately, it has caught real errors in this
harness twice.

**Method + gotchas:** `development/memory/llm-model-bakeoff.md`.

## Still open (not blocked on the codebase)

- **Two test accounts to remove.** `S-96JFYF` and `S-Q8T2DS` are Peng's own test
  rows in the live pack; a DB `DELETE` is blocked for the agent by the
  permission classifier, so Peng runs the ready script himself. Re-mint one
  `mon_wed` replacement afterwards so the section is back to 65.
- **`USC-DSO-576-YA/01-onboard` is empty** — the repo exists but has no content.
- **Quiz 2 bank never seeded.** `data/quiz-02.json` exists but has not been run
  through the cutover; it bites **2026-09-08**. Procedure in
  `development/memory/module-bank-cutover-procedure.md` (seed `--replace-bank` +
  set E=6 + clear override in ONE step).
- **Syllabus wording** in `course_contents` still mentions only the access code
  and says work is "filed under a code" rather than under the handle, which
  students now see in the app. Needs a wording pass and a PDF regeneration.
