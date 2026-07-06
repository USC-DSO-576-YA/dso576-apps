#!/usr/bin/env python3
"""Import the core CONFIG tables from local files into the DB (§4, round-trip).

Symmetric with export_core.py: it consumes the SAME three file shapes — either the
checked-in `data/*` files or an edited `scripts/out/` export — and UPSERTs them by
key, reusing seed_core's upsert functions:

  <dir>/instructors.json    { id, name, email, github_org, sort_order }
  <dir>/sections.json       { id, instructor_id, meeting_days, meeting_time,
                              section_number, label, is_real, enrollment_open? }
  <dir>/quiz_schedule.csv   instructor_id,meeting_days,quiz_number,quiz_date

Unlike a plain `seed_core.py` re-sync, this path calls `upsert_sections(...,
write_enrollment_open=True)`, so an OFFLINE bulk edit CAN change a section's
`enrollment_open` flag (§2.2/E5). Export first (`export_core.py`) so the flag you
edit reflects live runtime state; a `sections.json` lacking the key defaults the
flag to open on the rows it touches.

DELETES: by DEFAULT there are NONE — a row removed from a file STAYS in the DB.
Pass `--prune` to additionally DELETE rows absent from the files, per-table, in
FK-safe order (quiz_schedule -> sections -> instructors), printing a summary of
exactly what is (or, under --dry-run, would be) deleted. Idempotent.

Usage:
  uv run import_core.py                     # UPSERT from data/ (needs DATABASE_URL)
  uv run import_core.py --from out          # UPSERT from an edited export dir
  uv run import_core.py --prune             # UPSERT, then delete rows absent from files
  uv run import_core.py --dry-run           # parse + VALIDATE the files, NO DB
  uv run import_core.py --dry-run --prune   # also report what --prune WOULD delete (no DB)
"""

from __future__ import annotations

import argparse
import csv
import json
from pathlib import Path

from db import REPO
from seed_core import (
    upsert_instructors,
    upsert_quiz_schedule,
    upsert_sections,
    validate,
)

DEFAULT_DIR = REPO / "data"


# ---------------------------------------------------------------------------
# Directory-parameterized loaders (NO DB) — read either data/ or an export dir.
# ---------------------------------------------------------------------------
def load_instructors(base: Path) -> list[dict]:
    with (base / "instructors.json").open(encoding="utf-8") as f:
        return json.load(f)


def load_sections(base: Path) -> list[dict]:
    with (base / "sections.json").open(encoding="utf-8") as f:
        return json.load(f)


def load_quiz_schedule(base: Path) -> list[dict]:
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
# Prune (optional): delete rows absent from the files, FK-safe.
# ---------------------------------------------------------------------------
def _prune_plan(conn, instructors, sections, schedule) -> dict[str, list]:
    """Return the rows present in the DB but ABSENT from the files, per table."""
    from sqlalchemy import text

    ins_ids = {i["id"] for i in instructors}
    sec_ids = {s["id"] for s in sections}
    sched_keys = {
        (r["instructor_id"], r["meeting_days"], r["quiz_number"]) for r in schedule
    }

    db_ins = [r[0] for r in conn.execute(text("select id from instructors"))]
    db_sec = [r[0] for r in conn.execute(text("select id from sections"))]
    db_sched = [
        (r[0], r[1], int(r[2]))
        for r in conn.execute(
            text("select instructor_id, meeting_days, quiz_number from quiz_schedule")
        )
    ]

    return {
        "instructors": sorted(i for i in db_ins if i not in ins_ids),
        "sections": sorted(s for s in db_sec if s not in sec_ids),
        "quiz_schedule": sorted(k for k in db_sched if k not in sched_keys),
    }


def _print_prune_summary(plan: dict[str, list], will_delete: bool) -> None:
    verb = "DELETING" if will_delete else "would delete"
    total = sum(len(v) for v in plan.values())
    if total == 0:
        print("prune: nothing to delete — DB matches the files.")
        return
    print(f"prune: {verb} {total} row(s) absent from the files:")
    for inst in plan["instructors"]:
        print(f"  - instructors    {inst}")
    for sec in plan["sections"]:
        print(f"  - sections       {sec}")
    for k in plan["quiz_schedule"]:
        print(f"  - quiz_schedule  {k[0]}/{k[1]}/quiz {k[2]}")


def _apply_prune(conn, plan: dict[str, list]) -> None:
    from sqlalchemy import text

    # FK-safe order: schedule (no FK) -> sections (references instructors) ->
    # instructors. A validated file set guarantees any pruned instructor's
    # sections are pruned too, so sections go before instructors.
    for k in plan["quiz_schedule"]:
        conn.execute(
            text(
                "delete from quiz_schedule where instructor_id=:i "
                "and meeting_days=:d and quiz_number=:q"
            ),
            {"i": k[0], "d": k[1], "q": k[2]},
        )
    for sec in plan["sections"]:
        conn.execute(text("delete from sections where id=:id"), {"id": sec})
    for inst in plan["instructors"]:
        conn.execute(text("delete from instructors where id=:id"), {"id": inst})


def main() -> None:
    ap = argparse.ArgumentParser(
        description="Import the core config tables from local files (UPSERT-by-key)."
    )
    ap.add_argument(
        "--from",
        dest="src",
        default=str(DEFAULT_DIR),
        help="Directory holding the three files (default: data/).",
    )
    ap.add_argument(
        "--prune",
        action="store_true",
        help="Also DELETE rows absent from the files (default: no deletes).",
    )
    ap.add_argument(
        "--dry-run",
        action="store_true",
        help="Parse + validate (and report any --prune plan) without touching the DB.",
    )
    args = ap.parse_args()

    base = Path(args.src)
    instructors = load_instructors(base)
    sections = load_sections(base)
    schedule = load_quiz_schedule(base)

    errors = validate(instructors, sections, schedule)
    if errors:
        print("VALIDATION FAILED:")
        for e in errors:
            print(f"  - {e}")
        raise SystemExit(1)

    print(
        f"parsed {len(instructors)} instructors, {len(sections)} sections, "
        f"{len(schedule)} quiz_schedule rows from {base} — validation OK"
    )

    if args.dry_run:
        if args.prune:
            print("dry-run: cannot compute a real prune plan without the DB.")
            print(
                "  (prune deletes DB rows whose key is absent from the files; "
                "run without --dry-run to see/apply it.)"
            )
        print("dry-run: no DB writes.")
        return

    from db import get_engine

    engine = get_engine()
    with engine.begin() as conn:
        # UPSERT first (so a pruned-then-re-added row is corrected, not dropped).
        upsert_instructors(conn, instructors)
        upsert_sections(conn, sections, write_enrollment_open=True)
        upsert_quiz_schedule(conn, schedule)

        if args.prune:
            plan = _prune_plan(conn, instructors, sections, schedule)
            _print_prune_summary(plan, will_delete=True)
            _apply_prune(conn, plan)

    print(
        "imported core: instructors + sections + quiz_schedule "
        "(enrollment_open written)."
    )


if __name__ == "__main__":
    main()
