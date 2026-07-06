#!/usr/bin/env python3
"""Seed a module's question bank and blueprint (PRD §6, §7).

A "module" is one content unit — a week, a topic (`vibe-coding`), a numbered
module (`module3`), anything. It is identified by a **slug** that equals the data
file's prefix and is the value carried in the app URL (`?module=<slug>`). Nothing
here assumes numeric weeks.

Adding a module is **pure data**: drop a `data/<slug>.json` (blueprint + timing)
and a `data/mcqs-<slug>.json` next to the others, then run this script. No code
changes.

  uv run seed_questions.py --module quiz-01
  uv run seed_questions.py --all                    # seed every data/<slug>.json

Each module's content comes from its data file (v2):
  data/<slug>.json
    {
      "label": "...",                 // human title (required)
      "quiz_number": 1,               // 1..13 (required in v2)
      "description": "...",           // skills + types, shown on the landing (optional)
      "blueprint": [ ... ],           // the graded "homework" set (required)
      "sources": {                    // optional content sources
        "round1": "general/general-sample.md",            // rel. to BANKS_DIR
        "round2": "whiteboard-coding/whiteboard-coding-sample.md",
        "mcqs":   "mcqs-<slug>.json"                       // rel. to data/
      }
    }
  * round1/round2 default to the standard banks; mcqs defaults to mcqs-<slug>.json.
  * set any source to null to disable it (e.g. an all-MCQ or all-short-answer module).

Idempotent: upsert on (module_id, source). Fails loudly on blueprint/stratum gaps.
"""

from __future__ import annotations

import argparse
import json
import os
from collections import Counter
from pathlib import Path

from sqlalchemy import text

from db import get_engine, REPO
from parsers import parse_round1, parse_round2

DATA_DIR = REPO / "data"
# Root for the short-answer interview banks. Override with BANKS_DIR if you move
# the project; defaults to the repo's sibling "mock interviews/" folder
# (development/mock interviews, next to dso576-apps/).
BANKS_DIR = Path(os.environ.get("BANKS_DIR", REPO / ".." / "mock interviews"))

DEFAULT_SOURCES = {
    "round1": "general/general-sample.md",
    "round2": "whiteboard-coding/whiteboard-coding-sample.md",
    # mcqs default is computed per-module ("mcqs-<slug>.json").
}


def discover_data_slugs() -> list[str]:
    """Every module slug that has a data/<slug>.json (excludes mcqs-*/_* files)."""
    slugs = []
    for p in sorted(DATA_DIR.glob("*.json")):
        if p.name.startswith(("mcqs-", "_")):
            continue
        slugs.append(p.stem)
    return slugs


def load_module_config(slug: str) -> dict:
    path = DATA_DIR / f"{slug}.json"
    if not path.exists():
        raise SystemExit(f"{path} not found — create it to add module '{slug}'.")
    cfg = json.loads(path.read_text())
    if cfg.get("slug", slug) != slug:
        raise SystemExit(f"{path.name} has slug={cfg['slug']!r} (expected {slug!r})")
    if "label" not in cfg or "blueprint" not in cfg:
        raise SystemExit(f"{path.name} must have 'label' and 'blueprint'.")
    return cfg


def _resolve_bank(value: str) -> Path:
    p = Path(value)
    return p if p.is_absolute() else (BANKS_DIR / p)


def load_questions(slug: str, cfg: dict) -> list[dict]:
    """Build the question rows for a module from its declared (or default) sources."""
    sources = {**DEFAULT_SOURCES, "mcqs": f"mcqs-{slug}.json"}
    sources.update(cfg.get("sources", {}))  # per-module overrides (incl. explicit null)

    rows: list[dict] = []

    if sources.get("round1"):
        for q in parse_round1(_resolve_bank(sources["round1"])):
            d = q.as_dict()
            d["choices"] = d["correct_choice"] = d["explanation"] = None
            rows.append(d)
    if sources.get("round2"):
        for q in parse_round2(_resolve_bank(sources["round2"])):
            d = q.as_dict()
            d["choices"] = d["correct_choice"] = d["explanation"] = None
            rows.append(d)

    if sources.get("mcqs"):
        mcq_path = DATA_DIR / sources["mcqs"]
        if not mcq_path.exists():
            raise SystemExit(f"{mcq_path} not found (module '{slug}' mcqs source).")
        for m in json.loads(mcq_path.read_text()):
            # Bank schema check: required fields present and well-formed.
            for field in ("id", "type", "topic_group", "difficulty", "prompt",
                          "choices", "correct_choice"):
                if field not in m:
                    raise SystemExit(f"MCQ in {mcq_path.name} missing field '{field}': {m!r}")
            if not isinstance(m["choices"], list) or not m["choices"]:
                raise SystemExit(f"{m['id']} choices must be a non-empty list")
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
                    "inputs": None,
                }
            )

    dupes = [s for s, n in Counter(r["source"] for r in rows).items() if n > 1]
    if dupes:
        raise SystemExit(f"duplicate source id(s) within module '{slug}': {dupes}")
    return rows


