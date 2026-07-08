"""Pure-function tests for seed_questions: the dry-run validation path
(load_module_config + load_questions via load_and_validate) and the
eval-cache revision detection. NO DB — data files live in tmp_path.

Run: uv run pytest test_seed_questions.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

import seed_questions as sq  # noqa: E402


def _mcq(**overrides) -> dict:
    base = {
        "id": "MCQ-01",
        "type": "mcq",
        "topic_group": "mcq-debug",
        "difficulty": 2,
        "prompt": "What prints?",
        "choices": [{"id": "a", "text": "1"}, {"id": "b", "text": "2"}],
        "correct_choice": "b",
    }
    base.update(overrides)
    return base


def _write_module(data_dir: Path, mcqs: list[dict], **cfg_overrides) -> None:
    """An all-MCQ module 't' (round1/round2 disabled — no banks needed)."""
    cfg = {
        "label": "Test module",
        "quiz_number": 1,
        "sources": {"round1": None, "round2": None, "mcqs": "mcqs-t.json"},
        "blueprint": [
            {"slot": 1, "type": "mcq", "topic_group": "mcq-debug", "difficulty": 2}
        ],
    }
    cfg.update(cfg_overrides)
    (data_dir / "t.json").write_text(json.dumps(cfg), encoding="utf-8")
    (data_dir / "mcqs-t.json").write_text(json.dumps(mcqs), encoding="utf-8")


@pytest.fixture
def data_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setattr(sq, "DATA_DIR", tmp_path)
    return tmp_path


def test_valid_module_passes(data_dir: Path) -> None:
    _write_module(data_dir, [_mcq(), _mcq(id="MCQ-02")])
    cfg, questions = sq.load_and_validate("t")
    assert cfg["quiz_number"] == 1
    assert [q["source"] for q in questions] == ["MCQ-01", "MCQ-02"]


def test_duplicate_choice_ids_fail(data_dir: Path) -> None:
    _write_module(
        data_dir,
        [_mcq(choices=[{"id": "a", "text": "1"}, {"id": "a", "text": "2"}],
              correct_choice="a")],
    )
    with pytest.raises(SystemExit, match="duplicate choice id"):
        sq.load_and_validate("t")


def test_empty_choice_id_fails(data_dir: Path) -> None:
    _write_module(
        data_dir,
        [_mcq(choices=[{"id": " ", "text": "1"}, {"id": "b", "text": "2"}])],
    )
    with pytest.raises(SystemExit, match="missing/empty id"):
        sq.load_and_validate("t")


def test_empty_choice_text_fails(data_dir: Path) -> None:
    _write_module(
        data_dir,
        [_mcq(choices=[{"id": "a", "text": ""}, {"id": "b", "text": "2"}])],
    )
    with pytest.raises(SystemExit, match="missing/empty text"):
        sq.load_and_validate("t")


@pytest.mark.parametrize("difficulty", [0, 5, "2"])
def test_difficulty_out_of_range_fails(data_dir: Path, difficulty) -> None:
    _write_module(data_dir, [_mcq(difficulty=difficulty)])
    with pytest.raises(SystemExit, match="difficulty must be"):
        sq.load_and_validate("t")


@pytest.mark.parametrize("quiz_number", [0, 14, None, "1"])
def test_quiz_number_out_of_range_fails(data_dir: Path, quiz_number) -> None:
    _write_module(data_dir, [_mcq()], quiz_number=quiz_number)
    with pytest.raises(SystemExit, match="quiz_number must be"):
        sq.load_and_validate("t")


def test_revised_sources_includes_inputs() -> None:
    # (prompt, ideal_answer, rubric, inputs) — a change to ANY field, including
    # inputs (the graded prompt's [INPUTS] block), invalidates the eval cache.
    before = {
        "R2-Q1": ("Explain.", "ideal", "rubric", "data = [1, 2]"),
        "R2-Q2": ("Fix it.", "ideal2", "rubric2", None),
    }
    unchanged = [
        {"source": "R2-Q1", "prompt": "Explain.", "ideal_answer": "ideal",
         "rubric": "rubric", "inputs": "data = [1, 2]"},
        {"source": "R2-Q2", "prompt": "Fix it.", "ideal_answer": "ideal2",
         "rubric": "rubric2", "inputs": None},
        {"source": "NEW-Q", "prompt": "New.", "ideal_answer": None,
         "rubric": None, "inputs": None},  # new question: nothing to invalidate
    ]
    assert sq.revised_sources(before, unchanged) == []

    inputs_changed = [dict(unchanged[0], inputs="data = [1, 2, 3]")]
    assert sq.revised_sources(before, inputs_changed) == ["R2-Q1"]

    rubric_changed = [dict(unchanged[1], rubric="stricter rubric")]
    assert sq.revised_sources(before, rubric_changed) == ["R2-Q2"]
