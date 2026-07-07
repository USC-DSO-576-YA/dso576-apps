#!/usr/bin/env python3
"""Export students + access codes (doubles as the on-screen-code REMINDER list, E1).

Auto-email is out of scope; access codes are shown on screen and this local export
is the instructor's reminder/lookup list. ONE ROW PER student with:

  name, USC email, section (label + rendered day/time), instructor, access_code,
  github_username, repo status (cw_repos.status), and quiz progress — how many
  questions short of the active module's required_count the student is (blank when
  no active module can be resolved).

The active module is coalesce(student.pinned_module_id, section.current_module_id);
progress counts COMMITTED homework items (order_index < required_count). Non-real
sections are excluded by default (--include-debug to keep them); the instructor
PREVIEW students (students.preview_owner is not null) are ALWAYS excluded.

Writes to `scripts/out/students.csv` (gitignored; the filename also matches the
`students*.csv` ignore rule so access codes can never be committed). LOCAL-ONLY.

Usage:
  uv run export_students.py                 # -> scripts/out/students.csv
  uv run export_students.py --out DIR
  uv run export_students.py --include-debug
  uv run export_students.py --dry-run       # compile/import only; NO DB (--dry works too)
"""

from __future__ import annotations

import argparse
import csv
from pathlib import Path

from db import ROOT

DEFAULT_OUT = ROOT / "out"

COLS = [
    "name",
    "email",
    "section",
    "instructor",
    "access_code",
    "github_username",
    "repo_status",
    "active_quiz",
    "required",
    "committed_homework",
    "questions_short",
]

DAYS_LABEL = {"mon_wed": "Mon/Wed", "tue_thu": "Tue/Thu"}

# One indexed read: student core + section + instructor + code + repo + active
# module + committed-homework count (scalar subquery over attempt_items).
STUDENTS_SQL = """
select
  st.name                                             as name,
  st.email                                            as email,
  st.github_username                                  as github_username,
  s.label                                             as section_label,
  s.meeting_days                                      as meeting_days,
  s.meeting_time                                      as meeting_time,
  coalesce(s.is_real, true)                           as is_real,
  ins.name                                            as instructor_name,
  ac.code                                             as access_code,
  cr.status                                           as repo_status,
  m.quiz_number                                       as quiz_number,
  m.required_count                                    as required_count,
  coalesce((
    select count(*)
    from attempt_items ai
    join attempts a on a.id = ai.attempt_id
    where a.student_id = st.id
      and a.module_id  = m.id
      and ai.is_committed
      and ai.order_index < m.required_count
  ), 0)                                               as committed_homework
from students st
  left join sections    s   on s.id  = st.section_id
  left join instructors ins on ins.id = s.instructor_id
  left join access_codes ac on ac.student_id = st.id
  left join cw_repos    cr  on cr.student_id = st.id and cr.kind = '01-onboarding'
  left join modules     m   on m.id = coalesce(st.pinned_module_id, s.current_module_id)
where st.preview_owner is null
order by ins.sort_order nulls last, s.id nulls last, st.name
"""


def format_meeting(meeting_days, meeting_time) -> str:
    days = DAYS_LABEL.get(meeting_days, meeting_days or "")
    time = ""
    if meeting_time and ":" in str(meeting_time):
        try:
            h_str, m = str(meeting_time).split(":")[:2]
            h = int(h_str)
            ampm = "am" if h < 12 else "pm"
            h12 = 12 if h % 12 == 0 else h % 12
            time = f"{h12}:{m} {ampm}"
        except ValueError:
            time = str(meeting_time)
    elif meeting_time:
        time = str(meeting_time)
    return " ".join(p for p in [days, time] if p)


def section_display(label, meeting_days, meeting_time) -> str:
    meeting = format_meeting(meeting_days, meeting_time)
    if label and meeting:
        return f"{label} — {meeting}"
    return label or meeting or ""


def build_rows(conn, include_debug: bool) -> list[dict]:
    from sqlalchemy import text

    out: list[dict] = []
    for r in conn.execute(text(STUDENTS_SQL)):
        if not r.is_real and not include_debug:
            continue
        required = r.required_count
        committed = r.committed_homework
        if required is None:
            short: object = ""
            committed_out: object = ""
        else:
            short = max(0, int(required) - int(committed))
            committed_out = int(committed)
        out.append(
            {
                "name": r.name,
                "email": r.email or "",
                "section": section_display(r.section_label, r.meeting_days, r.meeting_time),
                "instructor": r.instructor_name or "",
                "access_code": r.access_code or "",
                "github_username": r.github_username or "",
                "repo_status": r.repo_status or "",
                "active_quiz": r.quiz_number if r.quiz_number is not None else "",
                "required": required if required is not None else "",
                "committed_homework": committed_out,
                "questions_short": short,
            }
        )
    return out


def main() -> None:
    ap = argparse.ArgumentParser(
        description="Export students + access codes (reminder list) to a local CSV."
    )
    ap.add_argument("--out", default=str(DEFAULT_OUT), help="Output dir (default: scripts/out/).")
    ap.add_argument(
        "--include-debug",
        action="store_true",
        help="Include debug / non-real sections (excluded by default).",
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
        print("export_students: dry mode — compiled OK, no DB connection.")
        return

    from db import get_engine

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    out_path = out_dir / "students.csv"

    engine = get_engine()
    with engine.connect() as conn:
        rows = build_rows(conn, include_debug=args.include_debug)

    with out_path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=COLS)
        w.writeheader()
        for row in rows:
            w.writerow(row)

    print(f"exported {len(rows)} students -> {out_path}")


if __name__ == "__main__":
    main()
