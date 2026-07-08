"""Parser tests: the folded rubric keeps grading guidance and likely-bad-answers
but EXCLUDES interviewer-only follow-up probes (token waste at eval time).

Run: uv run pytest test_parsers.py
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from parsers import parse_round1, parse_round2  # noqa: E402

R1_FIXTURE = """\
# Bank

## Q1. The duplicated join

**Question.** Why did revenue double?

**Ideal answer.** The join fanned out; check the grain.

**Examples of likely bad answers.**

- "Just drop duplicates" with no mention of grain.

**Rubric.** Pass requires naming the fan-out and a reconciliation step.

**Grading notes / what matters.** The whole point is grain discipline. \
Listen for "what's the row grain". Follow-ups: (1) "How would you assert key \
uniqueness?" (2) "Same symptom but the total is half — what changed?"

**Difficulty:** medium · **Topic:** Python core — grain/keys/joins

---
"""

R2_FIXTURE = """\
# Bank

## Problem 1 — Latest status per ticket

**Difficulty:** medium · **Topic:** dedup-by-latest · **Industry:** SaaS

### Problem
Return the latest status per ticket.

**Sample input — `events`:**

| ticket_id | status |
|---|---|
| 1 | open |

**Expected output**

| ticket_id | status |
|---|---|
| 1 | open |

### Ideal answer
```python
events.groupby("ticket_id").tail(1)
```

### Likely bad answers
- Sorting by status instead of timestamp.

### Grading notes & probes
- "Walk me through T3 — which row wins and why?"
- *(extension)* "Could you do this in one pass without sorting?"
- Accept any deterministic tie-break; grade the logic, not the labeling.

---
"""


def test_r1_rubric_keeps_guidance_drops_followups(tmp_path: Path) -> None:
    path = tmp_path / "r1.md"
    path.write_text(R1_FIXTURE, encoding="utf-8")
    (q,) = parse_round1(path)

    assert q.source == "R1-Q1" and q.difficulty == 2
    assert "Pass requires naming the fan-out" in q.rubric
    assert "#### Likely bad answers" in q.rubric
    assert '"Just drop duplicates"' in q.rubric
    # grading guidance retained under the trimmed header...
    assert "#### Grading notes" in q.rubric
    assert "grain discipline" in q.rubric
    # ...but the interviewer probe run is gone.
    assert "Follow-ups" not in q.rubric
    assert "assert key uniqueness" not in q.rubric


def test_r2_rubric_drops_probe_bullets_keeps_guidance(tmp_path: Path) -> None:
    path = tmp_path / "r2.md"
    path.write_text(R2_FIXTURE, encoding="utf-8")
    (q,) = parse_round2(path)

    assert q.source == "R2-Q1" and q.topic_group == "python-coding"
    assert "Sorting by status" in q.rubric
    # non-question guidance bullet survives; quoted/tagged probes do not.
    assert "grade the logic, not the labeling" in q.rubric
    assert "Walk me through T3" not in q.rubric
    assert "one pass without sorting" not in q.rubric
    assert "*(extension)*" not in q.rubric
    # the R2 prompt still carries its sample input (student-facing).
    assert "Sample input" in q.prompt


def test_r2_all_probe_notes_section_is_omitted(tmp_path: Path) -> None:
    fixture = R2_FIXTURE.replace(
        '- Accept any deterministic tie-break; grade the logic, not the labeling.\n',
        "",
    )
    path = tmp_path / "r2.md"
    path.write_text(fixture, encoding="utf-8")
    (q,) = parse_round2(path)
    assert "#### Grading notes" not in q.rubric  # nothing grading-relevant left
    assert q.rubric.strip()  # but bad-answers content still folds in
