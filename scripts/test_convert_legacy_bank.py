"""Tests for the one-off legacy converter: round-trip (legacy fixture ->
new format -> passes the new seeder's validation), the MCQ explanation fill
rule, title synthesis, draws derivation, and the idempotency guard.
NO DB — data/banks live in tmp_path.

Run: uv run pytest test_convert_legacy_bank.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

import convert_legacy_bank as cvt  # noqa: E402
import seed_questions as sq  # noqa: E402


# A minimal-but-valid legacy round1 bank (two questions, avoiding the
# single-question variety warning noise).
ROUND1_MD = """\
## Q1. Lists
**Question.** What is a list?
**Ideal answer.** An ordered, mutable sequence.
**Rubric.** Mentions ordered and mutable.
**Difficulty:** easy
**Topic:** Python core — data structures

## Q2. Dicts
**Question.** What is a dict?
**Ideal answer.** A mapping from keys to values.
**Rubric.** Mentions keys and values.
**Difficulty:** easy
**Topic:** Python core — data structures
"""

ROUND2_MD = """\
## Problem 1 — Reverse
**Difficulty:** easy
**Topic:** Strings · **Industry:** none

### Problem
Reverse a string.

**Sample input:** `["ab"]`

### Ideal answer
Use slicing: s[::-1].

### Rubric
Uses slicing or reversed().

## Problem 2 — Upper
**Difficulty:** easy
**Topic:** Strings · **Industry:** none

### Problem
Uppercase a string.

**Sample input:** `["ab"]`

### Ideal answer
Use s.upper().

