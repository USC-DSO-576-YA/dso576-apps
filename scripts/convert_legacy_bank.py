#!/usr/bin/env python3
"""ONE-OFF converter: legacy quiz content -> parts-model authoring files.

Rewrites each legacy data/quiz-NN.json (blueprint format) IN PLACE as a
new-format authoring file (data/quiz.schema.json), pulling the legacy content
from its three sources (plan §10.2):

  * data/mcqs-quiz-NN.json      -> one single-`choice`-part question per MCQ
                                   (route "MCQ")
  * round1 markdown bank        -> one single-`text`-part question per item
    (via parsers.parse_round1)     (route "R1"; rubric = the folded rubric)
  * round2 markdown bank        -> one single-`code`-part question per item
    (via parsers.parse_round2)     (route "R2"; extracted inputs kept)

Source resolution mirrors the LEGACY seeder need-driven rules: a per-week
data/banks/<slug>/<round>.md wins; a round the blueprint draws from falls
back to the shared placeholder bank; an unneeded, absent round is skipped.
Draws are derived from the legacy blueprint's slot counts per group
(mcq -> MCQ, short_answer python-coding -> R2, other short_answer -> R1);
legacy `source` ids are preserved (MCQ-*/R1-*/R2-* are schema-reserved for
exactly this converter). Titles are synthesized (first prompt line,
markdown-stripped, <= 60 chars).

MCQ explanations — the fill rule (plan §10.2): per-option rationales come
from the legacy_choice_explanations_snapshot dump (--snapshot-json FILE, an
array of {module_slug, source, choice_explanations, explanation} rows — no DB
connection here); the legacy `explanation` becomes the CORRECT option's
entry; uncovered distractors get the generic stub, so converted files pass
semantic check 4 unmodified. With no snapshot the mcqs file's own
`explanation` field feeds the correct option and every distractor gets the
stub.

Idempotent: a data file already in the new format (a "questions" key) is
skipped. Every converted document is fully validated (schema + semantic
checks) BEFORE it overwrites the legacy file.

Deleted at cutover together with its inputs (parsers.py, data/banks/,
data/mcqs-*.json) — plan §9.

Usage:
  uv run convert_legacy_bank.py --all
  uv run convert_legacy_bank.py --module quiz-01 --snapshot-json snapshot.json
"""

from __future__ import annotations

import argparse
import ast
import json
import os
import re
from pathlib import Path

import seed_questions as sq
from db import REPO
from parsers import parse_round1, parse_round2

DATA_DIR = REPO / "data"
BANKS_DIR = Path(os.environ.get("BANKS_DIR", REPO / "data" / "banks"))

# Same shared placeholder banks the legacy seeder fell back to.
SHARED_PLACEHOLDER_BANKS = {
    "round1": "general/general-sample.md",
    "round2": "whiteboard-coding/whiteboard-coding-sample.md",
}

ROUND2_TOPIC_GROUPS = {"python-coding"}

ROUTE_LABELS = {
    "MCQ": "Multiple choice (legacy bank)",
    "R1": "Short answer (legacy bank)",
    "R2": "Python coding (legacy bank)",
}

DISTRACTOR_STUB = "Not the answer — see the explanation for the correct choice."
CORRECT_STUB = "This is the correct answer."

TITLE_MAX = 60


# ------------------------------------------------------------ title synthesis

def synthesize_title(prompt: str) -> str:
    """First prompt line, markdown-stripped, <= 60 chars (plan §10.2).

    Skips fenced code blocks (a prompt may open with a specimen); strips
    inline markdown (emphasis, backticks, links, heading/quote markers) and
    truncates at a word boundary with an ellipsis."""
    line = ""
    in_fence = False
    for raw in prompt.splitlines():
        s = raw.strip()
        if s.startswith("```"):
            in_fence = not in_fence
            continue
        if in_fence or not s:
            continue
        line = s
        break
    line = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", line)  # links -> text
    line = re.sub(r"[`*_]", "", line)                     # emphasis / code marks
    line = re.sub(r"^[#>\-\s]+", "", line)                # heading/quote/list markers
    line = re.sub(r"\s+", " ", line).strip().rstrip(":")
    if not line:
        return "Question"
    if len(line) > TITLE_MAX:
        cut = line[: TITLE_MAX - 1]
        if " " in cut:
            cut = cut.rsplit(" ", 1)[0]
        line = cut.rstrip(" ,;:.—-") + "…"
    return line


# --------------------------------------------------------------- MCQ fill rule

