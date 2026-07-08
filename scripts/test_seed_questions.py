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


@pytest.fixture
def banks_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    d = tmp_path / "banks"
    d.mkdir()
    monkeypatch.setattr(sq, "BANKS_DIR", d)
    return d


def _touch_bank(banks_dir: Path, rel: str, content: str = "stub") -> Path:
    p = banks_dir / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(content, encoding="utf-8")
    return p


def _touch_shared_placeholders(banks_dir: Path) -> None:
    for rel in sq.SHARED_PLACEHOLDER_BANKS.values():
        _touch_bank(banks_dir, rel)


# A minimal-but-valid round1 bank (one python-core easy question).
ROUND1_MD = """\
## Q1. Lists
**Question.** What is a list?
**Ideal answer.** An ordered, mutable sequence.
**Rubric.** Mentions ordered and mutable.
**Difficulty:** easy
**Topic:** Python core — data structures
"""

# A minimal-but-valid round2 bank (one python-coding easy problem).
ROUND2_MD = """\
## Problem 1 — Reverse
**Difficulty:** easy
**Topic:** Strings · **Industry:** none

### Problem
Reverse a string.

### Ideal answer
Use slicing: s[::-1].

### Rubric
Uses slicing or reversed().
"""


def test_valid_module_passes(data_dir: Path) -> None:
    _write_module(data_dir, [_mcq(), _mcq(id="MCQ-02")])
    cfg, questions, placeholder_rounds = sq.load_and_validate("t")
    assert cfg["quiz_number"] == 1
    assert [q["source"] for q in questions] == ["MCQ-01", "MCQ-02"]
    assert placeholder_rounds == []  # explicit round1/round2: null — no fallback


# ---------------------------------------------------- per-week bank resolution

def test_per_week_bank_wins_over_shared(
    banks_dir: Path, capsys: pytest.CaptureFixture
) -> None:
    _touch_shared_placeholders(banks_dir)
    _touch_bank(banks_dir, "quiz-05/round1.md")
    sources, placeholder_rounds = sq.resolve_sources("quiz-05", {})
    assert sources["round1"] == "quiz-05/round1.md"  # per-week wins
    assert sources["round2"] == sq.SHARED_PLACEHOLDER_BANKS["round2"]  # fallback
    assert placeholder_rounds == ["round2"]
    out = capsys.readouterr().out
    assert "quiz-05 round2: no per-week bank" in out
    assert "quiz-05/round2.md" in out and "PLACEHOLDER" in out
    assert "round1: no per-week bank" not in out


def test_shared_fallback_warns_for_both_rounds(
    banks_dir: Path, capsys: pytest.CaptureFixture
) -> None:
    _touch_shared_placeholders(banks_dir)
    sources, placeholder_rounds = sq.resolve_sources("quiz-05", {})
    assert sources["round1"] == sq.SHARED_PLACEHOLDER_BANKS["round1"]
    assert sources["round2"] == sq.SHARED_PLACEHOLDER_BANKS["round2"]
    assert placeholder_rounds == ["round1", "round2"]
    out = capsys.readouterr().out
    assert "quiz-05 round1: no per-week bank" in out
    assert "quiz-05 round2: no per-week bank" in out


def test_readme_alone_is_not_a_bank(banks_dir: Path) -> None:
    _touch_shared_placeholders(banks_dir)
    _touch_bank(banks_dir, "quiz-05/README.md")  # convention doc, not content
    _, placeholder_rounds = sq.resolve_sources("quiz-05", {})
    assert placeholder_rounds == ["round1", "round2"]


def test_explicit_sources_win_over_per_week_and_shared(
    banks_dir: Path, capsys: pytest.CaptureFixture
) -> None:
    _touch_shared_placeholders(banks_dir)
    _touch_bank(banks_dir, "quiz-05/round1.md")  # would win by default...
    _touch_bank(banks_dir, "custom/x.md")
    cfg = {"sources": {"round1": "custom/x.md", "round2": None}}
    sources, placeholder_rounds = sq.resolve_sources("quiz-05", cfg)
    assert sources["round1"] == "custom/x.md"  # ...but explicit beats it
    assert sources["round2"] is None  # explicit null disables the round
    assert placeholder_rounds == []
    assert "WARNING" not in capsys.readouterr().out


def test_explicit_missing_bank_is_hard_error(banks_dir: Path) -> None:
    _touch_shared_placeholders(banks_dir)
    with pytest.raises(SystemExit, match="explicit bank 'nope/missing.md' not found"):
        sq.resolve_sources("quiz-05", {"sources": {"round1": "nope/missing.md"}})


def test_placeholder_summary_counts() -> None:
    assert "all 13 module(s) use per-week banks" in sq.placeholder_summary([], 13)
    msg = sq.placeholder_summary(["quiz-03", "quiz-07"], 13)
    assert "2/13" in msg and "quiz-03, quiz-07" in msg and "PLACEHOLDER" in msg


def test_per_week_bank_parsed_end_to_end(data_dir: Path, banks_dir: Path) -> None:
    """A real per-week round1.md is picked up with no placeholder fallback."""
    _touch_bank(banks_dir, "t/round1.md", ROUND1_MD)
    _write_module(
        data_dir,
        [_mcq()],
        sources={"round2": None, "mcqs": "mcqs-t.json"},  # round1 left to defaults
        blueprint=[
            {"slot": 1, "type": "mcq", "topic_group": "mcq-debug", "difficulty": 2},
            {"slot": 2, "type": "short_answer", "topic_group": "python-core",
             "difficulty": 1},
        ],
    )
    _, questions, placeholder_rounds = sq.load_and_validate("t")
    assert placeholder_rounds == []
    assert {q["source"] for q in questions} == {"MCQ-01", "R1-Q1"}


def test_dry_run_all_prints_placeholder_summary(
    data_dir: Path,
    banks_dir: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture,
) -> None:
    """Full --dry-run --all: per-quiz warnings + the end-of-run placeholder count."""
    _touch_bank(banks_dir, sq.SHARED_PLACEHOLDER_BANKS["round1"], ROUND1_MD)
    _touch_bank(banks_dir, sq.SHARED_PLACEHOLDER_BANKS["round2"], ROUND2_MD)
    # module "a": all-MCQ, explicit nulls — not on placeholders.
    _write_module(data_dir, [_mcq()])
    (data_dir / "t.json").rename(data_dir / "a.json")
    (data_dir / "mcqs-t.json").rename(data_dir / "mcqs-a.json")
    a_cfg = json.loads((data_dir / "a.json").read_text())
    a_cfg["sources"]["mcqs"] = "mcqs-a.json"
    (data_dir / "a.json").write_text(json.dumps(a_cfg), encoding="utf-8")
    # module "b": default sources, no per-week banks — falls back to placeholders.
    b_cfg = {
        "label": "B",
        "quiz_number": 2,
        "sources": {"mcqs": None},
        "blueprint": [
            {"slot": 1, "type": "short_answer", "topic_group": "python-core",
             "difficulty": 1},
            {"slot": 2, "type": "short_answer", "topic_group": "python-coding",
             "difficulty": 1},
        ],
    }
    (data_dir / "b.json").write_text(json.dumps(b_cfg), encoding="utf-8")

    monkeypatch.setattr(sys, "argv", ["seed_questions.py", "--dry-run", "--all"])
    sq.main()
    out = capsys.readouterr().out
    assert "b round1: no per-week bank" in out
    assert "b round2: no per-week bank" in out
    assert "1/2 module(s) still on shared placeholder banks: b" in out
    assert "dry-run: validation OK" in out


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