### Rubric
Uses upper().
"""


def _mcq(id: str, explanation: str | None = "Because b doubles.") -> dict:
    m = {
        "id": id,
        "type": "mcq",
        "topic_group": "mcq-predict-output",
        "difficulty": 2,
        "prompt": "What does **this** print?\n\n```python\nprint(2 * 2)\n```",
        "choices": [
            {"id": "a", "text": "2"},
            {"id": "b", "text": "4"},
            {"id": "c", "text": "22"},
        ],
        "correct_choice": "b",
    }
    if explanation is not None:
        m["explanation"] = explanation
    return m


LEGACY_CFG = {
    "label": "Quiz 1 — Test",
    "quiz_number": 1,
    "description": "Legacy scope description.",
    "blueprint": [
        {"slot": 1, "type": "mcq", "topic_group": "mcq-predict-output", "difficulty": 2},
        {"slot": 2, "type": "mcq", "topic_group": "mcq-debug", "difficulty": 2},
        {"slot": 3, "type": "short_answer", "topic_group": "python-core", "difficulty": 2},
        {"slot": 4, "type": "short_answer", "topic_group": "python-coding", "difficulty": 2},
    ],
}


@pytest.fixture
def dirs(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> tuple[Path, Path]:
    data = tmp_path / "data"
    banks = tmp_path / "banks"
    data.mkdir()
    (banks / "quiz-01").mkdir(parents=True)
    monkeypatch.setattr(cvt, "DATA_DIR", data)
    monkeypatch.setattr(cvt, "BANKS_DIR", banks)
    monkeypatch.setattr(sq, "DATA_DIR", data)
    return data, banks


def _write_legacy(data: Path, banks: Path, per_week: bool = True) -> None:
    (data / "quiz-01.json").write_text(json.dumps(LEGACY_CFG), encoding="utf-8")
    (data / "mcqs-quiz-01.json").write_text(
        json.dumps([_mcq("MCQ-01"), _mcq("MCQ-02")]), encoding="utf-8"
    )
    where = banks / "quiz-01" if per_week else banks / "shared"
    if per_week:
        (banks / "quiz-01" / "round1.md").write_text(ROUND1_MD, encoding="utf-8")
        (banks / "quiz-01" / "round2.md").write_text(ROUND2_MD, encoding="utf-8")
    else:
        for rel, content in (
            (cvt.SHARED_PLACEHOLDER_BANKS["round1"], ROUND1_MD),
            (cvt.SHARED_PLACEHOLDER_BANKS["round2"], ROUND2_MD),
        ):
            p = banks / rel
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text(content, encoding="utf-8")
    assert where  # silence lint


# ------------------------------------------------------------------ round-trip

def test_round_trip_passes_new_seeder_validation(dirs, capsys) -> None:
    data, banks = dirs
    _write_legacy(data, banks)
    assert cvt.run("quiz-01", snapshot={}) is True

    doc = json.loads((data / "quiz-01.json").read_text(encoding="utf-8"))
    assert doc["slug"] == "quiz-01" and doc["quiz_number"] == 1
    assert doc["label"] == "Quiz 1 — Test"
    assert doc["draws"] == [
        {"route": "MCQ", "count": 2},
        {"route": "R1", "count": 1},
        {"route": "R2", "count": 1},
    ]
    assert set(doc["route_labels"]) == {"MCQ", "R1", "R2"}
    sources = [q["source"] for q in doc["questions"]]
    assert sources == ["MCQ-01", "MCQ-02", "R1-Q1", "R1-Q2", "R2-Q1", "R2-Q2"]

    # The written file passes the new seeder's FULL validation path.
    _, rows = sq.load_and_validate("quiz-01")
    assert len(rows) == 6
    out = capsys.readouterr().out
    assert "validation OK" in out


def test_converted_shapes(dirs) -> None:
    data, banks = dirs
    _write_legacy(data, banks)
    cvt.run("quiz-01", snapshot={})
    doc = json.loads((data / "quiz-01.json").read_text(encoding="utf-8"))
    by_source = {q["source"]: q for q in doc["questions"]}

    mcq = by_source["MCQ-01"]
    assert mcq["route"] == "MCQ" and mcq["rubric"] is None
    (part,) = mcq["parts"]
    assert part["kind"] == "choice" and part["id"] == "a"
    assert part["key"]["correct"] == "b"

    r1 = by_source["R1-Q1"]
    assert r1["route"] == "R1"
    (part,) = r1["parts"]
    assert part == {
        "id": "a", "kind": "text",
        "key": {"model_answer": "An ordered, mutable sequence."},
    }
    assert r1["rubric"] == "Mentions ordered and mutable."

    r2 = by_source["R2-Q1"]
    assert r2["route"] == "R2"
    (part,) = r2["parts"]
    assert part["kind"] == "code"
    assert part["key"]["model_answer"] == "Use slicing: s[::-1]."
    assert "inputs" in part  # extracted, parseable snippet kept


def test_idempotency_guard_skips_new_format(dirs, capsys) -> None:
    data, banks = dirs
    _write_legacy(data, banks)
    assert cvt.run("quiz-01", snapshot={}) is True
    first = (data / "quiz-01.json").read_text(encoding="utf-8")
    assert cvt.run("quiz-01", snapshot={}) is False
    assert (data / "quiz-01.json").read_text(encoding="utf-8") == first
    assert "already in the new format — skipping" in capsys.readouterr().out


def test_shared_placeholder_fallback(dirs, capsys) -> None:
    data, banks = dirs
    _write_legacy(data, banks, per_week=False)
    assert cvt.run("quiz-01", snapshot={}) is True
    out = capsys.readouterr().out
    assert "no per-week bank — converting the shared placeholder" in out
    doc = json.loads((data / "quiz-01.json").read_text(encoding="utf-8"))
    assert {q["route"] for q in doc["questions"]} == {"MCQ", "R1", "R2"}


def test_unneeded_absent_round_is_skipped(dirs) -> None:
    """A blueprint with no python-coding slots and no per-week round2 file
    converts without an R2 route (mirrors the legacy need-driven seeder)."""
    data, banks = dirs
    cfg = dict(LEGACY_CFG, blueprint=[s for s in LEGACY_CFG["blueprint"]
                                      if s["topic_group"] != "python-coding"])
    (data / "quiz-01.json").write_text(json.dumps(cfg), encoding="utf-8")
    (data / "mcqs-quiz-01.json").write_text(
        json.dumps([_mcq("MCQ-01"), _mcq("MCQ-02")]), encoding="utf-8"
    )
    (banks / "quiz-01" / "round1.md").write_text(ROUND1_MD, encoding="utf-8")
    assert cvt.run("quiz-01", snapshot={}) is True
    doc = json.loads((data / "quiz-01.json").read_text(encoding="utf-8"))
    assert {q["route"] for q in doc["questions"]} == {"MCQ", "R1"}
    assert doc["draws"] == [{"route": "MCQ", "count": 2}, {"route": "R1", "count": 1}]


# ------------------------------------------------------------------- fill rule

def test_fill_rule_file_explanation_only() -> None:
    """No snapshot: legacy explanation -> correct option; distractors get the
    generic stub (plan §10.2)."""
    out = cvt.fill_explanations(_mcq("MCQ-01"), None)
    assert out == {
        "a": cvt.DISTRACTOR_STUB,
        "b": "Because b doubles.",
        "c": cvt.DISTRACTOR_STUB,
    }


def test_fill_rule_snapshot_choice_explanations_win() -> None:
    snap = {
        "module_slug": "quiz-01",
        "source": "MCQ-01",
        "choice_explanations": {"a": "a is half.", "c": "c concatenates."},
        "explanation": "Snapshot explanation.",
    }
    out = cvt.fill_explanations(_mcq("MCQ-01"), snap)
    assert out == {
        "a": "a is half.",
        "b": "Snapshot explanation.",  # correct option <- legacy explanation
        "c": "c concatenates.",
    }


def test_fill_rule_no_explanation_anywhere() -> None:
    out = cvt.fill_explanations(_mcq("MCQ-01", explanation=None), None)
    assert out["b"] == cvt.CORRECT_STUB
    assert out["a"] == cvt.DISTRACTOR_STUB


def test_fill_rule_snapshot_covers_correct_option_directly() -> None:
    snap = {
        "module_slug": "quiz-01",
        "source": "MCQ-01",
        "choice_explanations": {"b": "Exact: 2 * 2 is 4."},
        "explanation": None,
    }
    out = cvt.fill_explanations(_mcq("MCQ-01"), snap)
    assert out["b"] == "Exact: 2 * 2 is 4."


def test_snapshot_rows_are_keyed_per_module(dirs) -> None:
    data, banks = dirs
    _write_legacy(data, banks)
    snapshot = cvt.load_snapshot(None)
    assert snapshot == {}
    snap_path = data / "snap.json"
    snap_path.write_text(
        json.dumps([
            {"module_slug": "quiz-01", "source": "MCQ-01",
             "choice_explanations": {"a": "from snapshot"}, "explanation": None},
            {"module_slug": "quiz-09", "source": "MCQ-01",
             "choice_explanations": {"a": "other module"}, "explanation": None},
        ]),
        encoding="utf-8",
    )
    snapshot = cvt.load_snapshot(str(snap_path))
    cvt.run("quiz-01", snapshot=snapshot)
    doc = json.loads((data / "quiz-01.json").read_text(encoding="utf-8"))
    mcq = next(q for q in doc["questions"] if q["source"] == "MCQ-01")
    assert mcq["parts"][0]["key"]["explanations"]["a"] == "from snapshot"


# -------------------------------------------------------------- title synthesis

def test_title_first_line_markdown_stripped() -> None:
    assert cvt.synthesize_title("What does **this** print?\n\n```python\nx\n```") == (
        "What does this print?"
    )
    assert cvt.synthesize_title("> Quoted `code` line:\nrest") == "Quoted code line"


def test_title_skips_leading_fenced_block() -> None:
    assert cvt.synthesize_title("```python\nx = 1\n```\nGive the value.") == "Give the value."


def test_title_truncates_at_word_boundary_to_60() -> None:
    long = "This is a very long first line that keeps going and going and going on"
    t = cvt.synthesize_title(long)
    assert len(t) <= 60
    assert t.endswith("…")
    assert " going…" in t or t.endswith("going…")


def test_title_empty_prompt_falls_back() -> None:
    assert cvt.synthesize_title("```text\nonly a fence\n```") == "Question"
