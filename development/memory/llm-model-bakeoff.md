---
name: llm-model-bakeoff
description: How to re-pick the OpenRouter feedback chain — run web/src/lib/quiz/llm-bakeoff.test.ts; ranking is robustness > quality > cost, and the gotchas that have bitten
metadata:
  type: project
---

# Re-picking the AI-feedback model chain

Models on OpenRouter turn over every few weeks and Peng wants to ride the cheap
frontier without losing reliability. **Never re-pick from memory — run the
bake-off.** It exists precisely so this takes twenty minutes, not a day.

## Run it

```bash
cd web
export OPENROUTER_API_KEY=$(grep '^OPENROUTER_API_KEY=' ../.env | cut -d= -f2-)

# Stage 1 — shortlist. Whole field, 15 samples each, slow models abandoned.
LLM_BAKEOFF=1 LLM_BAKEOFF_MAX_MEDIAN_MS=1200 LLM_BAKEOFF_OUT=/tmp/bo-wide.json \
  npx vitest run src/lib/quiz/llm-bakeoff.test.ts

# Stage 2 — decide. Survivors only, 45 samples each. Never skip this.
LLM_BAKEOFF=1 LLM_BAKEOFF_REPEATS=3 LLM_BAKEOFF_OUT=/tmp/bo-final.json \
  LLM_BAKEOFF_MODELS="openai/gpt-5.4-nano,google/gemini-3.5-flash-lite" \
  npx vitest run src/lib/quiz/llm-bakeoff.test.ts
```

Run it with `setsid nohup … &` and track it by PID. **Never `pkill -f` on the
test name** — the pattern matches your own shell's command line and kills the
run you are trying to control. That happened twice.

Skipped unless `LLM_BAKEOFF=1`, so `npm test` and CI never touch it. A full run
costs a few cents and takes ~20-40 min (it is deliberately serial — parallel
calls would corrupt the latency numbers, which are half the point).

- Harness: `web/src/lib/quiz/llm-bakeoff.test.ts` — edit `ALL_CANDIDATES` at the
  top, or spot-check a few without editing:
  `LLM_BAKEOFF_MODELS="meta/muse-glimmer-30b,x-ai/grok-4.6"`. Incumbents are
  pulled from `LLM_CONFIG.models` automatically and are always included, so
  every run is a comparison against what is live.
- `npm test` does NOT typecheck. Run `npx tsc --noEmit` after editing the
  harness — it has caught real errors in it twice.
- Cases: `web/src/lib/quiz/llm-bakeoff.fixtures.ts` — 5 HARD open-ended
  questions x 3 answers each (STRONG / SUBTLE / CONFUSED), every answer carrying
  its known `gap`.
- Results: `LLM_BAKEOFF_OUT` (default `/tmp/llm-bakeoff.json`) — per-model
  metrics, the raw `latenciesMs` list so any percentile can be recomputed
  without re-spending the run, and sample feedback text. **Read the samples**;
  the numbers don't tell you everything, and the false-feedback ones are worth
  reading in full.
- The system prompt comes from `LLM_CONFIG`. **Never copy it into the harness**
  or the bake-off stops measuring what ships.

## The ranking (Peng, 2026-08-17)

