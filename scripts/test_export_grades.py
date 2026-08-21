"""Fixture tests for the parts-model grade exports (export_grades.py):
the pure row builder — responses.csv columns and the summary's
auto_parts_correct / auto_parts_total (+ open-part answered counts) that
replace the old mcq_pct. NO DB.

Run: uv run pytest test_export_grades.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import export_grades as eg  # noqa: E402


META = {
    "handle": "S-K4M7X2", "code": "ABCDEFGHJKMN",
    "section": "mon_wed", "slug": "quiz-01", "label": "Quiz 1 — Test",
    "quiz_number": 1, "committed": 2, "committed_homework": 2,
    "required": 5,  # the EFFECTIVE homework target R (see effective_required)
}


def _auto_item() -> dict:
    return {
        "order_index": 0,
        "is_homework": True,
        "route": "MCQ",
        "title": "Aliasing",
        "prompt": "What prints?",
        "parts": [{"id": "a", "kind": "choice",
                   "options": [{"id": "x", "text": "3"}, {"id": "y", "text": "4"}]}],
        "answers": {"a": "y"},
        "part_correct": {"a": {"correct": True}},
        "is_correct": True,
        "ai_evaluation": None,
        "ai_model": None,
        "answer_key": {"parts": {"a": {"kind": "choice", "correct": "y",
                                       "explanations": {"x": "n", "y": "y"}}}},
        "rubric": None,
    }


def _hybrid_item() -> dict:
    return {
        "order_index": 1,
        "is_homework": True,
        "route": "A",
        "title": "Trace and justify",
        "prompt": "Trace it.",
        "parts": [
            {"id": "t", "kind": "table", "columns": [{"header": "V"}],
             "rows": [[{"blank": "v"}]]},
            {"id": "j", "kind": "text", "min_chars": 5},
        ],
        "answers": {"t": {"v": "10"}, "j": "Because it is inclusive."},
        "part_correct": {"t": {"correct": False, "cells": {"v": False}}},
        "is_correct": False,
        "ai_evaluation": {"feedback_markdown": "Close."},
        "ai_model": "test-model",
        "answer_key": {"parts": {"t": {"kind": "table", "blanks": {"v": "11"}},
                                 "j": {"kind": "text", "model_answer": "m"}}},
        "rubric": "Grade (j) against (t).",
    }


def test_build_rows_response_columns() -> None:
    resp_rows, summary = eg.build_rows("quiz-01", META, [_auto_item(), _hybrid_item()])
    assert len(resp_rows) == 2
    assert [set(r) for r in resp_rows] == [set(eg.RESP_COLS)] * 2

    auto = resp_rows[0]
    assert auto["handle"] == "S-K4M7X2"
    assert "student_name" not in auto and "email" not in auto  # de-identified
    assert auto["route"] == "MCQ" and auto["title"] == "Aliasing"
    assert auto["auto_parts_correct"] == 1 and auto["auto_parts_total"] == 1
    assert auto["open_parts_total"] == 0 and auto["open_parts_answered"] == 0
    assert auto["is_correct"] is True
    assert json.loads(auto["answers"]) == {"a": "y"}
    assert json.loads(auto["part_correct"]) == {"a": {"correct": True}}
    assert json.loads(auto["answer_key"])["parts"]["a"]["correct"] == "y"
    assert auto["ai_feedback"] == "" and auto["rubric"] == ""

    hybrid = resp_rows[1]
    assert hybrid["auto_parts_correct"] == 0 and hybrid["auto_parts_total"] == 1
    assert hybrid["open_parts_answered"] == 1 and hybrid["open_parts_total"] == 1
    assert hybrid["is_correct"] is False
    assert hybrid["ai_feedback"] == "Close." and hybrid["ai_model"] == "test-model"
    assert hybrid["rubric"] == "Grade (j) against (t)."


def test_build_rows_summary_replaces_mcq_pct() -> None:
    _, summary = eg.build_rows("quiz-01", META, [_auto_item(), _hybrid_item()])
    assert set(summary) == set(eg.SUMMARY_COLS)
    assert "mcq_pct" not in summary and "mcq_correct" not in summary
    assert summary["auto_parts_correct"] == 1
    assert summary["auto_parts_total"] == 2
    assert summary["open_parts_answered"] == 1
    assert summary["open_parts_total"] == 1
    assert summary["committed_homework"] == 2 and summary["required"] == 5


def test_summary_required_reflects_sample_settings() -> None:
    """`required` in summary.csv is the effective R from the shared reader
    (202616 sample-quiz semantics), not the raw seed required_count."""
    from pull_responses import effective_required

    # expected_samples > 1: S=2 per sample × E=6, pool 20 → R = 12
    meta = {**META, "required": effective_required(2, None, 6, 20)}
    _, summary = eg.build_rows("quiz-01", meta, [_auto_item()])
    assert summary["required"] == 12

    # admin override: seed S=12 overridden to 2 → same R = 12
    meta = {**META, "required": effective_required(12, 2, 6, 20)}
    _, summary = eg.build_rows("quiz-01", meta, [_auto_item()])
    assert summary["required"] == 12

    # legacy module (E=1, no override): output unchanged, R = required_count
    meta = {**META, "required": effective_required(5, None, 1, 20)}
    _, summary = eg.build_rows("quiz-01", meta, [_auto_item()])
    assert summary["required"] == 5


def test_build_rows_null_is_correct_blank_cell() -> None:
    item = _auto_item()
    item["is_correct"] = None
    resp_rows, _ = eg.build_rows("quiz-01", META, [item])
    assert resp_rows[0]["is_correct"] == ""


def test_build_rows_open_answered_gate_uses_min_chars() -> None:
    item = _hybrid_item()
    item["answers"]["j"] = "1234"  # under the part's min_chars 5
    _, summary = eg.build_rows("quiz-01", META, [item])
    assert summary["open_parts_answered"] == 0


def test_build_rows_jsonb_strings_normalized() -> None:
    item = _hybrid_item()
    item["parts"] = json.dumps(item["parts"])
    item["answers"] = json.dumps(item["answers"])
    item["part_correct"] = json.dumps(item["part_correct"])
    item["answer_key"] = json.dumps(item["answer_key"])
    resp_rows, summary = eg.build_rows("quiz-01", META, [item])
    assert summary["auto_parts_total"] == 1
    assert json.loads(resp_rows[0]["answers"])["t"] == {"v": "10"}


# ------------------------------------------------------- --out (output root)

def test_out_root_redirects_module_export(monkeypatch, capsys, tmp_path) -> None:
    """--out moves the <root>/<slug>/ export to a protected folder; it shares
    pull_responses.resolve_out_root, so the two CLIs cannot drift apart."""
    import pull_responses as pr

    def _boom():  # pragma: no cover - called only on regression
        raise AssertionError("dry run must not touch the DB")

    monkeypatch.setattr(eg, "get_engine", _boom)
    out = tmp_path / "protected"
    monkeypatch.setattr(
        sys, "argv",
        ["export_grades.py", "--module", "quiz-01", "--out", str(out), "--dry-run"],
    )
    eg.main()
    printed = capsys.readouterr().out
    assert "dry run" in printed
    assert f"{out}/<slug>/responses.csv" in printed
    assert not out.exists()  # zero file writes

    # No --out: the historical scripts/out/ destination.
    monkeypatch.setattr(
        sys, "argv", ["export_grades.py", "--all", "--dry-run"]
    )
    eg.main()
    assert str(pr.DEFAULT_OUT) in capsys.readouterr().out
