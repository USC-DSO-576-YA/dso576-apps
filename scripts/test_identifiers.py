"""Runs every classify_vectors entry + the shape regexes from the SHARED
identifier fixture through identifiers.py (identity.test.ts runs the SAME
vectors through the app). NO DB.

Run: uv run pytest test_identifiers.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import identifiers as ids  # noqa: E402

_FIX = json.loads(ids.IDENTIFIER_FIXTURES.read_text(encoding="utf-8"))


# ------------------------------------------------------------ classify vectors

def test_classify_every_vector() -> None:
    for vec in _FIX["classify_vectors"]:
        got = ids.classify_identifier_input(vec["input"])
        assert got["kind"] == vec["kind"], f"{vec['input']!r}: {got} != {vec}"
        if vec["kind"] in ("code", "handle"):
            assert got["value"] == vec["value"], f"{vec['input']!r}: {got}"
        elif vec["kind"] == "invalid_chars":
            assert got["bad_chars"] == vec["bad_chars"], f"{vec['input']!r}: {got}"


# --------------------------------------------------------------- shape regexes

def test_generated_handle_matches_shape() -> None:
    for _ in range(200):
        h = ids.generate_handle()
        assert ids.HANDLE_REGEX.match(h), h
        assert h.startswith("S-") and len(h) == 8


def test_generated_code_matches_shape() -> None:
    for _ in range(200):
        c = ids.generate_code()
        assert ids.CODE_REGEX.match(c), c
        assert len(c) == ids.CODE_LENGTH


def test_reserved_handles_match_shape() -> None:
    for handle in ids.RESERVED_HANDLES.values():
        assert ids.HANDLE_REGEX.match(handle), handle


def test_classify_reserved_handles_are_handles() -> None:
    for handle in ids.RESERVED_HANDLES.values():
        got = ids.classify_identifier_input(handle)
        assert got == {"kind": "handle", "value": handle}


# ----------------------------------------------------------- display formatting

def test_format_code_groups_by_four() -> None:
    assert ids.format_code("ABCDEFGHJKMN") == "ABCD-EFGH-JKMN"
    # A real minted code round-trips back to the code via classify.
    c = ids.generate_code()
    assert ids.classify_identifier_input(ids.format_code(c)) == {"kind": "code", "value": c}


def test_format_code_passthrough_wrong_length() -> None:
    assert ids.format_code("ABC") == "ABC"
