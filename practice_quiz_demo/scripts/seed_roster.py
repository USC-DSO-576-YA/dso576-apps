#!/usr/bin/env python3
"""Seed the roster and mint per-week access codes (PRD §13).

Reads roster.csv (name,email), upserts students, generates one unique access
code per student for the given week, and writes codes-week<N>.csv
(name,email,code) for emailing. Idempotent: re-running reuses existing codes.

Usage:
  uv run seed_roster.py --week 1
  uv run seed_roster.py --week 1 --roster roster.csv
"""

from __future__ import annotations

import argparse
import csv
import secrets
from pathlib import Path

from sqlalchemy import text

from db import get_engine, ROOT

# Unambiguous alphabet (no 0/O/1/I/L/U), 8 chars (PRD §16).
ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ"
CODE_LEN = 8


def generate_code() -> str:
    return "".join(secrets.choice(ALPHABET) for _ in range(CODE_LEN))


def get_week_id(conn, week: int) -> str:
    row = conn.execute(
        text("select id from weeks where week_number = :w"), {"w": week}
    ).first()
    if not row:
        raise SystemExit(f"week {week} not found — run seed_questions.py --week {week} first")
    return str(row[0])


def upsert_student(conn, name: str, email: str) -> str:
    row = conn.execute(
        text(
            """
            insert into students (name, email) values (:n, :e)
            on conflict (email) do update set name = excluded.name
            returning id
            """
        ),
        {"n": name, "e": email},
    ).first()
    return str(row[0])


def ensure_code(conn, student_id: str, week_id: str) -> str:
    existing = conn.execute(
        text(
            "select code from access_codes where student_id = :s and week_id = :w"
        ),
        {"s": student_id, "w": week_id},
    ).first()
    if existing:
        return str(existing[0])

    for _ in range(20):
        code = generate_code()
        try:
            conn.execute(
                text(
                    """
                    insert into access_codes (student_id, week_id, code)
                    values (:s, :w, :c)
                    """
                ),
                {"s": student_id, "w": week_id, "c": code},
            )
            return code
        except Exception as e:  # unique violation -> retry
            if "duplicate" not in str(e).lower() and "unique" not in str(e).lower():
                raise
    raise SystemExit("could not mint a unique code after retries")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--week", type=int, required=True)
    ap.add_argument("--roster", default="roster.csv")
    args = ap.parse_args()

    roster_path = ROOT / args.roster
    if not roster_path.exists():
        raise SystemExit(f"roster file not found: {roster_path}")

    with roster_path.open(newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        students = [
            {"name": r["name"].strip(), "email": r["email"].strip()}
            for r in reader
            if r.get("email", "").strip()
        ]
    if not students:
        raise SystemExit("roster is empty")

    engine = get_engine()
    out_rows: list[dict] = []
    with engine.begin() as conn:
        week_id = get_week_id(conn, args.week)
        for s in students:
            sid = upsert_student(conn, s["name"], s["email"])
            code = ensure_code(conn, sid, week_id)
            out_rows.append({"name": s["name"], "email": s["email"], "code": code})

    out_path = ROOT / f"codes-week{args.week}.csv"
    with out_path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=["name", "email", "code"])
        writer.writeheader()
        writer.writerows(out_rows)

    print(f"Seeded {len(out_rows)} students; wrote {out_path}")
    for r in out_rows:
        print(f"  {r['name']:<22} {r['code']}")


if __name__ == "__main__":
    main()
