#!/usr/bin/env python3
"""Seed the multi-instructor CORE from the checked-in data files (§4, D4).

Reads the three canonical, human-editable data files and UPSERTs them into the DB
in FK-safe order (instructors -> sections -> quiz_schedule):

  data/instructors.json    { id, name, email, github_org, sort_order }
  data/sections.json       { id, instructor_id, meeting_days, meeting_time,
                             section_number, label, is_real }
  data/quiz_schedule.csv   instructor_id,meeting_days,quiz_number,quiz_date  (39 rows)

Workflow is "edit file -> run sync -> DB updated"; nobody hand-edits the DB. The
upserts are idempotent and correct values on re-sync (do-update-set the mutable
columns), and there are NO silent deletes — a row removed from a file stays in the
DB (there is no --prune here; deletion is a deliberate, separate action).

`enrollment_open` is RUNTIME state (live-toggled per section by the admin), so by
DEFAULT this seeder does NOT write it (write_enrollment_open=False) — a plain
re-sync must never reopen a section an instructor closed (§2.2). Pass
`--write-enrollment-open` to include it (the round-trip import_core.py path, E5) —
and even then the write is PRESENCE-AWARE: only section rows that explicitly carry
the `enrollment_open` key are written; rows without it leave the DB flag alone.
The shared `upsert_sections(..., write_enrollment_open=...)` function is the single
choke point seed_core and import_core share (the flag makes the divergence
intentional and testable).

Usage:
  uv run seed_core.py                        # UPSERT into DB (needs DATABASE_URL)
  uv run seed_core.py --write-enrollment-open
  uv run seed_core.py --dry-run              # parse + VALIDATE the files, NO DB
"""

from __future__ import annotations

import argparse
import csv
import json
from datetime import datetime
from pathlib import Path

from db import REPO

DATA_DIR = REPO / "data"
INSTRUCTORS_JSON = DATA_DIR / "instructors.json"
SECTIONS_JSON = DATA_DIR / "sections.json"


# ---------------------------------------------------------------------------
# Pure loaders (NO DB) — usable under --dry-run and from tests.
# ---------------------------------------------------------------------------
def load_instructors() -> list[dict]:
    with INSTRUCTORS_JSON.open(encoding="utf-8") as f:
        return json.load(f)


def load_sections() -> list[dict]:
    with SECTIONS_JSON.open(encoding="utf-8") as f:
        return json.load(f)