1. **Robustness** — success %, latency, timeouts, truncation, non-English
   output, reasoning leaks. "Don't want students waiting around for nothing."

   **Judge latency on the MEDIAN, with p80 as the "slower than usual" number.**
   Not max, and not p95 (Peng, 2026-08-17: "you want something like eighty
   percent robust, not the ninety-five percent"). Providers occasionally return
   one slow response for reasons that have nothing to do with the model, so a
   max over a few dozen samples is a single unlucky draw — and at these sample
   sizes p95 sits two or three draws from the top, inheriting the same noise.
   p95/max stay in the JSON as outlier flags only. `latenciesMs` holds the raw
   list so any percentile can be recomputed without re-spending the run.

   **Use `LLM_BAKEOFF_REPEATS=3`** (45 samples) before committing to a chain.
   One pass is 15 samples — enough to shortlist, never enough to decide. Two
   things it got wrong in 2026-08: `mistral-small-2603` showed max 748ms in one
   pass and 6213ms in the very next, and `gpt-5.4-nano` showed 4.67/5 with ZERO
   false feedback at 15 samples, then **5 false out of 45**. Shortlist wide at
   15, decide at 45.

   `LLM_BAKEOFF_MAX_MEDIAN_MS=1200` abandons a model once 5 samples are in and
   its running median is over budget (Peng: "if some model is already shown to
   be too slow, don't need to finish it"). It also gives up after 3 leading
   failures. On a 16-model field that is most of the run time.

   **Reasoning-mandatory models are excluded by POLICY, not measurement**
   (Peng, 2026-08-17: "No need to do the thinking models… Enabling thinking on
   all models is too much latency and expensive"). Our own walk in `llm.ts` is
   one request per model, so it *could* carry reasoning for a single link — but
   don't. Measure them if you're curious; don't chain them.
2. **Quality** — judged by an independent frontier model (default
   `anthropic/claude-sonnet-5`, deliberately NOT a candidate, so no
   self-preference) on the only thing this feedback is for: does it name the
   specific thing the student missed? **`falseFeedback` (judge score 0) is the
   metric that vetoes** — a model that tells a student a wrong answer is correct
   is disqualified no matter how cheap. It does NOT need to be frontier; these
   are short course questions.
3. **Cost** — measured from real usage x live pricing. Sanity check before
   optimising it: the whole term is roughly 15-20k calls, so even the priciest
   candidate here lands under $10 for the term. **Cost is a tie-breaker, not a
   driver.** Do not trade robustness for a fraction of a cent.

## Why the fixtures are manufactured, not from the bank

Peng, 2026-08-17: "The quiz-01 questions are too easy… that's when the AI
actually is needed." Easy questions don't separate models — everything scores
well. The fixtures are pitched at the hard end (pandas index-alignment vs join
semantics, chained assignment, designing falsifying evidence, threshold-chain
reading, decomposition) because that is where weak models start waving through
a fluent-but-wrong answer.

Also note what the model is NOT doing: **feedback is only ever generated for
OPEN parts, and it is not a correctness verdict.** Auto parts (choice, table,
blanks) are graded deterministically and their verdicts are handed to the model
as ground truth; the practice quiz is completion-graded. So judge the prose, not
a right/wrong call.

## Gotchas that have actually bitten

- **The chain is OURS now, not OpenRouter's `models` array.** `llm.ts` walks
  `LLM_CONFIG.models` one request per model. Two reasons, both measured
  2026-08-17: OpenRouter's request parameters are GLOBAL to the request, so a
  model wanting different ones is silently skipped rather than served; and our
  walk fails over on things OpenRouter cannot see as failures at all — an empty
  (reasoning-only) reply and a rubric-leaking reply both arrive as HTTP 200.
  (An earlier note here claimed a param-rejecting member 400s the whole request.
  It does not — `models:[gemini-3.5-flash-lite, luna] + reasoning:false` returns
  200 served by luna. An unknown SLUG is what 400s.) The live slug check in
  `llm-config.test.ts` protects that — run `OPENROUTER_API_KEY=… npm test`
  before deploying a chain change.
- **A growing set of models REFUSE `reasoning: {enabled:false}`.** As of
  2026-08: Google's newer flash tiers (`gemini-3.7-flash`,
  `gemini-3.5-flash-lite`) AND Meta's current cheap model
  (`meta/muse-glimmer-30b`) all return
  `400 "Reasoning is mandatory for this endpoint and cannot be disabled"`. The
  harness has a per-model `forceReasoning` flag so they can still be measured —
  they then pay for it in latency. **They are excluded from the chain by policy
  regardless of how they score** (see the ranking section). Three vendors is a
  trend: if it spreads far enough that the cheap-and-fast tier is all
  reasoning-mandatory, that policy is what to revisit, with latency evidence.
- **Meta is not a candidate right now (2026-08).** The `meta-llama/*` line stops
  at Llama 4 (April 2025). Meta's current line is Muse: `muse-glimmer-30b` is
  cheap but 400s as above, and `muse-spark-1.1/1.2` are $1.25/$4.25 — five times
  the chain's price, and reasoning models besides.
- **Popularity is not fitness.** OpenRouter's top two by token share
  (`deepseek-v4-flash-0731` 27%, `tencent/hy3` 24%) both LOST here: 1193ms and
  1656ms medians against 340ms, and deepseek produced a false-feedback answer.
  That leaderboard is dominated by agentic coding — long contexts, huge
  completions, nobody watching a spinner. Our workload is ~700 in / ~100 out
  with a student waiting.
- **Silent extended thinking.** A primary once turned a ~2.5s call into ~23s by
  enabling thinking, past the background-grade timeout, leaving the client
  polling forever. That is why `disableReasoning` exists and why MAX latency,
  not just median, is a ranking metric.
- **Free tiers and `:batch` variants are not usable** — batch is async, and free
  tiers are rate-limited into unreliability.
- Watch `cjk` in the output: some Chinese models drift into Chinese despite the
  explicit English instruction in the system prompt.

## Last run — 2026-08-17

Two stages. **Stage 1**: 16 models x 5 hard cases x 3 answers (15 samples each),
judge = claude-sonnet-5. Scores compressed high (4.1–5.0 across the board),
which is itself the finding: **these questions do not need a frontier model.** So
the decision came down to the latency distribution, the false-feedback count,
and price. **Stage 2**: the 5 survivors re-run at `LLM_BAKEOFF_REPEATS=3` (45
samples each). Final numbers:

| | quality | false | median | p80 | $/call | |
|---|---|---|---|---|---|---|
| `openai/gpt-5.6-luna` | 5.00 | 0 | 385ms | 462ms | $0.000248 | **chain 1** |
| `mistralai/mistral-small-2603` | 4.96 | 0 | 548ms | 642ms | $0.000166 | **chain 2** |
| `qwen/qwen3.7-plus` | 4.91 | 0 | 610ms | 709ms | $0.000344 | **chain 3** |
| `google/gemini-3.5-flash-lite` | 4.93 | 0 | 442ms | 510ms | $0.000441 | reasoning-mandatory → excluded by policy; also priciest |
| `openai/gpt-5.4-nano` | 4.24 | **5** | 363ms | 479ms | $0.000319 | fastest, and VETOED |

Chain = three different providers on purpose, so one outage can't take it down.
~30% cheaper per primary call and ~45% faster at the median than the chain it
replaced. Dropped `z-ai/glm-5.2` (5/5 but 1748ms median, 6871ms tail, priciest
at $0.000548) and `google/gemini-3.1-flash-lite` (4.67, beaten on every axis).

**The `gpt-5.4-nano` result is the whole argument for stage 2.** At 15 samples:
4.67/5, zero false feedback, fastest median in the field — it looked like a
straight upgrade to the primary. At 45: five answers where it told a student a
wrong answer was fine. Cheap and fast bought nothing.

Cheapest credible options and why they lost in stage 1:
`inclusionai/ling-3.0-flash` ($0.000023) and `qwen/qwen3.7-flash` ($0.000033)
each produced one FALSE feedback, and qwen3.7-flash also threw a 429 mid-run —
robustness and quality both outrank price. `google/gemini-3.7-flash` leaked
reasoning into `message.content` on all 15 calls.

**Small-n readings lie, in both directions.** A pilot on a *single* question had
me ready to disqualify `mistral-small-2603` ("said a partly-right answer was
fully correct") — it scored 4.96 over 45. And 15 samples cleared `gpt-5.4-nano`,
which 45 vetoed. Also note the quality drift between stages (qwen 5.00 → 4.91,
mistral 5.00 → 4.96): judge variance is real, so don't read a 0.05 gap as a
ranking. Ordering held; the vetoes are what moved.

See also [[working-conventions]].
