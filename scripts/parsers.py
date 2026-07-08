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
    inputs: str | None = None  # student-facing copyable input data (R2 coding only)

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


def _trim_probes(notes: str) -> str:
    """Strip interviewer-only probe material from a grading-notes section.

    The folded rubric is sent to the LLM on every short-answer eval, and the
    banks' notes sections mix two things: guidance that helps GRADE the answer
    on the page (keep) and follow-up questions an interviewer would ASK next
    (useless for grading — drop, they were ~40% of rubric tokens). Two shapes
    appear in the banks:

      * R1: one prose paragraph of grading guidance that ends in a
        "Follow-ups: (1) ..." run of probe questions — truncate at the marker;
      * R2: a bullet list where a probe is a quoted question, plain (`- "..."`)
        or tagged (`- *(tag)* "..."`) — drop those bullets (with their wrapped
        continuation lines); any non-question bullet is grading guidance and
        stays.

    Returns "" when nothing grading-relevant remains (the section is omitted).
    """
    # "*End of set — ...*" is the bank's file trailer; it lands inside the LAST
    # question's notes because nothing follows it — never grading content.
    for marker in ("Follow-ups:", "Follow-up:", "*End of set"):
        idx = notes.find(marker)
        if idx != -1:
            notes = notes[:idx]

    # Rebuild the bullet list without probe-question items.
    kept_lines: list[str] = []
    dropping = False
    for line in notes.splitlines():
        stripped = line.lstrip()
        if re.fullmatch(r"-{3,}", stripped):
            continue  # markdown horizontal rule (the bank's section separator)
        if stripped.startswith("- "):
            item = stripped[2:].lstrip()
            item = re.sub(r"^\*\(.*?\)\*\s*", "", item)  # strip a *(tag)* prefix
            dropping = item.startswith('"')
            if dropping:
                continue
        elif dropping and stripped and line[:1] in (" ", "\t"):
            continue  # wrapped continuation of a dropped bullet
        else:
            dropping = False
        kept_lines.append(line)
    kept = "\n".join(kept_lines).strip()
    return kept if re.search(r"\w", kept) else ""


def _fold_rubric(parts: dict[str, str]) -> str:
    """Concatenate rubric + likely-bad-answers + (probe-trimmed) grading notes.

    NOTE: this string lands in questions.rubric, so changing what it folds
    revises every short-answer question on the next seed — the seeder then
    purges those questions' eval_cache rows (expected; do it pre-term).
    """
    chunks = []
    if parts.get("rubric"):
        chunks.append(parts["rubric"].strip())
    if parts.get("bad"):
        chunks.append("#### Likely bad answers\n\n" + parts["bad"].strip())
    notes = _trim_probes(parts["notes"]) if parts.get("notes") else ""
    if notes:
        chunks.append("#### Grading notes\n\n" + notes)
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
        problem = sec.get("problem", "").strip()

        out.append(
            ParsedQuestion(
                source=f"R2-Q{num}",
                type="short_answer",
                # Prompt = problem statement + its Sample input / Expected output.
                prompt=problem,
                ideal_answer=sec.get("ideal", "").strip(),
                rubric=_fold_rubric(sec),
                topic=topic,
                topic_group="python-coding",
                difficulty=difficulty,
                inputs=_extract_inputs(problem),
            )
        )
    return out


_INPUT_MARKER = r"\*\*(?:Sample [Ii]nput|Input)\b"


