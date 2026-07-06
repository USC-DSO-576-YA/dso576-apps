#!/usr/bin/env python3
"""Generate per-choice rationales for MCQs and store them on the question row.

For every MCQ question whose `choice_explanations` column is still NULL, this
makes ONE OpenRouter chat-completion call (per question, not per choice) asking
the model to explain why each choice is right or wrong, then writes the result
to `questions.choice_explanations` (jsonb) as a flat object:

    { "<choiceId>": "<short rationale>", ... }

The script is **resumable**: it only selects rows where `choice_explanations IS
NULL`, so re-running picks up where it left off and skips anything already done.
A question that fails (network error, unparseable JSON, missing keys) is simply
skipped and left NULL for a future run.

Environment:
  OPENROUTER_API_KEY   required — your OpenRouter API key.

Usage:
  uv run enrich_mcq_explanations.py
  uv run enrich_mcq_explanations.py --module quiz-01
  uv run enrich_mcq_explanations.py --limit 25
"""

from __future__ import annotations

import argparse
import json
import os

import requests
from sqlalchemy import text

from db import get_engine

OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"
DEFAULT_MODEL = "deepseek/deepseek-v4-flash"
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
    ap.add_argument("--model", default=DEFAULT_MODEL, help="OpenRouter model id.")
    args = ap.parse_args()

    api_key = os.environ.get("OPENROUTER_API_KEY")
    if not api_key:
        raise SystemExit("OPENROUTER_API_KEY is not set.")

    engine = get_engine()
    with engine.begin() as conn:
        pending = fetch_pending(conn, args.module, args.limit)

    if not pending:
        print("Nothing to do — all MCQs already have choice_explanations.")
        return

    print(f"Enriching {len(pending)} MCQ question(s) with model {args.model}...")
    done = 0
    failed = 0
    for q in pending:
        choices = q["choices"] or []
        choice_ids = {c["id"] for c in choices}
        try:
            user_prompt = build_prompt(q["prompt"], choices, q["correct_choice"])
            mapping = call_model(api_key, args.model, user_prompt)
            # Keep only known choice ids; require at least one to be present.
            mapping = {k: str(v) for k, v in mapping.items() if k in choice_ids}
            if not mapping:
                raise ValueError("model returned no recognizable choice ids")
            with engine.begin() as conn:
                store_explanations(conn, q["id"], mapping)
            done += 1
            print(f"  ok   {q['id']}")
        except Exception as e:  # resumable: skip and leave NULL for next run
            failed += 1
            print(f"  skip {q['id']}: {e}")

    print(f"Done. enriched={done} skipped={failed}")


if __name__ == "__main__":
    main()
