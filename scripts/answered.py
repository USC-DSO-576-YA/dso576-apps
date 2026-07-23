"""The single definition of "answered" (soft-complete commit gate) for the
offline scripts — parts-model edition.

MUST stay in sync with the app's per-kind `isAnswered` in
web/src/lib/quiz/parts.ts. The sync mechanism is SHARED FIXTURES, not a
parallel case list: web/src/lib/quiz/fixtures/answered-fixtures.json is one
source of truth consumed by two runners (parts.test.ts and this module's
pytest, test_answered.py). See that file's _readme for the contract.

Gate semantics (plan §4, soft-complete):
  choice       -> an option id selected (non-empty string)
  multi_select -> >= 1 option selected
  table/blanks -> >= 1 cell whose TRIMMED value is non-empty (a missing
                  blankId or empty/whitespace-only string is "unanswered" —
                  the empty-cell convention)
  text/code    -> TRIMMED length >= min_chars (authored; default 40) — the
                  one hard gate (whitespace cannot pad it)
"""

from __future__ import annotations

from pathlib import Path

# Default text/code commit minimum when the author sets no min_chars
# (parts.ts DEFAULT_MIN_CHARS).
DEFAULT_MIN_CHARS = 40

# The shared fixture file — one source of truth, two runners.
ANSWERED_FIXTURES = (
    Path(__file__).resolve().parent.parent
    / "web" / "src" / "lib" / "quiz" / "fixtures" / "answered-fixtures.json"
)


def is_answered(part: dict, answer) -> bool:
    """Mirror of PART_KINDS[kind].isAnswered(answer, cfg) in parts.ts.

    `part` is a student-safe PartConfig dict; `answer` is the stored
    attempt_items.answers[partId] value for that kind (None = no draft).
    """
    kind = part["kind"]
    if kind == "choice":
        return isinstance(answer, str) and answer.strip() != ""
    if kind == "multi_select":
        return isinstance(answer, list) and len(answer) >= 1
    if kind in ("table", "blanks"):
        return isinstance(answer, dict) and any(
            isinstance(v, str) and v.strip() != "" for v in answer.values()
        )
    if kind in ("text", "code"):
        min_chars = part.get("min_chars", DEFAULT_MIN_CHARS)
        return isinstance(answer, str) and len(answer.strip()) >= min_chars
    raise ValueError(f"unknown part kind {kind!r}")
