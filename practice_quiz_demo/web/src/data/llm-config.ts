// All LLM knobs live HERE (version-controlled), not in env — so grading
// behaviour is reviewable in a PR. The ONLY secret in the environment is
// OPENROUTER_API_KEY.
//
// `models` is an ORDERED fallback list passed verbatim as OpenRouter's `models`
// array. OpenRouter fails over to the next model ONLY on runtime errors (429 /
// 5xx / refusal). Note: if ANY slug in the list does not exist, OpenRouter 400s
// the WHOLE request — so every slug here is validated against /models by a unit
// test (llm-config.test.ts). The served model is recorded per grade in
// attempt_items.ai_model.

export interface LlmConfig {
  baseUrl: string;
  models: string[];
  temperature: number;
  maxTokens: number;
  /** System grading rules — the stable prefix (placed first for cache friendliness). */
  systemPrompt: string;
}

export const LLM_CONFIG: LlmConfig = {
  baseUrl: "https://openrouter.ai/api/v1/chat/completions",
  models: [
    "deepseek/deepseek-v4-flash",
    "z-ai/glm-4.7-flash",
    "deepseek/deepseek-chat",
  ],
  temperature: 0,
  maxTokens: 400,
  systemPrompt: [
    "You are a fair, encouraging grader for a college Python & AI-orchestration course.",
    "You grade a student's SHORT ANSWER against a model answer and rubric.",
    "Judge conceptual correctness and reasoning, not wording or trivial style.",
    "Return STRICT JSON only, no prose around it, of the form:",
    '{"verdict": "correct" | "partial" | "incorrect", "feedback_markdown": "<2-4 sentences, specific, kind>"}',
    "verdict=correct: the key idea is right. partial: on the right track but missing or muddling something. incorrect: the key idea is wrong or absent.",
    "Address the student as 'you'. Point to the specific thing they got right or missed. Never reveal the rubric verbatim.",
  ].join("\n"),
};
