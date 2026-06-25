#!/usr/bin/env python3
"""Seed the roster and mint ONE personal access code per student (v2).

Reads roster.csv (name,email,section), upserts students into their section, mints
exactly one unique code each (module-independent), and writes codes.csv
(name,email,section,code) for distribution. Idempotent: re-running reuses codes.

`section` must be one of: mon_wed, tue_thu. (Debug students are seeded separately
by seed_debug_codes.py.) Sections must already exist (created by the v2 migration).

Usage:
  uv run seed_roster.py
  uv run seed_roster.py --roster roster.csv
"""

from __future__ import annotations

import argparse
import csv
import secrets

from sqlalchemy import text

from db import get_engine, ROOT

ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ"  # no 0/O/1/I/L/U
CODE_LEN = 8
VALID_SECTIONS = {"mon_wed", "tue_thu"}


def generate_code() -> str:
    return "".join(secrets.choice(ALPHABET) for _ in range(CODE_LEN))


def upsert_student(conn, name: str, email: str | None, section: str) -> str:
    if email:
        row = conn.execute(
            text(
                """
                insert into students (name, email, section_id)
                values (:n, :e, :sec)
                on conflict (email)
                  do update set name = excluded.name, section_id = excluded.section_id
                returning id
                """
            ),
            {"n": name, "e": email, "sec": section},
        ).first()
    else:
        row = conn.execute(
            text(
                "insert into students (name, email, section_id) values (:n, null, :sec) returning id"
            ),
            {"n": name, "sec": section},
        ).first()
    return str(row[0])


def ensure_code(conn, student_id: str) -> str:
    existing = conn.execute(
        text("select code from access_codes where student_id = :s"),
        {"s": student_id},
    ).first()
    if existing:
        return str(existing[0])

    for _ in range(20):
        code = generate_code()
        try:
            conn.execute(
                text("insert into access_codes (student_id, code) values (:s, :c)"),
                {"s": student_id, "c": code},
            )
            return code
        except Exception as e:  # unique violation -> retry (code) or re-read (student)
            msg = str(e).lower()
            if "duplicate" not in msg and "unique" not in msg:
                raise
            again = conn.execute(
                text("select code from access_codes where student_id = :s"),
                {"s": student_id},
            ).first()
            if again:
                return str(again[0])
    raise SystemExit("could not mint a unique code after retries")


def read_roster(roster: str) -> list[dict]:
    roster_path = ROOT / roster
    if not roster_path.exists():
        raise SystemExit(f"roster file not found: {roster_path}")
    rows: list[dict] = []
    with roster_path.open(newline="", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            name = (r.get("name") or "").strip()
            section = (r.get("section") or "").strip()
            email = (r.get("email") or "").strip() or None
            if not name or section not in VALID_SECTIONS:
                raise SystemExit(
                    f"bad roster row {r!r}: need name and section in {sorted(VALID_SECTIONS)}"
                )
            rows.append({"name": name, "email": email, "section": section})
    if not rows:
        raise SystemExit("roster is empty")
    return rows


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--roster", default="roster.csv")
    args = ap.parse_args()

    students = read_roster(args.roster)
    engine = get_engine()
    out_rows: list[dict] = []
    with engine.begin() as conn:
        for s in students:
            sid = upsert_student(conn, s["name"], s["email"], s["section"])
            code = ensure_code(conn, sid)
            out_rows.append({**s, "code": code})

    out_path = ROOT / "codes.csv"
    with out_path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=["name", "email", "section", "code"])
        writer.writeheader()
        for r in out_rows:
            writer.writerow({**r, "email": r["email"] or ""})
    print(f"seeded {len(out_rows)} students; wrote {out_path}")
    for r in out_rows:
        print(f"  {r['name']:<22} {r['section']:<8} {r['code']}")


if __name__ == "__main__":
    main()
