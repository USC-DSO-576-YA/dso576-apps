#!/usr/bin/env python3
"""Seed the roster and mint per-module access codes (PRD §13).

Reads roster.csv (name,email), upserts students, generates one unique access
code per student for the given module, and writes codes-<slug>.csv
(name,email,code) for emailing. Idempotent: re-running reuses existing codes.

Usage:
  uv run seed_roster.py --module week1
  uv run seed_roster.py --all                     # mint codes for every module
  uv run seed_roster.py --module vibe-coding --roster roster.csv
"""

from __future__ import annotations

import argparse
import csv
import secrets

from sqlalchemy import text

from db import get_engine, ROOT, all_slugs

# Unambiguous alphabet (no 0/O/1/I/L/U), 8 chars (PRD §16).
ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ"
CODE_LEN = 8


def generate_code() -> str:
    return "".join(secrets.choice(ALPHABET) for _ in range(CODE_LEN))


def get_module_id(conn, slug: str) -> str:
    row = conn.execute(
        text("select id from modules where slug = :s"), {"s": slug}
    ).first()
    if not row:
        raise SystemExit(
            f"module '{slug}' not found — run seed_questions.py --module {slug} first"
        )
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


def ensure_code(conn, student_id: str, module_id: str) -> str:
    existing = conn.execute(
        text(
            "select code from access_codes where student_id = :s and module_id = :m"
        ),
        {"s": student_id, "m": module_id},
    ).first()
    if existing:
        return str(existing[0])

    for _ in range(20):
        code = generate_code()
        try:
            conn.execute(
                text(
                    """
                    insert into access_codes (student_id, module_id, code)
                    values (:s, :m, :c)
                    """
                ),
                {"s": student_id, "m": module_id, "c": code},
            )
            return code
        except Exception as e:  # unique violation -> retry
            if "duplicate" not in str(e).lower() and "unique" not in str(e).lower():
                raise
    raise SystemExit("could not mint a unique code after retries")


def read_roster(roster: str) -> list[dict]:
    roster_path = ROOT / roster
    if not roster_path.exists():
        raise SystemExit(f"roster file not found: {roster_path}")
    with roster_path.open(newline="", encoding="utf-8") as f:
        students = [
            {"name": r["name"].strip(), "email": r["email"].strip()}
            for r in csv.DictReader(f)
            if r.get("email", "").strip()
        ]
    if not students:
        raise SystemExit("roster is empty")
    return students


def mint_for_module(conn, slug: str, students: list[dict]) -> None:
    module_id = get_module_id(conn, slug)
    out_rows: list[dict] = []
    for s in students:
        sid = upsert_student(conn, s["name"], s["email"])
        code = ensure_code(conn, sid, module_id)
        out_rows.append({"name": s["name"], "email": s["email"], "code": code})

    out_path = ROOT / f"codes-{slug}.csv"
    with out_path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=["name", "email", "code"])
        writer.writeheader()
        writer.writerows(out_rows)
    print(f"[{slug}] seeded {len(out_rows)} students; wrote {out_path}")
    for r in out_rows:
        print(f"  {r['name']:<22} {r['code']}")


def main() -> None:
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--module", help="Slug of the module to mint codes for.")
    g.add_argument("--all", action="store_true", help="Mint codes for every module.")
    ap.add_argument("--roster", default="roster.csv")
    args = ap.parse_args()

    students = read_roster(args.roster)
    engine = get_engine()
    with engine.begin() as conn:
        # --all walks every SEEDED module (DB), not data files
        slugs = all_slugs(conn) if args.all else [args.module]
        if args.all and not slugs:
            raise SystemExit("no modules seeded yet — run seed_questions.py first.")
        for slug in slugs:
            mint_for_module(conn, slug, students)


if __name__ == "__main__":
    main()
