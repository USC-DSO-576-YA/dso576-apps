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


# --------------------------------------------------------------- doc examples
# The two fixtures below are the "minimal complete example" blocks in
# data/banks/README.md, kept VERBATIM — if a parser change breaks them, update
# BOTH the parser-facing docs and these tests in the same change, so the
# authoring spec can never silently rot.

DOC_R1_EXAMPLE = """\
## Q7. The join that doubled revenue

**Question.** Revenue doubled after you joined `customers` to `orders`. What happened,
and what do you check first?

**Ideal answer.** The join fanned out on duplicate keys; check the row grain on both
sides and reconcile the total to the trusted ledger.

**Examples of likely bad answers.**
- "Drop duplicates at the end" — masks the fan-out without diagnosing it.

**Rubric.**
- **Strong:** names the fan-out AND reconciles to a trusted total.
- **Weak:** picks a fix without diagnosing the grain.

**Grading notes / what matters.** Listen for grain discipline, not join-type recall.
Follow-ups: (1) "How would you assert key uniqueness in code?"

**Difficulty:** medium · **Topic:** Python core — grain/keys/joins
"""

DOC_R2_EXAMPLE = """\
## Problem 3 — Latest status per ticket

**Difficulty:** medium-hard · **Topic:** dedup-by-latest · **Industry:** SaaS

### Problem
An append-only log stores ticket status changes. Return each ticket's **latest** status,
sorted by `ticket_id`.

**Input — `events`:**

| ticket_id | status | ts |
|---|---|---|
| T1 | open | 2025-05-01 |
| T1 | closed | 2025-05-02 |
| T2 | open | 2025-05-03 |

**Expected output:**

| ticket_id | status | ts |
|---|---|---|
| T1 | closed | 2025-05-02 |
| T2 | open | 2025-05-03 |

### Ideal answer
```python
result = (events.sort_values("ts")
                .groupby("ticket_id").tail(1)
                .sort_values("ticket_id").reset_index(drop=True))
```
Complexity O(n log n) from the sort.

### Likely bad answers
- Grouping by `status` instead of taking the latest `ts` per ticket.

### Rubric
- **Technical:** correct sort + dedup-by-latest, per ticket.
- **Complexity:** names O(n log n); no per-ticket rescans.

### Grading notes & probes
- "What happens when two rows tie on `ts`?"
- Accept plain-Python dict solutions as fully equivalent.
"""


def test_doc_r1_example_parses_as_documented(tmp_path: Path) -> None:
    path = tmp_path / "round1.md"
    path.write_text(DOC_R1_EXAMPLE, encoding="utf-8")
    (q,) = parse_round1(path)

    assert q.source == "R1-Q7"
    assert q.type == "short_answer"
    assert q.difficulty == 2  # medium
    assert q.topic == "Python core — grain/keys/joins"
    assert q.topic_group == "python-core"
    assert q.prompt.startswith("Revenue doubled after you joined")
    assert q.ideal_answer.startswith("The join fanned out on duplicate keys")
    assert q.inputs is None  # round 1 never has a copyable inputs cell
    # rubric folds in the rubric + bad answers + probe-trimmed notes.
    assert "names the fan-out AND reconciles" in q.rubric
    assert "#### Likely bad answers" in q.rubric
    assert '"Drop duplicates at the end"' in q.rubric
    assert "#### Grading notes" in q.rubric
    assert "grain discipline" in q.rubric
    assert "Follow-ups" not in q.rubric
    assert "assert key uniqueness" not in q.rubric


def test_doc_r2_example_parses_as_documented(tmp_path: Path) -> None:
    path = tmp_path / "round2.md"
    path.write_text(DOC_R2_EXAMPLE, encoding="utf-8")
    (q,) = parse_round2(path)

    assert q.source == "R2-Q3"
    assert q.type == "short_answer"
    assert q.difficulty == 3  # medium-hard
    assert q.topic == "dedup-by-latest"
    assert q.topic_group == "python-coding"  # → the app renders a code editor
    # prompt = the whole ### Problem section, sample I/O included.
    assert q.prompt.startswith("An append-only log stores ticket status")
    assert "Expected output" in q.prompt
    assert q.ideal_answer.startswith("```python")
    # inputs = runnable snippet: the named markdown table becomes a DataFrame.
    assert q.inputs is not None
    assert q.inputs.startswith("import pandas as pd")
    assert "events = pd.DataFrame({" in q.inputs
    assert '"status": [\'open\', \'closed\', \'open\']' in q.inputs
    # only the INPUT table is extracted, not the expected-output table.
    assert q.inputs.count("pd.DataFrame") == 1
    # rubric keeps guidance, drops the quoted probe bullet.
    assert "correct sort + dedup-by-latest" in q.rubric
    assert "#### Likely bad answers" in q.rubric
    assert "Accept plain-Python dict solutions" in q.rubric
    assert "two rows tie" not in q.rubric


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
