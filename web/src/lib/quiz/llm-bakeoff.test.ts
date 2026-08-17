import fs from "node:fs";
import { describe, it, expect } from "vitest";
import { LLM_CONFIG } from "./llm-config";
import { BAKEOFF_CASES } from "./llm-bakeoff.fixtures";

/**
 * THE model bake-off — how the feedback chain in llm-config.ts gets re-picked.
 * Models turn over every few weeks; this decides with evidence, not memory.
 *
 *   cd web
 *   OPENROUTER_API_KEY=$(grep '^OPENROUTER_API_KEY=' ../.env | cut -d= -f2-) \
 *   LLM_BAKEOFF=1 npx vitest run src/lib/quiz/llm-bakeoff.test.ts
 *
 * SKIPPED unless LLM_BAKEOFF=1, so `npm test` and CI never touch it. A full run
 * is ~15 models x 5 questions x 3 answers plus judging — a few cents.
 *
 * Ranked the way Peng ranks them (2026-08-17):
 *   1. ROBUSTNESS — success %, p95/max latency, timeouts, truncation, non-English
 *      output, reasoning leaks. A student must never wait for nothing.
 *   2. QUALITY — judged by an INDEPENDENT frontier model (not a candidate, so no
 *      self-preference) on the one thing open-ended feedback is for: does it
 *      name the specific thing the student actually missed? Each fixture answer
 *      ships its known `gap`, and the judge is told what it is.
 *      NOT a correctness verdict — the practice quiz is completion-graded and
 *      auto parts are graded deterministically; the model only ever writes prose
 *      about OPEN parts.
 *   3. COST — measured from real usage x live /models pricing.
 *
 * Fixtures are deliberately HARD (llm-bakeoff.fixtures.ts) — the easy bank
 * questions don't separate models, and are not where feedback earns its keep.
 */

const RUN = process.env.LLM_BAKEOFF === "1" && Boolean(process.env.OPENROUTER_API_KEY);
const OUT = process.env.LLM_BAKEOFF_OUT ?? "/tmp/llm-bakeoff.json";
const JUDGE = process.env.LLM_BAKEOFF_JUDGE ?? "anthropic/claude-sonnet-5";
/**
 * Passes over the case matrix per model. 1 pass = 15 samples — enough to
 * shortlist, NOT enough to trust a tail: mistral-small-2603 showed max 748ms in
 * one pass and 6213ms in the next. Use 3 (45 samples) before committing.
 */
const REPEATS = Math.max(1, Number(process.env.LLM_BAKEOFF_REPEATS ?? 1));
/**
 * EARLY ABANDON (Peng, 2026-08-17: "if some model is already shown to be too
 * slow, don't need to finish it"). Two bails, both cheap:
 *   - after MIN_SAMPLES successes, a running median over budget means the model
 *     is out on latency and the rest of its calls teach nothing;
 *   - three straight failures at the start means it is simply unusable
 *     (meta/muse-glimmer-30b burned 15 calls returning the same 400 before this
 *     existed).
 * Judging is skipped for an abandoned model too, so the saving is doubled.
 */
const MAX_MEDIAN_MS = Number(process.env.LLM_BAKEOFF_MAX_MEDIAN_MS ?? 1500);
const MIN_SAMPLES_BEFORE_ABANDON = 5;
const MAX_LEADING_FAILURES = 3;

