"""Auto-grade normalization + part grading for the offline pipeline (parts model).

This is the Python mirror of the app's grading semantics in
web/src/lib/quiz/parts.ts (normalizeCellAnswer / matchesAccept / the per-kind
`grade` functions). The seeder re-grades committed items' auto parts when a
question's answer_key is revised (plan §4 "Revision vs stored grades"), so the
two implementations MUST agree exactly:

  * normalization: trim -> collapse internal whitespace -> strip ONE pair of
    surrounding backticks (then trim again). Nothing else — comparison is
    case-sensitive and quote-preserving by default;
  * relaxations (`ci`, `strip_quotes`) are per-Accept opt-ins only;
  * choice compares option ids exactly; multi_select is set equality;
  * table/blanks grade per-cell over the KEY's blanks (a missing or empty
    cell grades incorrect); part correct = every cell correct;
  * is_correct = AND over auto parts, None when the question has none.

Keep in sync with parts.ts — a change on either side is a behavior change on
both (the web tests + test_grading.py pin the shared cases).
"""

from __future__ import annotations

import re

from answered import DEFAULT_MIN_CHARS, is_answered  # noqa: F401  (re-export)

AUTO_KINDS = {"choice", "multi_select", "table", "blanks"}
OPEN_KINDS = {"text", "code"}


def normalize_cell_answer(raw: str) -> str:
    """parts.ts normalizeCellAnswer: trim -> collapse whitespace -> strip one
    pair of surrounding backticks (and trim the inside)."""
    s = re.sub(r"\s+", " ", raw.strip())
    if len(s) >= 2 and s.startswith("`") and s.endswith("`"):
        s = s[1:-1].strip()
    return s


def _strip_surrounding_quotes(s: str) -> str:
    """Strip ONE pair of matching surrounding quotes (the strip_quotes opt-in)."""
    if len(s) >= 2 and ((s[0] == "'" and s[-1] == "'") or (s[0] == '"' and s[-1] == '"')):
        return s[1:-1]
    return s


def accept_as_object(accept) -> dict:
    """Normalize the three Accept forms to {"equals": [...], ci?, strip_quotes?}."""
    if isinstance(accept, str):
        return {"equals": [accept]}
    if isinstance(accept, list):
        return {"equals": accept}
    return accept


def matches_accept(raw_answer: str, accept) -> bool:
    """Does a raw student cell value satisfy an Accept? Both sides normalized;
    ci / strip_quotes relax further, per accept only. Empty never matches."""
    spec = accept_as_object(accept)
    answer = normalize_cell_answer(raw_answer)
    if answer == "":
        return False
    for alt in spec["equals"]:
        a = answer
        e = normalize_cell_answer(alt)
        if spec.get("strip_quotes"):
            a = _strip_surrounding_quotes(a)
            e = _strip_surrounding_quotes(e)
        if spec.get("ci"):
            a = a.lower()
            e = e.lower()
        if a == e:
            return True
    return False


def canonical_accept(accept) -> str:
    """Display form of an Accept: its first (canonical) alternate."""
    equals = accept_as_object(accept).get("equals") or [""]
    return equals[0]


def grade_part(kind: str, answer, key: dict) -> dict:
    """Grade ONE auto part -> {"correct": bool, "cells"?: {blankId: bool}}.

    Mirrors the per-kind `grade` functions in parts.ts. `answer` is the stored
    attempt_items.answers[partId] value (None = no draft).
    """
    if kind == "choice":
        return {"correct": isinstance(answer, str) and answer == key["correct"]}
    if kind == "multi_select":
        got = set(answer) if isinstance(answer, list) else set()
        return {"correct": got == set(key["correct"])}
    if kind in ("table", "blanks"):
        cells: dict[str, bool] = {}
        correct = True
        ans = answer if isinstance(answer, dict) else {}
        for blank_id, accept in key["blanks"].items():
            hit = matches_accept(ans.get(blank_id) or "", accept)
            cells[blank_id] = hit
            if not hit:
                correct = False
        return {"correct": correct, "cells": cells}
    raise ValueError(f"part kind {kind!r} is not auto-graded")


def grade_parts(
    parts: list[dict], answer_key: dict, answers: dict | None
) -> tuple[dict, bool | None]:
    """Grade every auto part of a question -> (part_correct, is_correct).

    part_correct = {partId: grade_part(...)} over auto parts only;
    is_correct = AND over auto parts, None if the question has none (§4).
    """
    part_correct: dict[str, dict] = {}
    for part in parts:
        if part["kind"] not in AUTO_KINDS:
            continue
        key = answer_key["parts"][part["id"]]
        ans = (answers or {}).get(part["id"])
        part_correct[part["id"]] = grade_part(part["kind"], ans, key)
    if not part_correct:
        return part_correct, None
    return part_correct, all(g["correct"] for g in part_correct.values())


def item_part_stats(parts: list[dict], answers: dict | None, part_correct: dict | None) -> dict:
    """Instructor-surface counts for one item (plan §4/§9 semantics):
    auto_parts_correct / auto_parts_total from the STORED part_correct, plus
    open_parts_answered / open_parts_total via the shared is_answered gate.
    """
    stats = {
        "auto_parts_correct": 0,
        "auto_parts_total": 0,
        "open_parts_answered": 0,
        "open_parts_total": 0,
    }
    for part in parts:
        ans = (answers or {}).get(part["id"])
        if part["kind"] in AUTO_KINDS:
            stats["auto_parts_total"] += 1
            grade = (part_correct or {}).get(part["id"])
            if grade and grade.get("correct"):
                stats["auto_parts_correct"] += 1
        else:
            stats["open_parts_total"] += 1
            if is_answered(part, ans):
                stats["open_parts_answered"] += 1
    return stats