def fill_explanations(mcq: dict, snapshot_row: dict | None) -> dict[str, str]:
    """Full-coverage per-option explanations for one legacy MCQ (plan §10.2).

    Priority per option: snapshot choice_explanations entry -> (correct option
    only) the legacy explanation (snapshot's, else the mcqs file's) -> stub.
    """
    per_choice = {}
    legacy_explanation = mcq.get("explanation")
    if snapshot_row:
        per_choice = snapshot_row.get("choice_explanations") or {}
        if snapshot_row.get("explanation"):
            legacy_explanation = snapshot_row["explanation"]
    out: dict[str, str] = {}
    for choice in mcq["choices"]:
        cid = choice["id"]
        entry = per_choice.get(cid)
        if isinstance(entry, str) and entry.strip():
            out[cid] = entry
        elif cid == mcq["correct_choice"]:
            out[cid] = legacy_explanation or CORRECT_STUB
        else:
            out[cid] = DISTRACTOR_STUB
    return out


# ------------------------------------------------------------------ conversion

def _route_of_slot(slot: dict) -> str:
    if slot["type"] == "mcq":
        return "MCQ"
    if slot["type"] == "short_answer":
        return "R2" if slot["topic_group"] in ROUND2_TOPIC_GROUPS else "R1"
    raise SystemExit(f"legacy blueprint slot has unknown type {slot['type']!r}: {slot!r}")


def _resolve_round(slug: str, rnd: str, needed: bool) -> Path | None:
    """Legacy need-driven bank resolution: per-week file wins; needed rounds
    fall back to the shared placeholder; unneeded absent rounds are None."""
    per_week = BANKS_DIR / slug / f"{rnd}.md"
    if per_week.exists():
        return per_week
    if not needed:
        return None
    shared = BANKS_DIR / SHARED_PLACEHOLDER_BANKS[rnd]
    if not shared.exists():
        raise SystemExit(
            f"{slug} {rnd}: neither {per_week} nor the shared placeholder {shared} exists."
        )
    print(f"  [{slug}] {rnd}: no per-week bank — converting the shared placeholder {shared.name}")
    return shared


def convert_mcq(mcq: dict, snapshot_row: dict | None) -> dict:
    return {
        "source": mcq["id"],
        "route": "MCQ",
        "title": synthesize_title(mcq["prompt"]),
        "prompt": mcq["prompt"],
        "parts": [
            {
                "id": "a",
                "kind": "choice",
                "options": [{"id": c["id"], "text": c["text"]} for c in mcq["choices"]],
                "key": {
                    "correct": mcq["correct_choice"],
                    "explanations": fill_explanations(mcq, snapshot_row),
                },
            }
        ],
        "rubric": None,
    }


def convert_round1(q) -> dict:
    """R1 bank item -> single text part; model_answer = the ideal answer,
    the folded bank rubric stays the question rubric."""
    return {
        "source": q.source,
        "route": "R1",
        "title": synthesize_title(q.prompt),
        "prompt": q.prompt,
        "parts": [
            {"id": "a", "kind": "text", "key": {"model_answer": q.ideal_answer}}
        ],
        "rubric": q.rubric,
    }


def convert_round2(q, slug: str) -> dict:
    """R2 bank item -> single code part with the extracted inputs snippet
    (dropped with a warning if it does not parse — check 9 would reject it)."""
    part: dict = {"id": "a", "kind": "code"}
    if q.inputs:
        try:
            ast.parse(q.inputs)
            part["inputs"] = q.inputs
        except SyntaxError as e:
            print(
                f"  [{slug}] {q.source}: extracted inputs do not parse "
                f"({type(e).__name__}: {e.msg}) — dropping the inputs cell"
            )
    part["key"] = {"model_answer": q.ideal_answer}
    return {
        "source": q.source,
        "route": "R2",
        "title": synthesize_title(q.prompt),
        "prompt": q.prompt,
        "parts": [part],
        "rubric": q.rubric,
    }


