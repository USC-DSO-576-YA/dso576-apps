#!/usr/bin/env python3
"""Export the core CONFIG tables from the DB back to local files (§4, round-trip).

The inverse of seed_core.py / import_core.py: it reads the four core tables and
writes them to `scripts/out/` in the SAME shape as the checked-in `data/*` files,
so the output can be hand-edited and fed straight back in via import_core.py:

  out/instructors.json    { id, name, email, github_org, sort_order }
  out/sections.json       { id, instructor_id, meeting_days, meeting_time,
                            section_number, label, is_real, enrollment_open }
  out/quiz_schedule.csv   instructor_id,meeting_days,quiz_number,quiz_date
  out/calendar.csv        section_id,sort_order,session_label,date_text,unit,note
                          (per-section calendar, consolidation plan §5b; edits
                          flow CSV -> import_core.py, per-section replace)

`sections.json` carries `enrollment_open` (unlike the seed data file, which omits
it as runtime state) precisely so an offline bulk edit round-trips: export the
current flags, edit them, `import_core.py` (which writes enrollment_open) applies
them (§2.2/E5).

READ-ONLY on the DB — only SELECTs. `scripts/out/` is gitignored.

Usage:
  uv run export_core.py             # dump the 3 tables to scripts/out/ (needs DATABASE_URL)
  uv run export_core.py --out DIR   # dump to a different directory
  uv run export_core.py --dry-run   # compile/import only; NO DB connection (--dry works too)
"""

from __future__ import annotations

import argparse
import csv
import json
from pathlib import Path

from db import ROOT

DEFAULT_OUT = ROOT / "out"

INSTRUCTOR_SQL = """
select id, name, email, github_org, sort_order
from instructors
order by sort_order, id
"""

SECTION_SQL = """
select id, label, is_real, instructor_id, meeting_days, meeting_time,
       section_number, enrollment_open
from sections
order by case when instructor_id is null then 1 else 0 end,
         instructor_id nulls last, section_number nulls last, id
"""

SCHEDULE_SQL = """
select instructor_id, meeting_days, quiz_number, quiz_date
from quiz_schedule
order by instructor_id, meeting_days, quiz_number
"""

CALENDAR_SQL = """
select section_id, sort_order, session_label, date_text, unit, note
from calendar_sessions
order by section_id, sort_order
"""


def fetch_instructors(conn) -> list[dict]:
    from sqlalchemy import text

    return [
        {
            "id": r.id,
            "name": r.name,
            "email": r.email,
            "github_org": r.github_org,
            "sort_order": int(r.sort_order),
        }
        for r in conn.execute(text(INSTRUCTOR_SQL))
    ]


def fetch_sections(conn) -> list[dict]:
    from sqlalchemy import text

    return [
        {
            "id": r.id,
            "instructor_id": r.instructor_id,
            "meeting_days": r.meeting_days,
            "meeting_time": r.meeting_time,
            "section_number": r.section_number,
            "label": r.label,
            "is_real": bool(r.is_real),
            "enrollment_open": bool(r.enrollment_open),
        }
        for r in conn.execute(text(SECTION_SQL))
    ]


def fetch_quiz_schedule(conn) -> list[dict]:
    from sqlalchemy import text

    return [
        {
            "instructor_id": r.instructor_id,
            "meeting_days": r.meeting_days,
            "quiz_number": int(r.quiz_number),
            # quiz_date is a datetime.date; render as YYYY-MM-DD to match the file.
            "quiz_date": r.quiz_date.isoformat(),
        }
        for r in conn.execute(text(SCHEDULE_SQL))
    ]


def fetch_calendar(conn) -> list[dict]:
    from sqlalchemy import text

    return [
        {
            "section_id": r.section_id,
            "sort_order": int(r.sort_order),
            "session_label": r.session_label,
            "date_text": r.date_text,
            "unit": r.unit or "",
            "note": r.note or "",
        }
        for r in conn.execute(text(CALENDAR_SQL))
    ]


def write_json(path: Path, rows: list[dict]) -> None:
    with path.open("w", encoding="utf-8") as f:
        json.dump(rows, f, indent=2, ensure_ascii=False)
        f.write("\n")


def write_schedule_csv(path: Path, rows: list[dict]) -> None:
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(
            f, fieldnames=["instructor_id", "meeting_days", "quiz_number", "quiz_date"]
        )
        w.writeheader()
        for r in rows:
            w.writerow(r)


def write_calendar_csv(path: Path, rows: list[dict]) -> None:
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(
            f,
            fieldnames=[
                "section_id",
                "sort_order",
                "session_label",
                "date_text",
                "unit",
                "note",
            ],
        )
        w.writeheader()
        for r in rows:
            w.writerow(r)


def main() -> None:
    ap = argparse.ArgumentParser(
        description="Export the core config tables to editable local files."
    )
    ap.add_argument(
        "--out",
        default=str(DEFAULT_OUT),
        help="Output directory (default: scripts/out/, gitignored).",
    )
    ap.add_argument(
        "--dry-run",
        "--dry",
        dest="dry_run",
        action="store_true",
        help="Compile/import only; do not connect to the DB.",
    )
    args = ap.parse_args()

    if args.dry_run:
        print("export_core: dry mode — compiled OK, no DB connection.")
        return

    from db import get_engine

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)

    engine = get_engine()
    with engine.connect() as conn:
        instructors = fetch_instructors(conn)
        sections = fetch_sections(conn)
        schedule = fetch_quiz_schedule(conn)
        calendar = fetch_calendar(conn)

    write_json(out_dir / "instructors.json", instructors)
    write_json(out_dir / "sections.json", sections)
    write_schedule_csv(out_dir / "quiz_schedule.csv", schedule)
    write_calendar_csv(out_dir / "calendar.csv", calendar)

    print(
        f"exported {len(instructors)} instructors, {len(sections)} sections, "
        f"{len(schedule)} quiz_schedule rows, {len(calendar)} calendar rows "
        f"-> {out_dir}"
    )
    print("edit these and feed them back with: uv run import_core.py --from " + str(out_dir))


if __name__ == "__main__":
    main()
