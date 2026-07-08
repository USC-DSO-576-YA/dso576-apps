"""Pure-function tests for seed_core: validate() + the canonical
load_quiz_schedule() (shared with import_core.py). NO DB.

Run: uv run pytest test_seed_core.py
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from seed_core import load_quiz_schedule, validate  # noqa: E402

INSTRUCTORS = [
    {"id": "ps", "name": "Peng Shi", "email": "p@usc.edu", "github_org": "USC-DSO-576-PS"},
]
SECTIONS = [
    {
        "id": "mon_wed",
        "instructor_id": "ps",
        "meeting_days": "mon_wed",
        "meeting_time": "14:00",
        "section_number": "16314",
        "label": "Mon/Wed",
        "is_real": True,
    },
    {"id": "debug", "instructor_id": None, "label": "Debug", "is_real": False},
]
SCHEDULE = [
    {
        "instructor_id": "ps",
        "meeting_days": "mon_wed",
        "quiz_number": 1,
        "quiz_date": "2026-08-24",
    },
]


def test_validate_ok() -> None:
    assert validate(INSTRUCTORS, SECTIONS, SCHEDULE) == []


def test_validate_catches_gaps() -> None:
    bad_sections = [{**SECTIONS[0], "instructor_id": "nobody"}]
    errors = validate(INSTRUCTORS, bad_sections, SCHEDULE)
    assert any("unknown instructor" in e for e in errors)

    dup = validate(INSTRUCTORS, SECTIONS, SCHEDULE + SCHEDULE)
    assert any("duplicate quiz_schedule key" in e for e in dup)

    bad_date = [{**SCHEDULE[0], "quiz_date": "08/24/2026"}]
    errors = validate(INSTRUCTORS, SECTIONS, bad_date)
    assert any("not YYYY-MM-DD" in e for e in errors)

    # A real section whose (instructor, days) track has no schedule rows fails.
    errors = validate(INSTRUCTORS, SECTIONS, [])
    assert any("no rows in quiz_schedule.csv" in e for e in errors)


def test_load_quiz_schedule_parses_csv(tmp_path: Path) -> None:
    (tmp_path / "quiz_schedule.csv").write_text(
        "instructor_id,meeting_days,quiz_number,quiz_date\n"
        " ps ,mon_wed, 3 ,2026-09-14\n",
        encoding="utf-8",
    )
    rows = load_quiz_schedule(tmp_path)
    assert rows == [
        {
            "instructor_id": "ps",
            "meeting_days": "mon_wed",
            "quiz_number": 3,
            "quiz_date": "2026-09-14",
        }
    ]


def test_load_quiz_schedule_default_reads_checked_in_data() -> None:
    rows = load_quiz_schedule()  # defaults to data/quiz_schedule.csv
    assert rows, "checked-in data/quiz_schedule.csv must parse to rows"
    assert {"instructor_id", "meeting_days", "quiz_number", "quiz_date"} == set(rows[0])