def convert_module(slug: str, snapshot: dict[tuple[str, str], dict]) -> dict | None:
    """Build the new-format document for one legacy module. Returns None when
    the data file is already new-format (idempotency guard)."""
    path = DATA_DIR / f"{slug}.json"
    if not path.exists():
        raise SystemExit(f"{path} not found.")
    legacy = json.loads(path.read_text(encoding="utf-8"))
    if "questions" in legacy:
        print(f"[{slug}] already in the new format — skipping.")
        return None
    if "blueprint" not in legacy:
        raise SystemExit(f"{path.name}: neither a legacy blueprint file nor a new-format file.")

    quiz_number = legacy["quiz_number"]
    slot_counts: dict[str, int] = {}
    for slot in legacy["blueprint"]:
        route = _route_of_slot(slot)
        slot_counts[route] = slot_counts.get(route, 0) + 1

    questions: list[dict] = []

    # MCQs
    mcqs_path = DATA_DIR / f"mcqs-{slug}.json"
    if mcqs_path.exists():
        for mcq in json.loads(mcqs_path.read_text(encoding="utf-8")):
            questions.append(convert_mcq(mcq, snapshot.get((slug, mcq["id"]))))
    elif slot_counts.get("MCQ"):
        raise SystemExit(f"{slug}: blueprint has mcq slots but {mcqs_path.name} does not exist.")

    # Round banks (legacy need-driven resolution)
    r1_path = _resolve_round(slug, "round1", needed=bool(slot_counts.get("R1")))
    if r1_path:
        questions.extend(convert_round1(q) for q in parse_round1(r1_path))
    r2_path = _resolve_round(slug, "round2", needed=bool(slot_counts.get("R2")))
    if r2_path:
        questions.extend(convert_round2(q, slug) for q in parse_round2(r2_path))

    routes_present = {q["route"] for q in questions}
    for route, count in sorted(slot_counts.items()):
        if count and route not in routes_present:
            raise SystemExit(
                f"{slug}: blueprint draws {count} from {route} but no {route} "
                f"content was found."
            )

    draws = [
        {"route": route, "count": slot_counts.get(route, 0)}
        for route in ("MCQ", "R1", "R2")
        if route in routes_present
    ]
    doc = {
        "slug": slug,
        "quiz_number": quiz_number,
        "label": legacy["label"],
        "description": legacy.get("description") or legacy["label"],
        "draws": draws,
        "route_labels": {r: ROUTE_LABELS[r] for r in sorted(routes_present)},
        "questions": questions,
    }
    return doc


def load_snapshot(path: str | None) -> dict[tuple[str, str], dict]:
    """Load the legacy_choice_explanations_snapshot dump, keyed by
    (module_slug, source). Absent/empty is fine — the fill rule then uses the
    mcqs files' own explanations plus the stub."""
    if not path:
        return {}
    p = Path(path)
    if not p.exists():
        raise SystemExit(f"--snapshot-json {p} not found.")
    rows = json.loads(p.read_text(encoding="utf-8"))
    return {(r["module_slug"], r["source"]): r for r in rows}


def run(slug: str, snapshot: dict[tuple[str, str], dict]) -> bool:
    """Convert + validate + write one module. Returns True when written."""
    doc = convert_module(slug, snapshot)
    if doc is None:
        return False
    fname = f"{slug}.json"
    # Full new-seeder validation BEFORE overwriting the legacy file.
    sq.validate_schema(doc, fname)
    errors, warnings = sq.semantic_checks(doc, fname)
    for w in warnings:
        print(f"  {w}")
    if errors:
        for e in errors:
            print(f"  {e}")
        raise SystemExit(f"{fname}: converted document FAILED validation — file NOT written.")
    path = DATA_DIR / fname
    path.write_text(json.dumps(doc, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    counts = {r: sum(1 for q in doc["questions"] if q["route"] == r) for r in doc["route_labels"]}
    print(
        f"[{slug}] converted: {len(doc['questions'])} questions "
        f"({', '.join(f'{r}={n}' for r, n in sorted(counts.items()))}), "
        f"draws={doc['draws']} -> {path.name}"
    )
    return True


def discover_legacy_slugs() -> list[str]:
    """Every data/<slug>.json still in the legacy blueprint format."""
    slugs = []
    for p in sorted(DATA_DIR.glob("*.json")):
        if p.name.startswith(("mcqs-", "_")):
            continue
        try:
            doc = json.loads(p.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            continue
        if isinstance(doc, dict) and "blueprint" in doc and "questions" not in doc:
            slugs.append(p.stem)
    return slugs


def main() -> None:
    ap = argparse.ArgumentParser(
        description="Convert legacy quiz data files to the parts-model authoring format."
    )
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--module", help="Slug of one module to convert (e.g. quiz-01).")
    g.add_argument("--all", action="store_true", help="Convert every legacy data file.")
    ap.add_argument(
        "--snapshot-json",
        help="Path to a JSON dump of legacy_choice_explanations_snapshot "
        "(array of {module_slug, source, choice_explanations, explanation}). "
        "Optional — without it the mcqs files' own explanations feed the fill rule.",
    )
    args = ap.parse_args()

    snapshot = load_snapshot(args.snapshot_json)
    if args.all:
        slugs = discover_legacy_slugs()
        if not slugs:
            print("no legacy-format data files found — nothing to convert.")
            return
        print(f"Converting modules: {slugs}")
    else:
        slugs = [args.module]

    written = [slug for slug in slugs if run(slug, snapshot)]
    print(f"converted {len(written)}/{len(slugs)} module file(s).")
    if written:
        print("verify with: uv run seed_questions.py --dry-run --all")


if __name__ == "__main__":
    main()
