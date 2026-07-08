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


def _slot(n: int, type_: str, group: str, difficulty: int = 1) -> dict:
    return {"slot": n, "type": type_, "topic_group": group, "difficulty": difficulty}


MCQ_SLOT = _slot(1, "mcq", "mcq-debug", 2)
R1_SLOT = _slot(2, "short_answer", "python-core")
R2_SLOT = _slot(3, "short_answer", "python-coding")

# A blueprint that draws from both round banks (used by resolve_sources tests).
CFG_BOTH_ROUNDS = {"blueprint": [R1_SLOT, R2_SLOT]}


def _write_module(
    data_dir: Path, mcqs: list[dict] | None = None, **cfg_overrides
) -> None:
    """Write module 't'. Default: an MCQ-only blueprint with DEFAULT sources —
    need-driven resolution requires nothing beyond mcqs-t.json. Pass
    sources=None (or omit) for no sources key; mcqs=None writes no MCQ bank."""
    cfg = {
        "label": "Test module",
        "quiz_number": 1,
        "blueprint": [MCQ_SLOT],
    }
    cfg.update(cfg_overrides)
    if cfg.get("sources") is None:
        cfg.pop("sources", None)
    (data_dir / "t.json").write_text(json.dumps(cfg), encoding="utf-8")
    if mcqs is not None:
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
    assert placeholder_rounds == []  # MCQ-only blueprint: no rounds needed


# ------------------------------------------------- need-driven source mapping

def test_needed_sources_maps_slots_to_banks() -> None:
    bp = [
        MCQ_SLOT,
        R1_SLOT,
        _slot(4, "short_answer", "agentic"),  # every non-coding SA group → round1
        R2_SLOT,
        _slot(5, "future_type", "whatever"),  # unknown type: no source claims it
    ]
    assert sq.needed_sources(bp) == {"mcqs", "round1", "round2"}
    assert sq.needed_sources([]) == set()
    assert sq.needed_sources([MCQ_SLOT]) == {"mcqs"}
    assert sq.needed_sources([R2_SLOT]) == {"round2"}


def test_mcq_only_module_needs_no_round_banks(
    data_dir: Path, banks_dir: Path, capsys: pytest.CaptureFixture
) -> None:
    # No sources key, no round files, not even the shared placeholders on
    # disk: an MCQ-only blueprint seeds cleanly with zero warnings.
    _write_module(data_dir, [_mcq()])
    _, questions, placeholder_rounds = sq.load_and_validate("t")
    assert [q["source"] for q in questions] == ["MCQ-01"]
    assert placeholder_rounds == []
    out = capsys.readouterr().out  # no bank/placeholder noise for unused rounds
    assert "no per-week bank" not in out and "PLACEHOLDER" not in out


def test_mcq_slots_with_no_mcq_bank_is_hard_error(
    data_dir: Path, banks_dir: Path
) -> None:
    _write_module(data_dir, mcqs=None)  # blueprint has an mcq slot, no bank file
    with pytest.raises(SystemExit, match=r"1 mcq slot\(s\) but data/mcqs-t.json"):
        sq.load_and_validate("t")


def test_sa_only_module_needs_no_mcq_bank(
    data_dir: Path, banks_dir: Path, capsys: pytest.CaptureFixture
) -> None:
    # Short-answer-only blueprint (round1 stratum), real per-week bank, and NO
    # mcqs-t.json anywhere: no missing-mcqs error, no round2 requirement.
    _touch_bank(banks_dir, "t/round1.md", ROUND1_MD)
    _write_module(data_dir, mcqs=None, blueprint=[R1_SLOT])
    _, questions, placeholder_rounds = sq.load_and_validate("t")
    assert [q["source"] for q in questions] == ["R1-Q1"]
    assert placeholder_rounds == []
    out = capsys.readouterr().out  # no mcqs error, no round2 placeholder noise
    assert "no per-week bank" not in out and "PLACEHOLDER" not in out


def test_mixed_module_via_defaults_end_to_end(
    data_dir: Path, banks_dir: Path
) -> None:
    # All three sources resolved from defaults alone — no sources key at all.
    _touch_bank(banks_dir, "t/round1.md", ROUND1_MD)
    _touch_bank(banks_dir, "t/round2.md", ROUND2_MD)
    _write_module(data_dir, [_mcq()], blueprint=[MCQ_SLOT, R1_SLOT, R2_SLOT])
    _, questions, placeholder_rounds = sq.load_and_validate("t")
    assert {q["source"] for q in questions} == {"MCQ-01", "R1-Q1", "R2-Q1"}
    assert placeholder_rounds == []


def test_unneeded_per_week_bank_still_seeds_as_practice(
    data_dir: Path, banks_dir: Path
) -> None:
    # A per-week round file is picked up even when no blueprint slot draws
    # from it: extra pool content is optional practice, never an error.
    _touch_bank(banks_dir, "t/round1.md", ROUND1_MD)
    _write_module(data_dir, [_mcq()])  # MCQ-only blueprint
    _, questions, placeholder_rounds = sq.load_and_validate("t")
    assert {q["source"] for q in questions} == {"MCQ-01", "R1-Q1"}
    assert placeholder_rounds == []


