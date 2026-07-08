#!/usr/bin/env python3
"""Generate per-choice rationales for MCQs and store them on the question row.

For every MCQ question whose `choice_explanations` column is still NULL, this
makes ONE OpenRouter chat-completion call (per question, not per choice) asking
the model to explain why each choice is right or wrong, then writes the result
to `questions.choice_explanations` (jsonb) as a flat object:

    { "<choiceId>": "<short rationale>", ... }

The script is **resumable**: it only selects rows where `choice_explanations IS
NULL`, so re-running picks up where it left off and skips anything already done.
Each question tries the MODEL_FALLBACKS chain in order; one that fails on every
model (network error, unparseable JSON, missing keys) is skipped and left NULL
for a future run. A run where EVERY pending row failed exits non-zero — a
100%-skip is an error (bad key, dead models), not a quiet success.

Environment:
  OPENROUTER_API_KEY   required — your OpenRouter API key.

Usage:
  uv run enrich_mcq_explanations.py
  uv run enrich_mcq_explanations.py --module quiz-01
  uv run enrich_mcq_explanations.py --limit 25
  uv run enrich_mcq_explanations.py --model qwen/qwen3.7-plus   # single model, no chain
"""

from __future__ import annotations

import argparse
import json
import os

import requests
from sqlalchemy import text

from db import get_engine

OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"
# Ordered fallback chain, tried per question until one succeeds: the cheap
# historical default first, then the app's validated eval chain
# (web/src/lib/quiz/llm-config.ts — keep the tail in sync with it).
MODEL_FALLBACKS = [
    "deepseek/deepseek-v4-flash",
    "qwen/qwen3.7-plus",
    "z-ai/glm-5.2",
    "google/gemini-3.1-flash-lite",
]
REQUEST_TIMEOUT = 60


def build_prompt(prompt: str, choices: list[dict], correct_choice: str) -> str:
    """Compose the user message describing the question and its choices."""
    lines = [
        "You are writing concise answer-key rationales for a multiple-choice "
        "Python / AI-orchestration quiz question.",
        "",
        "Question prompt:",
        prompt,
        "",
        "Choices:",
    ]
    for c in choices:
        lines.append(f"  {c['id']}) {c['text']}")
    lines += [
        "",
        f"The correct choice id is: {correct_choice}",
        "",
        "For EACH choice id, write one short sentence explaining why it is "
        "correct or incorrect. Be specific about the Python behavior involved.",
        "",
        'Respond with ONLY a JSON object mapping each choice id to its '
        'rationale string, e.g. {"a": "...", "b": "...", "c": "...", "d": "..."}.',
    ]
    return "\n".join(lines)


def extract_json(content: str) -> dict:
    """Tolerant parse: pull the first '{' .. last '}' span and json.loads it."""
    start = content.find("{")
    end = content.rfind("}")
    if start == -1 or end == -1 or end < start:
        raise ValueError("no JSON object found in model response")
    return json.loads(content[start : end + 1])


def call_model(api_key: str, model: str, user_prompt: str) -> dict:
    resp = requests.post(
        OPENROUTER_URL,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        },
        json={
            "model": model,
            "messages": [{"role": "user", "content": user_prompt}],
            "temperature": 0.2,
        },
        timeout=REQUEST_TIMEOUT,
    )
    resp.raise_for_status()
    content = resp.json()["choices"][0]["message"]["content"]
    return extract_json(content)


def call_with_fallback(api_key: str, models: list[str], user_prompt: str) -> tuple[dict, str]:
    """Try each model in order; return (parsed mapping, model that served)."""
    last: Exception | None = None
    for model in models:
        try:
            return call_model(api_key, model, user_prompt), model
        except Exception as e:  # noqa: BLE001 — any failure means try the next model
            last = e
            print(f"    model {model} failed: {e}")
    raise RuntimeError(f"all {len(models)} model(s) failed (last: {last})")


def summarize_run(pending: int, done: int, failed: int) -> tuple[str, int]:
    """End-of-run summary line + exit code. PURE.

    A run where EVERY pending row failed is an ERROR (exit 1) — previously a
    100%-skip printed the same quiet 'Done.' as a full success.
    """
    msg = f"Done. enriched={done} skipped={failed}"
    if pending > 0 and done == 0:
        msg += (
            f"\nERROR: all {pending} pending MCQ(s) failed — NOTHING was enriched. "
            "Check OPENROUTER_API_KEY and the model list."
        )
        return msg, 1
    return msg, 0


def fetch_pending(conn, module_slug: str | None, limit: int | None) -> list[dict]:
    sql = """
        select q.id, q.prompt, q.choices, q.correct_choice
        from questions q
        join modules m on m.id = q.module_id
        where q.type = 'mcq'
          and q.choice_explanations is null
          and q.choices is not null
    """
    params: dict = {}
    if module_slug:
        sql += " and m.slug = :slug"
        params["slug"] = module_slug
    sql += " order by q.id"
    if limit is not None:
        sql += " limit :lim"
        params["lim"] = limit
    rows = conn.execute(text(sql), params).mappings().all()
    return [dict(r) for r in rows]


def store_explanations(conn, question_id: str, mapping: dict) -> None:
    conn.execute(
        text(
            """
            update questions
               set choice_explanations = cast(:ce as jsonb)
             where id = :id
            """
        ),
        {"ce": json.dumps(mapping), "id": question_id},
    )


def main() -> None:
    ap = argparse.ArgumentParser(
        description="Fill questions.choice_explanations for MCQs via OpenRouter."
    )
    ap.add_argument("--module", help="Limit to one module slug (e.g. quiz-01).")
    ap.add_argument("--limit", type=int, default=None, help="Max questions to process.")
    ap.add_argument(
        "--model",
        default=None,
        help="Use ONLY this OpenRouter model id (default: the MODEL_FALLBACKS chain).",
    )
    args = ap.parse_args()
    models = [args.model] if args.model else MODEL_FALLBACKS

    api_key = os.environ.get("OPENROUTER_API_KEY")
    if not api_key:
        raise SystemExit("OPENROUTER_API_KEY is not set.")

    engine = get_engine()
    with engine.begin() as conn:
        pending = fetch_pending(conn, args.module, args.limit)

    if not pending:
        print("Nothing to do — all MCQs already have choice_explanations.")
        return

    print(f"Enriching {len(pending)} MCQ question(s) with model(s) {models}...")
    done = 0
    failed = 0
    for q in pending:
        choices = q["choices"] or []
        choice_ids = {c["id"] for c in choices}
        try:
            user_prompt = build_prompt(q["prompt"], choices, q["correct_choice"])
            mapping, served_by = call_with_fallback(api_key, models, user_prompt)
            # Keep only known choice ids; require at least one to be present.
            mapping = {k: str(v) for k, v in mapping.items() if k in choice_ids}
            if not mapping:
                raise ValueError("model returned no recognizable choice ids")
            with engine.begin() as conn:
                store_explanations(conn, q["id"], mapping)
            done += 1
            print(f"  ok   {q['id']}  [{served_by}]")
        except Exception as e:  # resumable: skip and leave NULL for next run
            failed += 1
            print(f"  skip {q['id']}: {e}")

    msg, code = summarize_run(len(pending), done, failed)
    print(msg)
    if code:
        raise SystemExit(code)


if __name__ == "__main__":
    main()
