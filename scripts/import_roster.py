#!/usr/bin/env python3
"""Import a USC roster CSV as the AUTHORITATIVE enrollment (§3.1b Phase 2 / §4/E4).

Reads a USC roster export (columns include the student's USC email, name, and a
section identifier that is the USC *section number*, e.g. 16314 — which maps to our
`sections.section_number`). For each row it:

  * matches/upserts the student by NORMALIZED email (lowercased + trimmed);
  * sets `section_id` AUTHORITATIVELY from the roster (overriding any self-picked
    section a Phase-1 signup chose);
  * mints ONE access code for a new student (code-gen below, formerly in
    seed_roster.py — kept in sync with web/src/lib/core/identity.ts);
  * marks `on_roster=true`.

Then it RECONCILES: any student who is in the DB, is in one of the sections COVERED
BY THIS FILE, but is ABSENT from the file gets `on_roster=false`. This is strictly
SCOPED to the sections the file covers (resolved from the section numbers present) —
students in sections this file does not mention (another instructor's cohort, the
debug section) are NEVER touched. There are NO deletes: departed students are only
flagged.

Idempotent: re-running reuses codes and re-applies the same section assignments.

Column detection is flexible; override with --email-col / --name-col / --section-col
(or --first-col + --last-col to build the name). The section column value is matched
against `sections.section_number`.

Usage:
  uv run import_roster.py --roster roster_usc.csv
  uv run import_roster.py --roster r.csv --email-col "USC Email" --section-col "Class Nbr"
  uv run import_roster.py --roster r.csv --dry-run    # parse + map sections, NO DB
"""

from __future__ import annotations

import argparse
import csv
import json
import secrets
from pathlib import Path

from sqlalchemy import text

from db import REPO, ROOT

SECTIONS_JSON = REPO / "data" / "sections.json"

# Access-code format — MUST stay in sync with web/src/lib/core/identity.ts.
ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ"  # no 0/O/1/I/L/U
CODE_LEN = 8


def generate_code() -> str:
    return "".join(secrets.choice(ALPHABET) for _ in range(CODE_LEN))


def ensure_code(conn, student_id: str) -> str:
    """Return the student's existing access code, minting one if absent.

    Collision handling is exception-free ON PURPOSE: this runs inside the
    import's single transaction, and a raised unique-violation would abort
    that transaction (every later statement fails with InFailedSqlTransaction
    absent a savepoint). `ON CONFLICT (code) DO NOTHING RETURNING code`
    reports a code collision as "no row returned" instead, so we can just
    mint a new code and retry.
    """
    existing = conn.execute(
        text("select code from access_codes where student_id = :s"),
        {"s": student_id},
    ).first()
    if existing:
        return str(existing[0])

    for _ in range(20):
        code = generate_code()
        inserted = conn.execute(
            text(
                "insert into access_codes (student_id, code) values (:s, :c) "
                "on conflict (code) do nothing returning code"
            ),
            {"s": student_id, "c": code},
        ).first()
        if inserted:
            return str(inserted[0])
    raise SystemExit("could not mint a unique code after retries")


# Candidate header names (case-insensitive) when a flag is not given.
EMAIL_HEADERS = ["email", "usc email", "email address", "emailaddress", "e-mail"]
NAME_HEADERS = ["name", "student name", "student", "full name"]
FIRST_HEADERS = ["first name", "first", "firstname", "given name"]
LAST_HEADERS = ["last name", "last", "lastname", "surname", "family name"]
SECTION_HEADERS = [
    "section",
    "section_number",
    "section number",
    "class nbr",
    "class number",
    "class",
    "class section",
]


def norm_email(raw: str | None) -> str:
    return (raw or "").strip().lower()


def _pick(fieldnames: list[str], override: str | None, candidates: list[str]) -> str | None:
    if override:
        # Exact match first, then case-insensitive.
        if override in fieldnames:
            return override
        low = {f.lower(): f for f in fieldnames}
        if override.lower() in low:
            return low[override.lower()]
        raise SystemExit(f"column {override!r} not found; headers are {fieldnames}")
    low = {f.lower().strip(): f for f in fieldnames}
    for c in candidates:
        if c in low:
            return low[c]
    return None


