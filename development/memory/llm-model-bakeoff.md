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
OPENROUTER_API_KEY=$(grep '^OPENROUTER_API_KEY=' ../.env | cut -d= -f2-) \
LLM_BAKEOFF=1 npx vitest run src/lib/quiz/llm-bakeoff.test.ts
```

Skipped unless `LLM_BAKEOFF=1`, so `npm test` and CI never touch it. A full run
costs a few cents and takes ~20-40 min (it is deliberately serial — parallel
calls would corrupt the latency numbers, which are half the point).

- Harness: `web/src/lib/quiz/llm-bakeoff.test.ts` — edit `CANDIDATES` at the
  top. Incumbents are pulled from `LLM_CONFIG.models` automatically, so every
  run is a comparison against what is live.
- Cases: `web/src/lib/quiz/llm-bakeoff.fixtures.ts` — 5 HARD open-ended
  questions x 3 answers each (STRONG / SUBTLE / CONFUSED), every answer carrying
  its known `gap`.
- Results: `/tmp/llm-bakeoff.json` (per-model metrics + sample feedback text —
  read the samples, the numbers don't tell you everything).
- The system prompt comes from `LLM_CONFIG`. **Never copy it into the harness**
  or the bake-off stops measuring what ships.

## The ranking (Peng, 2026-08-17)

1. **Robustness** — success %, p95 and MAX latency, timeouts, truncation,
   non-English output, reasoning leaks. "Don't want students waiting around for
   nothing." A model with a great median and a 6s tail is worse than a slightly
   duller model that always answers in 700ms.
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

- **One bad slug 400s the WHOLE request.** OpenRouter's `models` array fails
  over only on RUNTIME errors (429/5xx/refusal), not on an unknown model. The
  live slug check in `llm-config.test.ts` is what protects this — run
  `OPENROUTER_API_KEY=… npm test` before deploying a chain change.
- **Some models now REFUSE `reasoning: {enabled:false}`.** Google's newer flash
  tiers (`gemini-3.7-flash`, `gemini-3.5-flash-lite`, as of 2026-08) return
  `400 "Reasoning is mandatory for this endpoint and cannot be disabled"`. Since
  a 400 is not a failover case, putting one in the chain breaks every call. The
  harness has a per-model `forceReasoning` flag so they can still be measured —
  they then pay for it in latency.
- **Silent extended thinking.** A primary once turned a ~2.5s call into ~23s by
  enabling thinking, past the background-grade timeout, leaving the client
  polling forever. That is why `disableReasoning` exists and why MAX latency,
  not just median, is a ranking metric.
- **Free tiers and `:batch` variants are not usable** — batch is async, and free
  tiers are rate-limited into unreliability.
- Watch `cjk` in the output: some Chinese models drift into Chinese despite the
  explicit English instruction in the system prompt.

## Last run — 2026-08-17

16 models x 5 hard cases x 3 answers, judge = claude-sonnet-5. Scores compressed
high (4.1–5.0 across the board), which is itself the finding: **these questions
do not need a frontier model.** So the decision came down to the latency tail,
the false-feedback count, and price.

Chain chosen (three different providers, so one outage can't take it down):

| | quality | median | max | $/call |
|---|---|---|---|---|
| `openai/gpt-5.6-luna` | 5.00 | 340ms | 1020ms | $0.000247 |
| `mistralai/mistral-small-2603` | 5.00 | 535ms | 748ms | $0.000164 |
| `qwen/qwen3.7-plus` (kept) | 5.00 | 615ms | 864ms | $0.000354 |

Versus the old chain that ~30% cheaper per primary call and ~45% faster at the
median. Dropped `z-ai/glm-5.2` (5/5 but 1748ms median, 6871ms tail, priciest at
$0.000548) and `google/gemini-3.1-flash-lite` (4.67, beaten on every axis).

Cheapest credible options and why they lost: `inclusionai/ling-3.0-flash`
($0.000023) and `qwen/qwen3.7-flash` ($0.000033) each produced one FALSE
feedback, and qwen3.7-flash also threw a 429 mid-run — robustness and quality
both outrank price.

**Harness caveat to fix if you care:** with 15 samples per model, the reported
p95 rounds to the max. Read `medianMs` and `maxMs`; the p95 column adds nothing
until the sample count goes up.

**One-sample readings lie.** A pilot on a single question had me ready to
disqualify `mistral-small-2603` ("said a partly-right answer was fully correct")
and to distrust both incumbents. Over 15 calls mistral scored a clean 5.00 and
the incumbents were fine. Run the whole matrix before concluding anything.

See also [[working-conventions]].
