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
  uv run seed_questions.py --dry-run --module quiz-01   # parse + validate only, NO DB

Each module's content comes from its data file (v2):
  data/<slug>.json
    {
      "label": "...",                 // human title (required)
      "quiz_number": 1,               // 1..13 (required in v2)
      "description": "...",           // skills + types, shown on the landing (optional)
      "blueprint": [ ... ],           // the graded "homework" set (required)
      "sources": {                    // optional content sources
        "round1": "quiz-01/round1.md",                     // rel. to BANKS_DIR
        "round2": "quiz-01/round2.md",
        "mcqs":   "mcqs-<slug>.json"                       // rel. to data/
      }
    }
  * banks are PER WEEK and NEED-DRIVEN: a module only requires the banks its
    blueprint actually draws from (mcq slots → mcqs-<slug>.json; short-answer
    slots → data/banks/<slug>/round1.md or round2.md, split by topic_group).
    An MCQ-only week needs no round files; a short-answer-only week needs no
    mcqs file — nothing to disable, nothing to create.
  * if a NEEDED per-week round file doesn't exist yet, the seeder falls back to
    the shared PLACEHOLDER bank for that round and prints a loud per-quiz
    warning (plus an end-of-run summary), so placeholder state stays visible on
    every seed until real content lands. A needed-but-missing mcqs bank is a
    hard error (there is no MCQ placeholder). An unneeded default file that
    EXISTS is still seeded — extra pool content is optional practice.
  * an explicit `sources` entry always wins over all of the above; set one to
    null to force a source off.

Idempotent: upsert on (module_id, source). Fails loudly on blueprint/stratum gaps.