def read_roster(path: Path, args) -> list[dict]:
    if not path.exists():
        raise SystemExit(f"roster file not found: {path}")
    with path.open(newline="", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        fieldnames = [fn for fn in (reader.fieldnames or []) if fn is not None]
        if not fieldnames:
            raise SystemExit("roster CSV has no header row")

        email_col = _pick(fieldnames, args.email_col, EMAIL_HEADERS)
        section_col = _pick(fieldnames, args.section_col, SECTION_HEADERS)
        name_col = _pick(fieldnames, args.name_col, NAME_HEADERS)
        first_col = _pick(fieldnames, args.first_col, FIRST_HEADERS)
        last_col = _pick(fieldnames, args.last_col, LAST_HEADERS)

        if not email_col:
            raise SystemExit(f"could not find an email column; headers are {fieldnames}")
        if not section_col:
            raise SystemExit(f"could not find a section column; headers are {fieldnames}")
        if not name_col and not (first_col or last_col):
            raise SystemExit(f"could not find a name column; headers are {fieldnames}")

        rows: list[dict] = []
        for r in reader:
            email = norm_email(r.get(email_col))
            section_number = (r.get(section_col) or "").strip()
            if name_col:
                name = (r.get(name_col) or "").strip()
            else:
                name = " ".join(
                    part
                    for part in [
                        (r.get(first_col) or "").strip() if first_col else "",
                        (r.get(last_col) or "").strip() if last_col else "",
                    ]
                    if part
                ).strip()
            if not email:
                raise SystemExit(f"roster row missing email: {r!r}")
            if not section_number:
                raise SystemExit(f"roster row missing section number: {r!r}")
            if not name:
                name = email  # last resort so the NOT NULL name is satisfied
            rows.append(
                {"name": name, "email": email, "section_number": section_number}
            )
    if not rows:
        raise SystemExit("roster is empty")
    return rows


def section_map_from_file() -> dict[str, str]:
    """section_number -> section_id, read from data/sections.json (for --dry-run)."""
    with SECTIONS_JSON.open(encoding="utf-8") as f:
        data = json.load(f)
    return {
        str(s["section_number"]): s["id"]
        for s in data
        if s.get("section_number")
    }


def section_map_from_db(conn) -> dict[str, str]:

    return {
        str(r[1]): r[0]
        for r in conn.execute(
            text("select id, section_number from sections where section_number is not null")
        )
    }


def resolve_sections(rows: list[dict], sec_map: dict[str, str]) -> set[str]:
    """Attach section_id to each row; return the set of covered section_ids."""
    covered: set[str] = set()
    for r in rows:
        sid = sec_map.get(r["section_number"])
        if not sid:
            raise SystemExit(
                f"roster references section_number {r['section_number']!r} "
                f"with no matching section (known: {sorted(sec_map)})"
            )
        r["section_id"] = sid
        covered.add(sid)
    return covered


def upsert_roster_student(conn, name: str, email: str, section_id: str) -> str:

    row = conn.execute(
        text(
            """
            insert into students (name, email, section_id, on_roster)
            values (:n, :e, :sec, true)
            on conflict (email) do update set
              name       = excluded.name,
              section_id = excluded.section_id,
              on_roster  = true
            returning id
            """
        ),
        {"n": name, "e": email, "sec": section_id},
    ).first()
    return str(row[0])


def flag_absent(conn, covered: set[str], file_emails: list[str]) -> int:
    """Set on_roster=false for students in a covered section but absent from the file.

    Preview students (preview_owner IS NOT NULL) are never flagged — an
    instructor may have parked their preview student in a covered section.
    """

    result = conn.execute(
        text(
            """
            update students
               set on_roster = false
             where section_id = any(:secs)
               and on_roster = true
               and preview_owner is null
               and (email is null or lower(trim(email)) <> all(:emails))
            """
        ),
        {"secs": list(covered), "emails": file_emails},
    )
    return result.rowcount or 0


def main() -> None:
    ap = argparse.ArgumentParser(
        description="Import a USC roster as the authoritative enrollment."
    )
    ap.add_argument("--roster", default="roster_usc.csv", help="Path to the USC roster CSV.")
    ap.add_argument("--email-col")
    ap.add_argument("--name-col")
    ap.add_argument("--first-col")
    ap.add_argument("--last-col")
    ap.add_argument("--section-col")
    ap.add_argument(
        "--dry-run",
        action="store_true",
        help="Parse the CSV + map sections via data/sections.json; NO DB writes.",
    )
    args = ap.parse_args()

    roster_path = Path(args.roster)
    if not roster_path.is_absolute():
        roster_path = ROOT / args.roster

    rows = read_roster(roster_path, args)

    if args.dry_run:
        covered = resolve_sections(rows, section_map_from_file())
        emails = {r["email"] for r in rows}
        if len(emails) != len(rows):
            print(f"note: {len(rows) - len(emails)} duplicate email(s) in the file")
        print(
            f"dry-run OK: {len(rows)} roster rows, {len(emails)} unique emails, "
            f"covering sections {sorted(covered)} — no DB writes."
        )
        return

    from db import get_engine

    engine = get_engine()
    with engine.begin() as conn:
        sec_map = section_map_from_db(conn)
        covered = resolve_sections(rows, sec_map)

        new_codes = 0
        for r in rows:
            sid = upsert_roster_student(conn, r["name"], r["email"], r["section_id"])
            before = conn.execute(
                text("select 1 from access_codes where student_id=:s"),
                {"s": sid},
            ).first()
            ensure_code(conn, sid)
            if not before:
                new_codes += 1

        file_emails = sorted({r["email"] for r in rows})
        flagged = flag_absent(conn, covered, file_emails)

    print(
        f"imported {len(rows)} roster students into sections {sorted(covered)}; "
        f"minted {new_codes} new access code(s); "
        f"flagged {flagged} absent student(s) on_roster=false."
    )


if __name__ == "__main__":
    main()
