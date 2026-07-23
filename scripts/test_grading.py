"""Tests for grading.py — the Python mirror of web/src/lib/quiz/parts.ts
grading semantics (normalization, Accept matching, per-kind grading, the
instructor-surface part stats). The seeder's re-grade path rides on these.

Run: uv run pytest test_grading.py
"""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

from grading import (  # noqa: E402
    canonical_accept,
    grade_part,
    grade_parts,
    item_part_stats,
    matches_accept,
    normalize_cell_answer,
)


# ------------------------------------------------------------- normalization

@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("  10  ", "10"),
        ("combine  3   6", "combine 3 6"),
        ("`int`", "int"),
        ("` int `", "int"),
        ("`a` `b`", "a` `b"),  # only ONE surrounding pair is stripped
        ("``", ""),
        ("'abc'", "'abc'"),  # quotes preserved
        ("True", "True"),  # case preserved
    ],
)
def test_normalize_cell_answer(raw: str, expected: str) -> None:
    assert normalize_cell_answer(raw) == expected


# ------------------------------------------------------------ accept matching

def test_strict_default_is_case_sensitive_and_quote_preserving() -> None:
    assert matches_accept("abc", "abc")
    assert not matches_accept("'abc'", "abc")  # 'abc' != abc
    assert not matches_accept("true", "True")  # True != true
    assert not matches_accept("none", "None")
    assert not matches_accept("6.0", "6")  # int vs float stays distinct


def test_backticks_are_stripped_on_both_sides() -> None:
    assert matches_accept("`int`", "int")
    assert matches_accept("int", "`int`")


def test_whitespace_collapse() -> None:
    assert matches_accept("  combine  3  6 ", "combine 3 6")


def test_list_alternates() -> None:
    assert matches_accept("4.50", ["4.5", "4.50"])
    assert matches_accept("4.5", ["4.5", "4.50"])
    assert not matches_accept("4.500", ["4.5", "4.50"])


def test_ci_opt_in() -> None:
    accept = {"equals": ["True"], "ci": True}
    assert matches_accept("true", accept)
    assert not matches_accept("true", {"equals": ["True"]})


def test_strip_quotes_opt_in() -> None:
    accept = {"equals": ["filled"], "strip_quotes": True}
    assert matches_accept("filled", accept)
    assert matches_accept("'filled'", accept)
    assert matches_accept('"filled"', accept)
    assert not matches_accept("'filled\"", accept)  # mismatched pair stays


def test_empty_answer_never_matches() -> None:
    assert not matches_accept("", "x")
    assert not matches_accept("   ", "x")
    assert not matches_accept("``", "x")


def test_canonical_accept_is_first_alternate() -> None:
    assert canonical_accept("10") == "10"
    assert canonical_accept(["4.5", "4.50"]) == "4.5"
    assert canonical_accept({"equals": ["filled"], "strip_quotes": True}) == "filled"


# ----------------------------------------------------------------- grade_part

CHOICE_KEY = {"kind": "choice", "correct": "opt_b", "explanations": {"opt_a": "x", "opt_b": "y"}}


def test_grade_choice() -> None:
    assert grade_part("choice", "opt_b", CHOICE_KEY) == {"correct": True}
    assert grade_part("choice", "opt_a", CHOICE_KEY) == {"correct": False}
    assert grade_part("choice", None, CHOICE_KEY) == {"correct": False}


def test_grade_multi_select_set_equality() -> None:
    key = {"kind": "multi_select", "correct": ["i1", "i2"], "explanations": {}}
    assert grade_part("multi_select", ["i2", "i1"], key)["correct"] is True
    assert grade_part("multi_select", ["i1"], key)["correct"] is False  # missing pick
    assert grade_part("multi_select", ["i1", "i2", "i3"], key)["correct"] is False  # extra
    assert grade_part("multi_select", None, key)["correct"] is False
    assert grade_part("multi_select", [], key)["correct"] is False


def test_grade_cells_per_cell_and_missing_incorrect() -> None:
    key = {"kind": "table", "blanks": {"a": "10", "b": ["4.5", "4.50"]}}
    g = grade_part("table", {"a": "10", "b": "4.50"}, key)
    assert g == {"correct": True, "cells": {"a": True, "b": True}}
    g = grade_part("table", {"a": "10"}, key)  # empty-cell convention: b omitted
    assert g == {"correct": False, "cells": {"a": True, "b": False}}
    g = grade_part("blanks", None, {"kind": "blanks", "blanks": {"a": "x"}})
    assert g == {"correct": False, "cells": {"a": False}}


def test_grade_part_rejects_open_kinds() -> None:
    with pytest.raises(ValueError, match="not auto-graded"):
        grade_part("text", "hi", {})


# ---------------------------------------------------------------- grade_parts

HYBRID_PARTS = [
    {"id": "a", "kind": "choice",
     "options": [{"id": "o1", "text": "1"}, {"id": "o2", "text": "2"}]},
    {"id": "b", "kind": "table", "columns": [{"header": "h"}],
     "rows": [[{"blank": "v"}]]},
    {"id": "c", "kind": "text"},
]
HYBRID_KEY = {
    "parts": {
        "a": {"kind": "choice", "correct": "o1", "explanations": {"o1": "x", "o2": "y"}},
        "b": {"kind": "table", "blanks": {"v": "10"}},
        "c": {"kind": "text", "model_answer": "m"},
    }
}


def test_grade_parts_hybrid_and_is_correct() -> None:
    pc, ic = grade_parts(HYBRID_PARTS, HYBRID_KEY, {"a": "o1", "b": {"v": "10"}, "c": "essay"})
    assert set(pc) == {"a", "b"}  # open part never graded here
    assert ic is True
    pc, ic = grade_parts(HYBRID_PARTS, HYBRID_KEY, {"a": "o2", "b": {"v": "10"}})
    assert ic is False and pc["a"]["correct"] is False


def test_grade_parts_open_only_is_none() -> None:
    parts = [{"id": "c", "kind": "text"}]
    key = {"parts": {"c": {"kind": "text", "model_answer": "m"}}}
    pc, ic = grade_parts(parts, key, {"c": "essay"})
    assert pc == {} and ic is None


def test_grade_parts_no_answers() -> None:
    pc, ic = grade_parts(HYBRID_PARTS, HYBRID_KEY, None)
    assert ic is False
    assert pc["a"] == {"correct": False}
    assert pc["b"] == {"correct": False, "cells": {"v": False}}


# ------------------------------------------------------------ item_part_stats

def test_item_part_stats_counts() -> None:
    answers = {"a": "o1", "b": {"v": "10"}, "c": "x" * 45}
    part_correct = {"a": {"correct": True}, "b": {"correct": False, "cells": {"v": False}}}
    stats = item_part_stats(HYBRID_PARTS, answers, part_correct)
    assert stats == {
        "auto_parts_correct": 1,
        "auto_parts_total": 2,
        "open_parts_answered": 1,
        "open_parts_total": 1,
    }


def test_item_part_stats_open_gate_uses_min_chars() -> None:
    parts = [{"id": "c", "kind": "text", "min_chars": 5}]
    assert item_part_stats(parts, {"c": "1234"}, {})["open_parts_answered"] == 0
    assert item_part_stats(parts, {"c": "12345"}, {})["open_parts_answered"] == 1


def test_item_part_stats_empty_item() -> None:
    stats = item_part_stats(HYBRID_PARTS, None, None)
    assert stats == {
        "auto_parts_correct": 0,
        "auto_parts_total": 2,
        "open_parts_answered": 0,
        "open_parts_total": 1,
    }
