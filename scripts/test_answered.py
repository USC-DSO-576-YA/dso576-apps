"""Parity check for is_answered (the soft-complete commit gate) against the
SHARED fixtures file web/src/lib/quiz/fixtures/answered-fixtures.json.

One source of truth, two runners: web/src/lib/quiz/parts.test.ts runs the
same cases through PART_KINDS[kind].isAnswered; this suite runs every case
through scripts/answered.py. Add cases to the fixtures file, never here.

Run: uv run pytest test_answered.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

from answered import ANSWERED_FIXTURES, DEFAULT_MIN_CHARS, is_answered  # noqa: E402


def _cases() -> list[dict]:
    doc = json.loads(ANSWERED_FIXTURES.read_text(encoding="utf-8"))
    assert doc["cases"], "shared fixture file has no cases"
    return doc["cases"]


@pytest.mark.parametrize("case", _cases(), ids=lambda c: c["name"])
def test_shared_fixture_case(case: dict) -> None:
    got = is_answered(case["part"], case["answer"])
    assert got == case["answered"], (
        f"is_answered mismatch for shared fixture {case['name']!r}: "
        f"got {got}, fixture expects {case['answered']}"
    )


def test_fixtures_cover_every_kind() -> None:
    """The shared file must keep exercising all six kinds (drift tripwire)."""
    kinds = {c["part"]["kind"] for c in _cases()}
    assert kinds == {"choice", "multi_select", "table", "blanks", "text", "code"}


def test_default_min_chars_matches_fixture_boundaries() -> None:
    """The fixtures pin the 39/40 boundary; our default must be 40."""
    assert DEFAULT_MIN_CHARS == 40


def test_unknown_kind_raises() -> None:
    with pytest.raises(ValueError, match="unknown part kind"):
        is_answered({"kind": "hotspot"}, "x")
