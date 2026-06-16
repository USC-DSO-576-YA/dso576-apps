"""Parsers for the two question banks (PRD §6).

Round 1 (general-sample.md): 56 short-answer `## Q<n>.` sections.
Round 2 (whiteboard-coding-sample.md): 58 `## Problem <n>` sections, loaded as
short-answer "describe your approach" problems.

Each parser yields dicts with the columns the DB expects:
  source, type, prompt, ideal_answer, rubric, topic, topic_group, difficulty
Instructor-only fields (ideal_answer, rubric) are kept here; they never reach the
client (that boundary lives in the web app).
"""

from __future__ import annotations

import re
from dataclasses import dataclass, asdict
from pathlib import Path

DIFFICULTY_MAP = {
    "easy": 1,
    "medium": 2,
    "medium-hard": 3,
    "hard": 4,
}

# R1 coarse topic_group from the topic-tag prefix (PRD §6).
R1_GROUP_PREFIXES = [
    ("python core", "python-core"),
    ("agentic", "agentic"),
    ("data eng", "data-eng"),
    ("cross-cutting", "cross-cutting"),
]


@dataclass
class ParsedQuestion:
    source: str
    type: str
    prompt: str
    ideal_answer: str
    rubric: str
    topic: str
    topic_group: str
    difficulty: int

    def as_dict(self) -> dict:
        return asdict(self)


def _slice_sections(block: str, markers: list[tuple[str, str]]) -> dict[str, str]:
    """Given a text block and ordered (label, key) markers, return key->content.

    Each marker is located by substring; content runs from just after the label
    to the start of the next located marker. Missing markers are skipped.
    """
    found: list[tuple[int, str, str]] = []
    for label, key in markers:
        idx = block.find(label)
        if idx != -1:
            found.append((idx, label, key))
    found.sort(key=lambda x: x[0])

    out: dict[str, str] = {}
    for i, (idx, label, key) in enumerate(found):
        start = idx + len(label)
        end = found[i + 1][0] if i + 1 < len(found) else len(block)
        out[key] = block[start:end].strip()
    return out


def _difficulty_from(text: str) -> int:
    m = re.search(r"\*\*Difficulty:\*\*\s*([A-Za-z-]+)", text)
    if not m:
        raise ValueError(f"no difficulty found in: {text[:80]!r}")
    label = m.group(1).strip().lower()
    if label not in DIFFICULTY_MAP:
        raise ValueError(f"unknown difficulty label {label!r}")
    return DIFFICULTY_MAP[label]


def _fold_rubric(parts: dict[str, str]) -> str:
    """Concatenate rubric + likely-bad-answers + grading notes under headers."""
    chunks = []
    if parts.get("rubric"):
        chunks.append(parts["rubric"].strip())
    if parts.get("bad"):
        chunks.append("#### Likely bad answers\n\n" + parts["bad"].strip())
    if parts.get("notes"):
        chunks.append("#### Grading notes / follow-up probes\n\n" + parts["notes"].strip())
    return "\n\n".join(chunks).strip()


# --------------------------------------------------------------------------- R1
def parse_round1(path: Path) -> list[ParsedQuestion]:
    text = Path(path).read_text(encoding="utf-8")
    # Split on "## Q<n>." headings.
    parts = re.split(r"(?m)^## Q(\d+)\.\s*(.*)$", text)
    # parts = [pre, num, title, body, num, title, body, ...]
    out: list[ParsedQuestion] = []
    for i in range(1, len(parts), 3):
        num = parts[i]
        body = parts[i + 2]
        markers = [
            ("**Question.**", "question"),
            ("**Ideal answer.**", "ideal"),
            ("**Examples of likely bad answers.**", "bad"),
            ("**Rubric.**", "rubric"),
            ("**Grading notes / what matters.**", "notes"),
            ("**Difficulty:**", "footer"),
        ]
        sec = _slice_sections(body, markers)
        footer = sec.get("footer", "")
        difficulty = _difficulty_from("**Difficulty:**" + footer)

        topic_m = re.search(r"\*\*Topic:\*\*\s*(.+?)\s*$", footer, re.MULTILINE)
        topic = topic_m.group(1).strip() if topic_m else ""
        group = _r1_group(topic)

        out.append(
            ParsedQuestion(
                source=f"R1-Q{num}",
                type="short_answer",
                prompt=sec.get("question", "").strip(),
                ideal_answer=sec.get("ideal", "").strip(),
                rubric=_fold_rubric(sec),
                topic=topic,
                topic_group=group,
                difficulty=difficulty,
            )
        )
    return out


def _r1_group(topic: str) -> str:
    t = topic.lower()
    for prefix, group in R1_GROUP_PREFIXES:
        if t.startswith(prefix):
            return group
    raise ValueError(f"could not map R1 topic to a group: {topic!r}")


# --------------------------------------------------------------------------- R2
def parse_round2(path: Path) -> list[ParsedQuestion]:
    text = Path(path).read_text(encoding="utf-8")
    parts = re.split(r"(?m)^## Problem (\d+)\s*[—-]\s*(.*)$", text)
    out: list[ParsedQuestion] = []
    for i in range(1, len(parts), 3):
        num = parts[i]
        body = parts[i + 2]

        difficulty = _difficulty_from(body)
        topic_m = re.search(
            r"\*\*Topic:\*\*\s*(.+?)\s*·\s*\*\*Industry", body
        )
        topic = topic_m.group(1).strip() if topic_m else ""

        markers = [
            ("### Problem", "problem"),
            ("### Ideal answer", "ideal"),  # prefix-match (one has a suffix)
            ("### Likely bad answers", "bad"),
            ("### Rubric", "rubric"),
            ("### Grading notes & probes", "notes"),
        ]
        sec = _slice_sections(body, markers)

        out.append(
            ParsedQuestion(
                source=f"R2-Q{num}",
                type="short_answer",
                # Prompt = problem statement + its Sample input / Expected output.
                prompt=sec.get("problem", "").strip(),
                ideal_answer=sec.get("ideal", "").strip(),
                rubric=_fold_rubric(sec),
                topic=topic,
                topic_group="python-coding",
                difficulty=difficulty,
            )
        )
    return out


# --------------------------------------------------------------------- self-test
if __name__ == "__main__":
    import sys
    from collections import Counter

    r1_path = Path(sys.argv[1])
    r2_path = Path(sys.argv[2])
    r1 = parse_round1(r1_path)
    r2 = parse_round2(r2_path)
    print(f"R1: {len(r1)} questions, R2: {len(r2)} questions")

    matrix: Counter = Counter()
    for q in r1 + r2:
        matrix[(q.topic_group, q.difficulty)] += 1
    for k in sorted(matrix):
        print(f"  {k}: {matrix[k]}")

    # spot-check a couple of prompts contain expected content
    assert any("Sample input" in q.prompt or "Expected output" in q.prompt or "Input —" in q.prompt for q in r2), \
        "R2 prompts should include sample I/O"
    assert all(q.prompt for q in r1 + r2), "every question must have a prompt"
    assert all(q.ideal_answer for q in r1 + r2), "every question must have an ideal answer"
    print("self-test OK")