def _extract_inputs(problem: str) -> str | None:
    """Build a RUNNABLE, self-contained Python snippet defining ALL of a problem's
    inputs.

    The copyable input cell must contain only Python that defines every example
    input the problem references — no prose, no markdown tables (PRD anti-cheat +
    student request). We scan the problem statement (everything before
    `**Expected output**`) and convert, in document order, every data definition
    we find, no matter which bold heading introduces it:

      * a markdown table              -> `name = pd.DataFrame({...})` (type-coerced)
      * a fenced ```python block      -> the code, assigned to its nearest named
                                         marker if it is a bare literal, kept
                                         verbatim if it already assigns variables
      * an inline `[...]`/`{...}` on a bold marker line -> `name = <literal>`

    `name` comes from the nearest preceding bold marker that backtick-quotes an
    identifier (e.g. `**Input — `orders`:**`, `**Canonical map:**` -> the fence's
    own `canon = ...`). Returns the concatenated snippet (prefixed with
    `import pandas as pd` when any DataFrame is emitted), or None if the problem
    has no input data marker at all (e.g. MCQs never reach here).
    """
    region = re.split(r"\*\*Expected output", problem, maxsplit=1)[0]
    if not re.search(_INPUT_MARKER, region):
        return None

    # Bold marker lines that backtick-quote an identifier — used to NAME bare
    # literals / tables. We take the FIRST identifier on the line.
    var_markers: list[tuple[int, str]] = []
    for m in re.finditer(r"(?m)^\*\*.*$", region):
        vm = re.search(r"`([A-Za-z_]\w*)`", m.group(0))
        if vm:
            var_markers.append((m.start(), vm.group(1)))

    def nearest_var(pos: int) -> str | None:
        names = [name for p, name in var_markers if p <= pos]
        return names[-1] if names else None

    # Collect every data element with its position, then emit in document order.
    events: list[tuple[int, str, object]] = []

    # Fenced code blocks (python or untagged) — these ARE the inputs verbatim.
    for m in re.finditer(r"```(?:python)?\n(.*?)```", region, re.S):
        events.append((m.start(), "fence", m.group(1).rstrip("\n")))

    # Inline literals on bold marker lines, e.g. **Input — `raw`**: `["CA", ...]`.
    for m in re.finditer(r"(?m)^\*\*.*$", region):
        line = m.group(0)
        lm = re.search(r"`(\[.*?\]|\{.*?\})`", line)
        if lm:
            events.append((m.start(), "inline", lm.group(1)))

    # Markdown tables (contiguous runs of pipe rows).
    for m in re.finditer(r"(?m)(?:^[ \t]*\|.*\n?)+", region):
        events.append((m.start(), "table", m.group(0)))

    events.sort(key=lambda e: e[0])

    out: list[str] = []
    needs_pd = False
    for pos, kind, payload in events:
        if kind == "fence":
            code = str(payload)
            if re.match(r"\s*[A-Za-z_]\w*\s*=", code):
                out.append(code)  # already assigns its own variable(s)
            else:
                var = nearest_var(pos)
                out.append(f"{var} = {code}" if var else code)
        elif kind == "inline":
            var = nearest_var(pos)
            out.append(f"{var} = {payload}" if var else str(payload))
        elif kind == "table":
            table = _table_to_df(nearest_var(pos), str(payload))
            if table:
                needs_pd = True
                out.append(table)

    if not out:
        return None
    snippet = "\n\n".join(out)
    return ("import pandas as pd\n\n" + snippet) if needs_pd else snippet


def _table_to_df(var: str | None, content: str) -> str | None:
    """Convert a markdown table in `content` to a `var = pd.DataFrame({...})` literal."""
    rows = [ln.strip() for ln in content.splitlines() if ln.strip().startswith("|")]
    if not var or len(rows) < 3:  # header + separator + >=1 data row
        return None

    def cells(row: str) -> list[str]:
        return [c.strip() for c in row.strip().strip("|").split("|")]

    header = cells(rows[0])
    data = [cells(r) for r in rows[2:]]  # rows[1] is the |---|---| separator
    columns = []
    for ci, col in enumerate(header):
        vals = [r[ci] if ci < len(r) else "" for r in data]
        columns.append((col, _coerce_column(vals)))
    body = ",\n    ".join(f'"{col}": [{", ".join(vals)}]' for col, vals in columns)
    return f"{var} = pd.DataFrame({{\n    {body},\n}})"


def _strip_cell(v: str) -> str:
    """Strip a markdown table cell of surrounding backticks and quotes."""
    v = v.strip()
    if len(v) >= 2 and v[0] == "`" and v[-1] == "`":
        v = v[1:-1].strip()
    if len(v) >= 2 and v[0] in "\"'" and v[-1] == v[0]:
        v = v[1:-1]
    return v


def _coerce_column(vals: list[str]) -> list[str]:
    """Type-infer a column -> list of Python literal source strings."""
    clean = [_strip_cell(v) for v in vals]
    if clean and all(re.fullmatch(r"-?\d+", c) for c in clean):
        return clean  # int
    if clean and all(re.fullmatch(r"-?\d+(?:\.\d+)?", c) for c in clean):
        return clean  # float (or int written as float)
    return [repr(c) for c in clean]  # string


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
    assert any(
        "Sample input" in q.prompt or "Expected output" in q.prompt or "Input —" in q.prompt
        for q in r2
    ), "R2 prompts should include sample I/O"
    assert all(q.prompt for q in r1 + r2), "every question must have a prompt"
    assert all(q.ideal_answer for q in r1 + r2), "every question must have an ideal answer"
    print("self-test OK")
