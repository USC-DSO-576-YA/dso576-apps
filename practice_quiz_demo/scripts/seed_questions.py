#!/usr/bin/env python3
"""Seed the question bank and the week's blueprint (PRD §6, §7).

Loads Round 1 + Round 2 + data/mcqs-week1.json, upserts the week (with its
blueprint), validates that every blueprint slot's stratum has enough questions,
then upserts all questions. Idempotent (upsert on `source`); fails loudly on
blueprint/stratum gaps.

Usage:
  uv run seed_questions.py --week 1
  uv run seed_questions.py --week 1 --app-link https://your-app.vercel.app
"""

from __future__ import annotations

import argparse
import json
from collections import Counter
from pathlib import Path

from sqlalchemy import text

from db import get_engine, REPO
from parsers import parse_round1, parse_round2

R1_PATH = REPO / ".." / ".." / "mock interviews" / "general" / "general-sample.md"
R2_PATH = (
    REPO / ".." / ".." / "mock interviews" / "whiteboard-coding" / "whiteboard-coding-sample.md"
)


def load_week_config(week: int) -> dict:
    cfg = json.loads((REPO / "data" / f"week{week}.json").read_text())
    if cfg["week_number"] != week:
        raise SystemExit(f"week{week}.json has week_number={cfg['week_number']}")
    return cfg


def load_questions(week: int) -> list[dict]:
    rows: list[dict] = []
    for q in parse_round1(R1_PATH) + parse_round2(R2_PATH):
        d = q.as_dict()
        d["choices"] = None
        d["correct_choice"] = None
        d["explanation"] = None
        rows.append(d)

    mcqs = json.loads((REPO / "data" / f"mcqs-week{week}.json").read_text())
    for m in mcqs:
        if len(m["choices"]) != 4:
            raise SystemExit(f"{m['id']} must have exactly 4 choices")
        ids = {c["id"] for c in m["choices"]}
        if m["correct_choice"] not in ids:
            raise SystemExit(f"{m['id']} correct_choice not among choice ids")
        rows.append(
            {
                "source": m["id"],
                "type": "mcq",
                "prompt": m["prompt"],
                "ideal_answer": None,
                "rubric": None,
                "topic": m["topic_group"],
                "topic_group": m["topic_group"],
                "difficulty": int(m["difficulty"]),
                "choices": m["choices"],
                "correct_choice": m["correct_choice"],
                "explanation": m.get("explanation"),
            }
        )
    return rows


def validate_blueprint(blueprint: list[dict], questions: list[dict]) -> None:
    avail = Counter(
        (q["type"], q["topic_group"], q["difficulty"]) for q in questions
    )
    need = Counter(
        (s["type"], s["topic_group"], s["difficulty"]) for s in blueprint
    )
    errors: list[str] = []
    warnings: list[str] = []
    for stratum, k in need.items():
        have = avail.get(stratum, 0)
        if have < k:
            errors.append(
                f"stratum {stratum} is used by {k} slot(s) but only {have} question(s) exist"
            )
        elif have < 2:
            warnings.append(
                f"stratum {stratum} has only {have} question(s) (recommend >=2 for variety)"
            )
    for w in warnings:
        print(f"  WARNING: {w}")
    if errors:
        for e in errors:
            print(f"  ERROR: {e}")
        raise SystemExit("blueprint validation FAILED — fix the bank or blueprint.")


def upsert_week(conn, cfg: dict, app_link: str | None) -> str:
    blueprint = cfg["blueprint"]
    required = len(blueprint)
    if cfg.get("required_count") not in (None, required):
        raise SystemExit("required_count in config does not match len(blueprint)")
    row = conn.execute(
        text(
            """
            insert into weeks (week_number, label, blueprint, required_count, app_link, open_at, due_at)
            values (:wn, :label, cast(:bp as jsonb), :rc, :app, :open, :due)
            on conflict (week_number) do update set
              label = excluded.label,
              blueprint = excluded.blueprint,
              required_count = excluded.required_count,
              app_link = coalesce(excluded.app_link, weeks.app_link),
              open_at = excluded.open_at,
              due_at = excluded.due_at
            returning id
            """
        ),
        {
            "wn": cfg["week_number"],
            "label": cfg["label"],
            "bp": json.dumps(blueprint),
            "rc": required,
            "app": app_link,
            "open": cfg.get("open_at"),
            "due": cfg.get("due_at"),
        },
    ).first()
    return str(row[0])


def upsert_questions(conn, week_id: str, questions: list[dict]) -> None:
    stmt = text(
        """
        insert into questions
          (week_id, type, prompt, source, choices, correct_choice, explanation,
           ideal_answer, rubric, topic, topic_group, difficulty)
        values
          (:week_id, :type, :prompt, :source,
           cast(:choices as jsonb), :correct_choice, :explanation,
           :ideal_answer, :rubric, :topic, :topic_group, :difficulty)
        on conflict (source) do update set
          week_id = excluded.week_id,
          type = excluded.type,
          prompt = excluded.prompt,
          choices = excluded.choices,
          correct_choice = excluded.correct_choice,
          explanation = excluded.explanation,
          ideal_answer = excluded.ideal_answer,
          rubric = excluded.rubric,
          topic = excluded.topic,
          topic_group = excluded.topic_group,
          difficulty = excluded.difficulty
        """
    )
    for q in questions:
        conn.execute(
            stmt,
            {
                "week_id": week_id,
                "type": q["type"],
                "prompt": q["prompt"],
                "source": q["source"],
                "choices": json.dumps(q["choices"]) if q["choices"] is not None else None,
                "correct_choice": q["correct_choice"],
                "explanation": q["explanation"],
                "ideal_answer": q["ideal_answer"],
                "rubric": q["rubric"],
                "topic": q["topic"],
                "topic_group": q["topic_group"],
                "difficulty": q["difficulty"],
            },
        )


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--week", type=int, required=True)
    ap.add_argument(
        "--app-link",
        default=None,
        help="Stable deployment base URL; stored as app_link + ?week=N.",
    )
    args = ap.parse_args()

    cfg = load_week_config(args.week)
    questions = load_questions(args.week)
    print(f"Parsed {len(questions)} questions for week {args.week}.")

    print("Validating blueprint strata...")
    validate_blueprint(cfg["blueprint"], questions)
    print("  blueprint OK (every slot's stratum is satisfied)")

    app_link = None
    if args.app_link:
        base = args.app_link.rstrip("/")
        app_link = f"{base}/?week={args.week}"

    engine = get_engine()
    with engine.begin() as conn:
        week_id = upsert_week(conn, cfg, app_link)
        upsert_questions(conn, week_id, questions)

    print(f"Seeded week {args.week} (id={week_id}) with {len(questions)} questions.")
    if app_link:
        print(f"  app_link set to {app_link}")


if __name__ == "__main__":
    main()