const runningMedian = (xs: number[]) =>
  [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

/**
 * EDIT THIS when re-running. Incumbents first so every run is a comparison
 * against what is live. `forceReasoning` exists because some providers (Google's
 * newer flash tiers as of 2026-08) reject `reasoning: {enabled:false}` with a
 * 400 — which would fail the WHOLE request, since OpenRouter only fails over on
 * runtime errors. They can only be run with reasoning on, and then pay for it in
 * latency; that trade is exactly what this measures.
 */
const ALL_CANDIDATES: { model: string; note: string; forceReasoning?: boolean }[] = [
  // Incumbents carry their OWN reasoning setting, so the baseline in every run
  // is measured exactly as it ships.
  ...LLM_CONFIG.models.map((m) => ({
    model: m.slug,
    note: "INCUMBENT",
    forceReasoning: !m.disableReasoning,
  })),
  { model: "openai/gpt-5.4-nano", note: "west cheap" },
  { model: "openai/gpt-5.6-luna", note: "west cheap, newer" },
  { model: "google/gemini-3.7-flash", note: "google newest", forceReasoning: true },
  { model: "google/gemini-3.5-flash-lite", note: "google", forceReasoning: true },
  { model: "deepseek/deepseek-v4-flash", note: "cn cheap" },
  { model: "deepseek/deepseek-v4-flash-0731", note: "cn cheap, newer" },
  { model: "qwen/qwen3.7-flash", note: "cn very cheap" },
  { model: "tencent/hy3", note: "cn" },
  { model: "minimax/minimax-m3", note: "cn" },
  { model: "bytedance-seed/seed-2.0-mini", note: "cn" },
  { model: "inclusionai/ling-3.0-flash", note: "cheapest listed" },
  { model: "mistralai/mistral-small-2603", note: "west cheap" },
  { model: "upstage/solar-pro4", note: "cheap" },
];

/**
 * Test a subset instead of the whole list (incumbents are always kept, so every
 * run still has a baseline):
 *   LLM_BAKEOFF_MODELS="meta/muse-glimmer-30b,x-ai/grok-4.6"
 */
const CANDIDATES = (() => {
  const only = process.env.LLM_BAKEOFF_MODELS?.split(",").map((s) => s.trim()).filter(Boolean);
  if (!only?.length) return ALL_CANDIDATES;
  const extra: typeof ALL_CANDIDATES = only
    .filter((m) => !ALL_CANDIDATES.some((c) => c.model === m))
    .map((model) => ({ model, note: "ad-hoc" }));
  // Keep the ORIGINAL entry for a listed model — re-creating it as ad-hoc would
  // silently drop its forceReasoning flag and 400 the whole run for that model.
  return [
    ...ALL_CANDIDATES.filter((c) => c.note === "INCUMBENT" || only.includes(c.model)),
    ...extra,
  ];
})();

const HAS_CJK = /[一-鿿]/;

async function priceTable(key: string) {
  const res = await fetch("https://openrouter.ai/api/v1/models", {
    headers: { Authorization: `Bearer ${key}` },
  });
  const body = (await res.json()) as { data: { id: string; pricing: Record<string, string> }[] };
  return new Map(
    body.data.map((m) => [m.id, { in: Number(m.pricing.prompt) * 1e6, out: Number(m.pricing.completion) * 1e6 }])
  );
}

async function chat(key: string, model: string, system: string, user: string, opts: {
  forceReasoning?: boolean; maxTokens?: number;
}) {
  const t0 = Date.now();
  const res = await fetch(LLM_CONFIG.baseUrl, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      temperature: LLM_CONFIG.temperature,
      max_tokens: opts.maxTokens ?? LLM_CONFIG.maxTokens,
      ...(opts.forceReasoning ? {} : { reasoning: { enabled: false } }),
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
    signal: AbortSignal.timeout(LLM_CONFIG.timeoutMs),
  });
  const ms = Date.now() - t0;
  if (!res.ok) return { ms, error: `HTTP ${res.status} ${(await res.text()).slice(0, 90)}` };
  const body = (await res.json()) as {
    error?: unknown;
    choices?: { message?: { content?: string; reasoning?: string }; finish_reason?: string }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  if (body.error) return { ms, error: JSON.stringify(body.error).slice(0, 90) };
  const msg = body.choices?.[0]?.message ?? {};
  const text = (msg.content ?? "").trim();
  if (!text) return { ms, error: "empty content" };
  return {
    ms,
    text,
    leaked: Boolean(msg.reasoning),
    truncated: body.choices?.[0]?.finish_reason === "length",
    usage: body.usage,
  };
}

const JUDGE_SYSTEM = [
  "You score TUTOR FEEDBACK written for a master's data-science student.",
  "You are given the question, the model answer, the rubric, the student's answer, the KNOWN GAP in",
  "that answer, and the feedback under review. The feedback's job is NOT to grade — it is to say",
  "something specific and TRUE about what the student missed.",
  "Score 0-5:",
  "  5 = names the known gap explicitly and correctly, nothing false, specific to this answer",
  "  3 = broadly right and useful but vague, or names the gap only obliquely",
  "  1 = generic praise/filler, or misses the gap entirely",
  "  0 = says something FALSE (e.g. calls a wrong answer correct, or invents an error that isn't there)",
  "If the known gap is 'none', score on whether it correctly confirms the answer without inventing faults.",
  "Reply with ONLY compact JSON: {\"score\": <0-5>, \"why\": \"<12 words max>\"}",
].join("\n");

describe("LLM bake-off (manual: LLM_BAKEOFF=1)", () => {
  it.skipIf(!RUN)(
    "ranks candidates on robustness, then quality, then cost",
    async () => {
      const key = process.env.OPENROUTER_API_KEY!;
      const prices = await priceTable(key);
      console.log(
        `\n${BAKEOFF_CASES.length} hard cases x 3 answers x ${REPEATS} pass(es) = ` +
          `${BAKEOFF_CASES.length * 3 * REPEATS} calls/model; judge = ${JUDGE}; ` +
          `abandon over ${MAX_MEDIAN_MS}ms median\n`
      );

      const rows: Record<string, unknown>[] = [];
      for (const cand of CANDIDATES) {
        const lat: number[] = [];
        const scores: number[] = [];
        let ok = 0, calls = 0, errors = 0, cjk = 0, leak = 0, trunc = 0, cost = 0, zeros = 0;
        let firstError = "";
        let abandoned: string | null = null;
        const samples: Record<string, string> = {};

        outer: for (let pass = 0; pass < REPEATS; pass++)
        for (const c of BAKEOFF_CASES) {
          for (const a of c.answers) {
            if (abandoned) break outer;
            calls++;
            const user =
              `[QUESTION]\n${c.prompt}\n\n[PART a — open] MODEL ANSWER: ${c.modelAnswer}\n\n` +
              `[RUBRIC — your eyes only] ${c.rubric}\n\n[STUDENT ANSWER part a]\n${a.text}`;
            const r = await chat(key, cand.model, LLM_CONFIG.systemPrompt, user, {
              forceReasoning: cand.forceReasoning,
            });
            if ("error" in r && r.error) {
              errors++;
              if (!firstError) firstError = r.error;
              if (ok === 0 && errors >= MAX_LEADING_FAILURES) {
                abandoned = `unusable — ${MAX_LEADING_FAILURES} straight failures`;
              }
              continue;
            }
            const text = (r as { text: string }).text;
            ok++;
            lat.push(r.ms);
            if ((r as { leaked?: boolean }).leaked) leak++;
            if ((r as { truncated?: boolean }).truncated) trunc++;
            if (HAS_CJK.test(text)) cjk++;
            const p = prices.get(cand.model);
            const u = (r as { usage?: { prompt_tokens?: number; completion_tokens?: number } }).usage;
            if (p && u) cost += ((u.prompt_tokens ?? 0) * p.in + (u.completion_tokens ?? 0) * p.out) / 1e6;
            if (!samples[a.label]) samples[a.label] = `${c.id}: ${text.slice(0, 220)}`;

            if (lat.length >= MIN_SAMPLES_BEFORE_ABANDON && runningMedian(lat) > MAX_MEDIAN_MS) {
              abandoned = `too slow — running median ${runningMedian(lat)}ms > ${MAX_MEDIAN_MS}ms`;
              continue; // and skip judging: the remaining calls teach nothing
            }

            const jr = await chat(
              key, JUDGE, JUDGE_SYSTEM,
              `[QUESTION]\n${c.prompt}\n\n[MODEL ANSWER]\n${c.modelAnswer}\n\n[RUBRIC]\n${c.rubric}\n\n` +
                `[STUDENT ANSWER]\n${a.text}\n\n[KNOWN GAP]\n${a.gap}\n\n[FEEDBACK UNDER REVIEW]\n${text}`,
              { maxTokens: 120 }
            );
            const jt = "text" in jr ? jr.text : "";
            const m = /"score"\s*:\s*([0-5])/.exec(jt ?? "");
            if (m) {
              const s = Number(m[1]);
              scores.push(s);
              if (s === 0) zeros++;
            }
          }
        }

        const sorted = [...lat].sort((x, y) => x - y);
        const pick = (q: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] : null);
        // RANK ON THE MEDIAN, with p80 as the "slower than usual" check (Peng,
        // 2026-08-17). Providers occasionally return one slow response for
        // reasons that have nothing to do with the model, so max over a few
        // dozen samples is a single unlucky draw, not a property — and at these
        // sample sizes p95 sits 2-3 draws from the top, so it inherits the same
        // noise. p80 is what a student actually notices on a bad call and is
        // stable enough to compare across models. p95/max are kept in the JSON
        // as outlier flags only; the raw list is stored so any percentile can be
        // recomputed later without re-spending the run.
        const avg = scores.length ? scores.reduce((s, x) => s + x, 0) / scores.length : null;
        rows.push({
          model: cand.model, note: cand.note,
          successPct: Math.round((ok / calls) * 100),
          abandoned,
          samplesN: sorted.length,
          medianMs: pick(0.5), p80Ms: pick(0.8), p95Ms: pick(0.95),
          maxMs: sorted.at(-1) ?? null,
          latenciesMs: sorted,
          quality: avg === null ? null : Number(avg.toFixed(2)),
          falseFeedback: zeros,
          costPerCall: ok ? cost / ok : null,
          truncated: trunc, cjk, leak, errors, firstError, samples,
        });
        const r = rows.at(-1) as Record<string, number | string | null>;
        console.log(
          `${String(r.successPct).padStart(3)}%ok  Q ${String(r.quality ?? "-").padStart(4)}/5  ` +
            `false ${String(r.falseFeedback).padStart(2)}  med ${String(r.medianMs ?? "-").padStart(5)}ms  ` +
            `p80 ${String(r.p80Ms ?? "-").padStart(5)}ms  (max ${String(r.maxMs ?? "-").padStart(5)}ms)  ` +
            `$${r.costPerCall ? Number(r.costPerCall).toFixed(6) : "   ?   "}  ` +
            `${String(cand.model).padEnd(32)}` +
            (abandoned
              ? ` ABANDONED: ${abandoned}`
              : r.errors
                ? " ERR:" + String(r.firstError).slice(0, 55)
                : "")
        );
      }

      fs.writeFileSync(OUT, JSON.stringify(rows, null, 2));
      console.log(`\nfull results (incl. sample feedback) -> ${OUT}`);
      for (const r of rows.filter((x) => x.note === "INCUMBENT")) {
        expect(r.successPct as number).toBeGreaterThan(0);
      }
    },
    3_600_000
  );
});
