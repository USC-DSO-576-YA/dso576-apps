"""Parity check for is_answered (must match web/src/lib/answered.ts).

Run with: python scripts/test_answered.py   (no test framework needed)
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from answered import is_answered  # noqa: E402


CASES = [
    # (qtype, answer_text, selected_choice, expected)
    ("short_answer", "", None, False),
    ("short_answer", "   ", None, False),
    ("short_answer", "x", None, True),
    ("short_answer", "  hi  ", None, True),
    ("short_answer", None, None, False),
    ("mcq", None, "", False),
    ("mcq", None, None, False),
    ("mcq", None, "a", True),
]


def main() -> None:
    failures = 0
    for qtype, at, sc, expected in CASES:
        got = is_answered(qtype, at, sc)
        if got != expected:
            failures += 1
            print(f"FAIL: is_answered({qtype!r}, {at!r}, {sc!r}) = {got}, expected {expected}")
    if failures:
        print(f"{failures} failure(s)")
        sys.exit(1)
    print(f"OK: all {len(CASES)} answered-parity cases passed")


if __name__ == "__main__":
    main()
