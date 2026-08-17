import { describe, it, expect } from "vitest";
import { LLM_CONFIG } from "./llm-config";

// Shape checks always run (cheap, offline).
describe("llm-config shape", () => {
  it("has a non-empty ordered model fallback list", () => {
    expect(Array.isArray(LLM_CONFIG.models)).toBe(true);
    expect(LLM_CONFIG.models.length).toBeGreaterThan(0);
    const slugs = LLM_CONFIG.models.map((m) => m.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
  });
  it("grades deterministically (temperature 0)", () => {
    expect(LLM_CONFIG.temperature).toBe(0);
  });
});

// Live validation: every configured slug MUST exist on OpenRouter, because one
// bad slug 400s the WHOLE request (failover only covers runtime errors). Skipped
// unless OPENROUTER_API_KEY is present so CI without a key stays green; run it
// before deploy (e.g. `OPENROUTER_API_KEY=… npm test`).
describe("llm-config live slug validation", () => {
  it.skipIf(!process.env.OPENROUTER_API_KEY)(
    "every model slug resolves on /models",
    async () => {
      const res = await fetch("https://openrouter.ai/api/v1/models", {
        headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}` },
      });
      expect(res.ok).toBe(true);
      const body = (await res.json()) as { data: { id: string }[] };
      const known = new Set(body.data.map((m) => m.id));
      for (const m of LLM_CONFIG.models) {
        expect(known.has(m.slug), `unknown OpenRouter model: ${m.slug}`).toBe(true);
      }
    },
    30_000
  );
});