Revision invalidation is AUTOMATIC (same transaction as the upsert):
  * an MCQ whose choices or correct_choice changed gets choice_explanations
    NULLed (re-run enrich_mcq_explanations.py to refill it);
  * a question whose prompt/ideal_answer/rubric/inputs changed (everything the
    grader's buildMessages puts in the graded prompt) gets its eval_cache rows
    deleted, so no student is served a stale cached LLM grade.
"""

from __future__ import annotations

import argparse
import json
import os
from collections import Counter
from pathlib import Path

from sqlalchemy import text

from db import REPO
from parsers import parse_round1, parse_round2

DATA_DIR = REPO / "data"
# Root for the short-answer interview banks. The canonical copies live IN this
# repo (data/banks/, vendored 2026-07 from the old sibling "mock interviews"
# repo); override with the BANKS_DIR env var to seed from somewhere else.
BANKS_DIR = Path(os.environ.get("BANKS_DIR", REPO / "data" / "banks"))

# Shared PLACEHOLDER banks — the fallback when a module has no per-week bank
# yet (data/banks/<slug>/<round>.md). Slated for deletion once every week has
# real content; every fallback use prints a loud warning + end-of-run summary.
SHARED_PLACEHOLDER_BANKS = {
    "round1": "general/general-sample.md",
    "round2": "whiteboard-coding/whiteboard-coding-sample.md",
    # mcqs default is computed per-module ("mcqs-<slug>.json").
}

# Validation limits — the SINGLE place these live (data/_module-template.json
# documents them for authors).
DIFFICULTY_MIN, DIFFICULTY_MAX = 1, 4
QUIZ_NUMBER_MIN, QUIZ_NUMBER_MAX = 1, 13

# Question types an mcqs-*.json bank entry may declare. The bank's "type" field
# is respected (not hardcoded) so a future choice-question variant is a
# validation change here, not a silent mislabel; anything unknown fails loudly.
MCQ_BANK_TYPES = {"mcq"}

# Short-answer blueprint slots split across the two round banks by topic_group:
# `python-coding` renders the code editor and parses out of round2 (whiteboard
# coding); every other short-answer group parses out of round1 (the prefix map
# in parsers.py / data/banks/README.md).
ROUND2_TOPIC_GROUPS = {"python-coding"}


def source_for_slot(slot: dict) -> str | None:
    """Which content source a blueprint slot draws from ("mcqs" / "round1" /
    "round2"). None = a type no source supplies yet — that is not an error
    here; validate_blueprint fails loudly on the empty stratum instead."""
    if slot["type"] in MCQ_BANK_TYPES:
        return "mcqs"
    if slot["type"] == "short_answer":
        return "round2" if slot["topic_group"] in ROUND2_TOPIC_GROUPS else "round1"
    return None


def needed_sources(blueprint: list[dict]) -> set[str]:
    """The sources a module's blueprint actually draws from. Only these are
    REQUIRED — per-week type mixes are free (MCQ-only, short-answer-only,
    mixed), so a week needs only the banks its slots reference."""
    return {src for slot in blueprint if (src := source_for_slot(slot))}


def discover_data_slugs() -> list[str]:
    """Every module slug that has a data/<slug>.json.

    Excludes mcqs-*/_* files AND the core-config files (instructors.json,
    sections.json, …) that share data/ — a module file is a JSON OBJECT with
    a "blueprint" key.
    """
    slugs = []
    for p in sorted(DATA_DIR.glob("*.json")):
        if p.name.startswith(("mcqs-", "_")):
            continue
        try:
            doc = json.loads(p.read_text())
        except json.JSONDecodeError:
            continue
        if not (isinstance(doc, dict) and "blueprint" in doc):
            continue  # core config (instructors/sections/…), not a module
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
    qn = cfg.get("quiz_number")
    if not isinstance(qn, int) or not QUIZ_NUMBER_MIN <= qn <= QUIZ_NUMBER_MAX:
        raise SystemExit(
            f"{path.name} quiz_number must be an integer "
            f"{QUIZ_NUMBER_MIN}..{QUIZ_NUMBER_MAX} (got {qn!r})"
        )
    return cfg


def _resolve_bank(value: str) -> Path:
    p = Path(value)
    return p if p.is_absolute() else (BANKS_DIR / p)


def _display(p: Path) -> str:
    """Repo-relative path for messages (falls back to absolute outside the repo)."""
    try:
        return str(p.relative_to(REPO))
    except ValueError:
        return str(p)


def resolve_sources(slug: str, cfg: dict) -> tuple[dict, list[str]]:
    """Resolve a module's content sources, NEED-DRIVEN by its blueprint.
    Returns (sources, placeholder_rounds).

    Per source (mcqs/round1/round2), in priority order:
      1. an explicit `sources` entry in data/<slug>.json always wins (null =
         disabled); an explicit round path that doesn't exist is a hard error
         (an explicit mcqs path is existence-checked at load time);
      2. the per-module default, if the file exists — data/banks/<slug>/<round>.md
         or data/mcqs-<slug>.json. An existing default is used even when no
         blueprint slot draws from it (extra pool content = optional practice);
      3. if the blueprint NEEDS the source (some slot draws from it — see
         needed_sources): a round falls back to the shared PLACEHOLDER bank
         with a LOUD warning — `placeholder_rounds` lists the rounds that fell
         back, so callers can summarize which modules still lack real per-week
         content; a missing mcqs default is a hard error (no MCQ placeholder);
      4. if the blueprint does NOT need it: the source is simply absent (None)
         — no placeholder, no warning, no error. MCQ-only and
         short-answer-only weeks are both fine.

    A per-week directory that only holds a README does NOT count as a bank —
    only the round files do. No DB.
    """
    needed = needed_sources(cfg.get("blueprint") or [])
    explicit = cfg.get("sources") or {}
    placeholder_rounds: list[str] = []

    if "mcqs" in explicit:
        mcqs = explicit["mcqs"]
    else:
        default = f"mcqs-{slug}.json"
        if (DATA_DIR / default).exists():
            mcqs = default
        elif "mcqs" in needed:
            n = sum(1 for s in cfg["blueprint"] if source_for_slot(s) == "mcqs")
            raise SystemExit(
                f"{slug}: blueprint has {n} mcq slot(s) but data/{default} "
                f"does not exist — create it or set an explicit sources.mcqs."
            )
        else:
            mcqs = None  # no mcq slots, no bank file: nothing to load
    sources: dict = {"mcqs": mcqs}

    for rnd, shared in SHARED_PLACEHOLDER_BANKS.items():
        if rnd in explicit:  # explicit wins (incl. null = disabled)
            value = explicit[rnd]
            if value is not None and not _resolve_bank(value).exists():
                raise SystemExit(
                    f"{slug} {rnd}: explicit bank {value!r} not found "
                    f"({_display(_resolve_bank(value))})"
                )
            sources[rnd] = value
            continue
        per_week = f"{slug}/{rnd}.md"
        if _resolve_bank(per_week).exists():
            sources[rnd] = per_week
            continue
        if rnd not in needed:  # no slot draws from this round — nothing required
            sources[rnd] = None
            continue
        shared_path = _resolve_bank(shared)
        if not shared_path.exists():
            raise SystemExit(
                f"{slug} {rnd}: neither the per-week bank "
                f"({_display(_resolve_bank(per_week))}) nor the shared "
                f"placeholder ({_display(shared_path)}) exists."
            )
        sources[rnd] = shared
        placeholder_rounds.append(rnd)
        print(
            f"  WARNING: {slug} {rnd}: no per-week bank "
            f"({_display(_resolve_bank(per_week))}) — using shared "
            f"PLACEHOLDER {shared}"
        )
    return sources, placeholder_rounds


def placeholder_summary(on_placeholder: list[str], total: int) -> str:
    """One-line end-of-run summary of modules still on shared placeholder banks."""
    if not on_placeholder:
        return f"placeholder check: all {total} module(s) use per-week banks."
    return (
        f"PLACEHOLDER CONTENT: {len(on_placeholder)}/{total} module(s) still on "
        f"shared placeholder banks: {', '.join(on_placeholder)} — add the "
        "missing data/banks/<slug>/<round>.md file(s) when real content lands."
    )


def load_questions(slug: str, cfg: dict, sources: dict) -> list[dict]:
    """Build the question rows for a module from its resolved sources."""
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
            if m["type"] not in MCQ_BANK_TYPES:
                raise SystemExit(
                    f"{m['id']} has unknown type {m['type']!r} "
                    f"(allowed in an mcqs bank: {sorted(MCQ_BANK_TYPES)})"
                )
            if not isinstance(m["choices"], list) or not m["choices"]:
                raise SystemExit(f"{m['id']} choices must be a non-empty list")
            if not 2 <= len(m["choices"]) <= 6:
                raise SystemExit(
                    f"{m['id']} must have 2-6 choices (has {len(m['choices'])})"
                )
            ids: list[str] = []
            for c in m["choices"]:
                cid = c.get("id")
                if not isinstance(cid, str) or not cid.strip():
                    raise SystemExit(f"{m['id']} has a choice with a missing/empty id")
                if not isinstance(c.get("text"), str) or not c["text"].strip():
                    raise SystemExit(f"{m['id']} choice {cid!r} has missing/empty text")
                ids.append(cid)
            if len(set(ids)) != len(ids):
                raise SystemExit(f"{m['id']} has duplicate choice id(s): {ids}")
            if m["correct_choice"] not in ids:
                raise SystemExit(f"{m['id']} correct_choice not among choice ids")
            rows.append(
                {
                    "source": m["id"],
                    "type": m["type"],
                    "prompt": m["prompt"],
                    "ideal_answer": None,
                    "rubric": None,
                    "topic": m["topic_group"],
                    "topic_group": m["topic_group"],
                    "difficulty": m["difficulty"],  # int-ness checked below
                    "choices": m["choices"],
                    "correct_choice": m["correct_choice"],
                    "explanation": m.get("explanation"),
                    "inputs": None,
                }
            )

    dupes = [s for s, n in Counter(r["source"] for r in rows).items() if n > 1]
    if dupes:
        raise SystemExit(f"duplicate source id(s) within module '{slug}': {dupes}")
    for r in rows:  # every source (bank or MCQ) must stay within the scale
        d = r["difficulty"]
        if not isinstance(d, int) or not DIFFICULTY_MIN <= d <= DIFFICULTY_MAX:
            raise SystemExit(
                f"{r['source']}: difficulty must be an integer "
                f"{DIFFICULTY_MIN}..{DIFFICULTY_MAX} (got {d!r})"
            )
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
    # quiz_number presence/range is enforced by load_module_config.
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
    # choice_explanations is auto-NULLed when the choices or the correct
    # answer actually change, so enrich_mcq_explanations.py (which only fills
    # NULL rows) regenerates rationales for revised MCQs instead of serving
    # stale ones. An unchanged upsert keeps the existing value.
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
          inputs = excluded.inputs,
          choice_explanations = case
            when questions.choices is distinct from excluded.choices
              or questions.correct_choice is distinct from excluded.correct_choice
            then null
            else questions.choice_explanations
          end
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


def load_and_validate(slug: str) -> tuple[dict, list[dict], list[str]]:
    """Parse + validate one module from its data files. NO DB — used by --dry-run.

    The third element lists the rounds still served by a shared PLACEHOLDER
    bank (empty once the module has real per-week banks / explicit sources).
    """
    cfg = load_module_config(slug)
    sources, placeholder_rounds = resolve_sources(slug, cfg)
    questions = load_questions(slug, cfg, sources)
    print(f"[{slug}] parsed {len(questions)} questions.")

    validate_blueprint(cfg["blueprint"], questions)
    print(f"[{slug}] blueprint OK (every slot's stratum is satisfied)")
    return cfg, questions, placeholder_rounds


def _existing_eval_fields(conn, module_id: str) -> dict[str, tuple]:
    """source -> (prompt, ideal_answer, rubric, inputs) for the module's rows —
    every question field the grader's buildMessages puts in the graded prompt."""
    return {
        r.source: (r.prompt, r.ideal_answer, r.rubric, r.inputs)
        for r in conn.execute(
            text(
                "select source, prompt, ideal_answer, rubric, inputs "
                "from questions where module_id = :m"
            ),
            {"m": module_id},
        )
    }


def revised_sources(before: dict[str, tuple], questions: list[dict]) -> list[str]:
    """Sources whose grading-relevant fields changed vs the DB snapshot. PURE.

    Compares (prompt, ideal_answer, rubric, inputs) — inputs feed the graded
    prompt's [INPUTS] block, so an inputs revision also invalidates the cache.
    """
    return sorted(
        q["source"]
        for q in questions
        if q["source"] in before
        and before[q["source"]]
        != (q["prompt"], q["ideal_answer"], q["rubric"], q.get("inputs"))
    )


def invalidate_eval_cache(conn, module_id: str, changed_sources: list[str]) -> int:
    """Delete cached LLM grades for revised questions (same transaction)."""
    result = conn.execute(
        text(
            "delete from eval_cache where question_id in ("
            "  select id from questions"
            "  where module_id = :m and source = any(:sources))"
        ),
        {"m": module_id, "sources": changed_sources},
    )
    return result.rowcount or 0


def seed_one(conn, slug: str) -> list[str]:
    cfg, questions, placeholder_rounds = load_and_validate(slug)

    module_id = upsert_module(conn, slug, cfg)

    # Snapshot the grading-relevant columns BEFORE the upsert so we can detect
    # which existing questions were revised (prompt/ideal_answer/rubric/inputs)
    # and kill their cached LLM grades — otherwise students keep getting
    # feedback graded against the pre-revision question.
    before = _existing_eval_fields(conn, module_id)

    upsert_questions(conn, module_id, questions)

    changed = revised_sources(before, questions)
    if changed:
        n = invalidate_eval_cache(conn, module_id, changed)
        print(
            f"[{slug}] revised prompt/ideal_answer/rubric/inputs on {len(changed)} "
            f"question(s) {changed} — deleted {n} stale eval_cache row(s)."
        )

    print(f"[{slug}] seeded (id={module_id}) with {len(questions)} questions.")
    return placeholder_rounds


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
    ap.add_argument(
        "--dry-run",
        action="store_true",
        help="Parse + validate the data files/banks/blueprint only; NO DB "
        "(stops before any connection — DATABASE_URL not needed).",
    )
    args = ap.parse_args()

    # --all walks every data/<slug>.json file
    slugs = discover_data_slugs() if args.all else [args.module]
    if args.all:
        if not slugs:
            raise SystemExit("no data/<slug>.json files found.")
        print(f"{'Validating' if args.dry_run else 'Seeding'} modules: {slugs}")

    if args.dry_run:
        on_placeholder = [slug for slug in slugs if load_and_validate(slug)[2]]
        print(placeholder_summary(on_placeholder, len(slugs)))
        print("dry-run: validation OK — no DB writes.")
        return

    from db import get_engine

    engine = get_engine()
    with engine.begin() as conn:
        on_placeholder = [slug for slug in slugs if seed_one(conn, slug)]
    print(placeholder_summary(on_placeholder, len(slugs)))


if __name__ == "__main__":
    main()