def load_quiz_schedule(base: Path = DATA_DIR) -> list[dict]:
    """Parse <base>/quiz_schedule.csv. THE canonical loader — import_core.py
    reuses it with an export dir; the default reads the checked-in data/."""
    rows: list[dict] = []
    with (base / "quiz_schedule.csv").open(newline="", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            rows.append(
                {
                    "instructor_id": (r.get("instructor_id") or "").strip(),
                    "meeting_days": (r.get("meeting_days") or "").strip(),
                    "quiz_number": int((r.get("quiz_number") or "").strip()),
                    "quiz_date": (r.get("quiz_date") or "").strip(),
                }
            )
    return rows


# ---------------------------------------------------------------------------
# Validation (NO DB) — internal consistency of the three files.
# ---------------------------------------------------------------------------
def validate(
    instructors: list[dict], sections: list[dict], schedule: list[dict]
) -> list[str]:
    errors: list[str] = []

    ins_ids: set[str] = set()
    if not instructors:
        errors.append("instructors.json is empty")
    for i in instructors:
        for k in ("id", "name", "github_org"):
            if not i.get(k):
                errors.append(f"instructor {i.get('id')!r} missing {k}")
        if i.get("id"):
            ins_ids.add(i["id"])

    sec_ids: set[str] = set()
    real_tracks: set[tuple[str, str]] = set()
    for s in sections:
        sid = s.get("id")
        if not sid:
            errors.append(f"section missing id: {s!r}")
            continue
        sec_ids.add(sid)
        if not s.get("label"):
            errors.append(f"section {sid!r} missing label")
        if not isinstance(s.get("is_real"), bool):
            errors.append(f"section {sid!r} is_real must be a boolean")
        iid = s.get("instructor_id")
        if iid is not None and iid not in ins_ids:
            errors.append(f"section {sid!r} references unknown instructor {iid!r}")
        if s.get("is_real"):
            for k in ("instructor_id", "meeting_days", "meeting_time"):
                if not s.get(k):
                    errors.append(f"real section {sid!r} missing {k}")
            if s.get("instructor_id") and s.get("meeting_days"):
                real_tracks.add((s["instructor_id"], s["meeting_days"]))

    seen_keys: set[tuple[str, str, int]] = set()
    sched_tracks: set[tuple[str, str]] = set()
    for r in schedule:
        iid, md, qn = r["instructor_id"], r["meeting_days"], r["quiz_number"]
        if iid not in ins_ids:
            errors.append(f"quiz_schedule row references unknown instructor {iid!r}")
        if not md:
            errors.append(f"quiz_schedule row missing meeting_days: {r!r}")
        key = (iid, md, qn)
        if key in seen_keys:
            errors.append(f"duplicate quiz_schedule key {key!r}")
        seen_keys.add(key)
        sched_tracks.add((iid, md))
        try:
            datetime.strptime(r["quiz_date"], "%Y-%m-%d")
        except ValueError:
            errors.append(
                f"quiz_schedule {key!r} quiz_date {r['quiz_date']!r} is not YYYY-MM-DD"
            )

    # Every real section must have a schedule track it can resolve against.
    for track in sorted(real_tracks):
        if track not in sched_tracks:
            errors.append(
                f"real section track {track!r} has no rows in quiz_schedule.csv"
            )

    return errors


# ---------------------------------------------------------------------------
# Upserts (DB) — FK-safe order; idempotent; do-update-set mutable columns.
# ---------------------------------------------------------------------------
def upsert_instructors(conn, instructors: list[dict]) -> None:
    from sqlalchemy import text

    for i in instructors:
        conn.execute(
            text(
                """
                insert into instructors (id, name, email, github_org, sort_order)
                values (:id, :name, :email, :github_org, :sort_order)
                on conflict (id) do update set
                  name       = excluded.name,
                  email      = excluded.email,
                  github_org = excluded.github_org,
                  sort_order = excluded.sort_order
                """
            ),
            {
                "id": i["id"],
                "name": i["name"],
                "email": i.get("email"),
                "github_org": i["github_org"],
                "sort_order": int(i.get("sort_order", 0)),
            },
        )


def upsert_sections(
    conn, sections: list[dict], write_enrollment_open: bool = False
) -> None:
    """UPSERT sections. `current_module_id` is NEVER touched (runtime state).

    `enrollment_open` is written only when write_enrollment_open=True AND the
    section dict actually carries the key (PRESENCE-AWARE): the import path is
    fed either an export_core.py dump (which always includes the flag) or the
    checked-in data/sections.json (which omits it as runtime state). A row
    without the key leaves the DB value untouched — so e.g. the documented
    calendar-edit workflow (`import_core.py` against data/) can never silently
    re-open a section an instructor locked (§2.2). Otherwise the column is set
    on INSERT via the DB default and excluded from the do-update-set.
    """
    from sqlalchemy import text

    for s in sections:
        params = {
            "id": s["id"],
            "label": s["label"],
            "is_real": bool(s["is_real"]),
            "instructor_id": s.get("instructor_id"),
            "meeting_days": s.get("meeting_days"),
            "meeting_time": s.get("meeting_time"),
            "section_number": s.get("section_number"),
        }
        if write_enrollment_open and "enrollment_open" in s:
            params["enrollment_open"] = bool(s["enrollment_open"])
            conn.execute(
                text(
                    """
                    insert into sections
                      (id, label, is_real, instructor_id, meeting_days,
                       meeting_time, section_number, enrollment_open)
                    values
                      (:id, :label, :is_real, :instructor_id, :meeting_days,
                       :meeting_time, :section_number, :enrollment_open)
                    on conflict (id) do update set
                      label          = excluded.label,
                      is_real        = excluded.is_real,
                      instructor_id  = excluded.instructor_id,
                      meeting_days   = excluded.meeting_days,
                      meeting_time   = excluded.meeting_time,
                      section_number = excluded.section_number,
                      enrollment_open = excluded.enrollment_open
                    """
                ),
                params,
            )
        else:
            conn.execute(
                text(
                    """
                    insert into sections
                      (id, label, is_real, instructor_id, meeting_days,
                       meeting_time, section_number)
                    values
                      (:id, :label, :is_real, :instructor_id, :meeting_days,
                       :meeting_time, :section_number)
                    on conflict (id) do update set
                      label          = excluded.label,
                      is_real        = excluded.is_real,
                      instructor_id  = excluded.instructor_id,
                      meeting_days   = excluded.meeting_days,
                      meeting_time   = excluded.meeting_time,
                      section_number = excluded.section_number
                    """
                ),
                params,
            )


def upsert_quiz_schedule(conn, schedule: list[dict]) -> None:
    from sqlalchemy import text

    for r in schedule:
        conn.execute(
            text(
                """
                insert into quiz_schedule (instructor_id, meeting_days, quiz_number, quiz_date)
                values (:instructor_id, :meeting_days, :quiz_number, :quiz_date)
                on conflict (instructor_id, meeting_days, quiz_number) do update set
                  quiz_date = excluded.quiz_date
                """
            ),
            r,
        )


def main() -> None:
    ap = argparse.ArgumentParser(description="Seed the multi-instructor core from data files.")
    ap.add_argument(
        "--dry-run",
        action="store_true",
        help="Parse + validate the data files without touching the DB.",
    )
    ap.add_argument(
        "--write-enrollment-open",
        action="store_true",
        help="Also write sections.enrollment_open (round-trip import path; default off).",
    )
    args = ap.parse_args()

    instructors = load_instructors()
    sections = load_sections()
    schedule = load_quiz_schedule()

    errors = validate(instructors, sections, schedule)
    if errors:
        print("VALIDATION FAILED:")
        for e in errors:
            print(f"  - {e}")
        raise SystemExit(1)

    print(
        f"parsed {len(instructors)} instructors, {len(sections)} sections, "
        f"{len(schedule)} quiz_schedule rows — validation OK"
    )

    if args.dry_run:
        print("dry-run: no DB writes.")
        return

    from db import get_engine

    engine = get_engine()
    with engine.begin() as conn:
        upsert_instructors(conn, instructors)
        upsert_sections(conn, sections, write_enrollment_open=args.write_enrollment_open)
        upsert_quiz_schedule(conn, schedule)

    print(
        "seeded core: instructors + sections + quiz_schedule "
        "(enrollment_open "
        f"{'written where the file carries it' if args.write_enrollment_open else 'preserved'})."
    )


if __name__ == "__main__":
    main()