# ---------------------------------------------------- per-week bank resolution

def test_per_week_bank_wins_over_shared(
    data_dir: Path, banks_dir: Path, capsys: pytest.CaptureFixture
) -> None:
    _touch_shared_placeholders(banks_dir)
    _touch_bank(banks_dir, "quiz-05/round1.md")
    sources, placeholder_rounds = sq.resolve_sources("quiz-05", CFG_BOTH_ROUNDS)
    assert sources["round1"] == "quiz-05/round1.md"  # per-week wins
    assert sources["round2"] == sq.SHARED_PLACEHOLDER_BANKS["round2"]  # fallback
    assert placeholder_rounds == ["round2"]
    out = capsys.readouterr().out
    assert "quiz-05 round2: no per-week bank" in out
    assert "quiz-05/round2.md" in out and "PLACEHOLDER" in out
    assert "round1: no per-week bank" not in out


def test_shared_fallback_warns_for_both_rounds(
    data_dir: Path, banks_dir: Path, capsys: pytest.CaptureFixture
) -> None:
    _touch_shared_placeholders(banks_dir)
    sources, placeholder_rounds = sq.resolve_sources("quiz-05", CFG_BOTH_ROUNDS)
    assert sources["round1"] == sq.SHARED_PLACEHOLDER_BANKS["round1"]
    assert sources["round2"] == sq.SHARED_PLACEHOLDER_BANKS["round2"]
    assert placeholder_rounds == ["round1", "round2"]
    out = capsys.readouterr().out
    assert "quiz-05 round1: no per-week bank" in out
    assert "quiz-05 round2: no per-week bank" in out


def test_placeholder_fallback_only_for_needed_rounds(
    data_dir: Path, banks_dir: Path, capsys: pytest.CaptureFixture
) -> None:
    # Blueprint draws from round1 only: round2 is neither pulled from the
    # placeholder nor warned about — warnings are need-driven.
    _touch_shared_placeholders(banks_dir)
    sources, placeholder_rounds = sq.resolve_sources(
        "quiz-05", {"blueprint": [R1_SLOT]}
    )
    assert sources["round1"] == sq.SHARED_PLACEHOLDER_BANKS["round1"]
    assert sources["round2"] is None
    assert placeholder_rounds == ["round1"]
    out = capsys.readouterr().out
    assert "quiz-05 round1: no per-week bank" in out
    assert "round2" not in out


def test_readme_alone_is_not_a_bank(data_dir: Path, banks_dir: Path) -> None:
    _touch_shared_placeholders(banks_dir)
    _touch_bank(banks_dir, "quiz-05/README.md")  # convention doc, not content
    _, placeholder_rounds = sq.resolve_sources("quiz-05", CFG_BOTH_ROUNDS)
    assert placeholder_rounds == ["round1", "round2"]


def test_explicit_sources_win_over_per_week_and_shared(
    data_dir: Path, banks_dir: Path, capsys: pytest.CaptureFixture
) -> None:
    _touch_shared_placeholders(banks_dir)
    _touch_bank(banks_dir, "quiz-05/round1.md")  # would win by default...
    _touch_bank(banks_dir, "custom/x.md")
    cfg = dict(CFG_BOTH_ROUNDS, sources={"round1": "custom/x.md", "round2": None})
    sources, placeholder_rounds = sq.resolve_sources("quiz-05", cfg)
    assert sources["round1"] == "custom/x.md"  # ...but explicit beats it
    assert sources["round2"] is None  # explicit null disables the round
    assert placeholder_rounds == []
    assert "WARNING" not in capsys.readouterr().out


def test_explicit_missing_bank_is_hard_error(
    data_dir: Path, banks_dir: Path
) -> None:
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
        blueprint=[MCQ_SLOT, R1_SLOT],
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
    # module "a": MCQ-only — needs no round banks, not on placeholders.
    _write_module(data_dir, [_mcq()])
    (data_dir / "t.json").rename(data_dir / "a.json")
    (data_dir / "mcqs-t.json").rename(data_dir / "mcqs-a.json")
    # module "b": draws from both rounds, no per-week banks — placeholders.
    b_cfg = {
        "label": "B",
        "quiz_number": 2,
        "blueprint": [R1_SLOT, R2_SLOT],
    }
    (data_dir / "b.json").write_text(json.dumps(b_cfg), encoding="utf-8")

    monkeypatch.setattr(sys, "argv", ["seed_questions.py", "--dry-run", "--all"])
    sq.main()
    out = capsys.readouterr().out
    assert "b round1: no per-week bank" in out
    assert "b round2: no per-week bank" in out
    assert "a round1" not in out and "a round2" not in out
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