def validate_blueprint(blueprint: list[dict], questions: list[dict]) -> None:
    avail = Counter((q["type"], q["topic_group"], q["difficulty"]) for q in questions)
    need = Counter((s["type"], s["topic_group"], s["difficulty"]) for s in blueprint)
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


def upsert_module(conn, slug: str, cfg: dict) -> str:
    blueprint = cfg["blueprint"]
    required = len(blueprint)
    if cfg.get("required_count") not in (None, required):
        raise SystemExit("required_count in config does not match len(blueprint)")
    if cfg.get("quiz_number") is None:
        raise SystemExit(f"[{slug}] data file is missing quiz_number (1..13)")
    # v2 schema: module timing/routing columns (app_link/next_slug/open_at/due_at)
    # were dropped — a quiz is owned by its section's current_module_id.
    row = conn.execute(
        text(
            """
            insert into modules
              (slug, label, blueprint, required_count, quiz_number, description)
            values
              (:slug, :label, cast(:bp as jsonb), :rc, :quiz_number, :description)
            on conflict (slug) do update set
              label = excluded.label,
              blueprint = excluded.blueprint,
              required_count = excluded.required_count,
              quiz_number = excluded.quiz_number,
              description = excluded.description
            returning id
            """
        ),
        {
            "slug": slug,
            "label": cfg["label"],
            "bp": json.dumps(blueprint),
            "rc": required,
            "quiz_number": cfg.get("quiz_number"),
            "description": cfg.get("description"),
        },
    ).first()
    return str(row[0])


def upsert_questions(conn, module_id: str, questions: list[dict]) -> None:
    stmt = text(
        """
        insert into questions
          (module_id, type, prompt, source, choices, correct_choice, explanation,
           ideal_answer, rubric, topic, topic_group, difficulty, inputs)
        values
          (:module_id, :type, :prompt, :source,
           cast(:choices as jsonb), :correct_choice, :explanation,
           :ideal_answer, :rubric, :topic, :topic_group, :difficulty, :inputs)
        on conflict (module_id, source) do update set
          type = excluded.type,
          prompt = excluded.prompt,
          choices = excluded.choices,
          correct_choice = excluded.correct_choice,
          explanation = excluded.explanation,
          ideal_answer = excluded.ideal_answer,
          rubric = excluded.rubric,
          topic = excluded.topic,
          topic_group = excluded.topic_group,
          difficulty = excluded.difficulty,
          inputs = excluded.inputs
        """
    )
    for q in questions:
        conn.execute(
            stmt,
            {
                "module_id": module_id,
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
                "inputs": q.get("inputs"),
            },
        )


def seed_one(conn, slug: str) -> None:
    cfg = load_module_config(slug)
    questions = load_questions(slug, cfg)
    print(f"[{slug}] parsed {len(questions)} questions.")

    validate_blueprint(cfg["blueprint"], questions)
    print(f"[{slug}] blueprint OK (every slot's stratum is satisfied)")

    module_id = upsert_module(conn, slug, cfg)
    upsert_questions(conn, module_id, questions)
    print(f"[{slug}] seeded (id={module_id}) with {len(questions)} questions.")


def main() -> None:
    ap = argparse.ArgumentParser(
        description="Seed a module's question bank and blueprint from data/<slug>.json."
    )
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--module", help="Slug of the module to seed (= data/<slug>.json).")
    g.add_argument(
        "--all", action="store_true",
        help="Seed every data/<slug>.json found (auto-populate all modules).",
    )
    args = ap.parse_args()

    # --all walks every data/<slug>.json file
    slugs = discover_data_slugs() if args.all else [args.module]
    if args.all:
        if not slugs:
            raise SystemExit("no data/<slug>.json files found.")
        print(f"Seeding modules: {slugs}")

    engine = get_engine()
    with engine.begin() as conn:
        for slug in slugs:
            seed_one(conn, slug)


if __name__ == "__main__":
    main()
