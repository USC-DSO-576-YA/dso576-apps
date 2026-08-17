#!/usr/bin/env python3
"""THE account minter — provision access codes, N per section.

An account here is ANONYMOUS: a public HANDLE (`S-` + 6) + a secret 12-char
CODE, and nothing else. This repo never sees a name, an email, or a GitHub
username (2026-08-17: the roster desk `mint_accounts.py`, with its roster CSV,
name↔handle mapping and mail-merge, was DELETED for exactly that reason).

Who gets which code is decided OUTSIDE this repo: the instructor takes the
generated pack and emails each student their handle + code from their own
roster, on USC systems. The DB therefore holds only handle + section +
`created_on`, and the app shows the student their handle so they can confirm
which account they are in.

Each provisioned account is a normal account: DB rows in `accounts` (handle,
section_id, created_on) + `access_codes` (the 12-char secret). Login,
participation and quizzes work the moment the code reaches its student.

Output: ONE csv (`--out`, default `scripts/codes-<today>.csv`) with
  section_id, section_number, section_label, handle, code
rows GROUPED by section and SHUFFLED within each section (SystemRandom), so no
mint order survives into the pack. The file is gitignored
(`**/scripts/codes*.csv`) — it holds live credentials; keep it where secrets are
kept, and never commit it.

Guards:
  DRY RUN by DEFAULT — prints the plan; nothing is written. --apply executes.
  An existing --out file is NEVER overwritten (that file may be the only
  record of already-provisioned codes). --count above 200/section needs
  --force. The CSV is written INSIDE the DB transaction, so a failed write
  rolls the accounts back — no code is ever minted without landing in the file.

This script only ADDS accounts; re-running tops a section up rather than
replacing it. Unclaimed (never-signed-in) leftovers should be deleted after the
add/drop deadline — see docs/OPERATIONS.md §4.

Usage:
  uv run provision_codes.py --count 65                     # dry run, all real sections
  uv run provision_codes.py --count 65 --apply
  uv run provision_codes.py --count 10 --sections ya_a --apply --out out/topup.csv
"""

from __future__ import annotations

import argparse
import csv
import json
import secrets
from datetime import date
from pathlib import Path

from db import REPO, ROOT
from identifiers import RESERVED_HANDLES, format_code, generate_code, generate_handle

SECTIONS_JSON = REPO / "data" / "sections.json"
CODE_COLS = ["section_id", "section_number", "section_label", "handle", "code"]
MAX_PER_SECTION = 200  # sanity ceiling; --force overrides


# ---------------------------------------------------------------------------
# Minting primitives (formerly shared with the deleted roster desk
# mint_accounts.py — 2026-08-17: this script is now the ONE account minter).
# ---------------------------------------------------------------------------
def assign_handles(n: int, taken: set[str], generator=generate_handle) -> list[str]:
    """Return n fresh handles not in `taken` (grows `taken`). The DB unique
    index is the real backstop; this pre-dedupes within a batch."""
    out: list[str] = []
    for _ in range(n):
        for _try in range(50):
            h = generator()
            if h not in taken:
                taken.add(h)
                out.append(h)
                break
        else:
            raise SystemExit("could not assign a unique handle after retries")
    return out


def insert_account(conn, handle: str, section_id: str, today: date) -> str:
    from sqlalchemy import text

    row = conn.execute(
        text(
            "insert into accounts (handle, section_id, created_on) "
            "values (:h, :s, :d) returning id"
        ),
        {"h": handle, "s": section_id, "d": today},
    ).first()
    return str(row[0])


def mint_code(conn, account_id: str) -> str:
    """Insert a fresh code, retrying against the unique index."""
    from sqlalchemy import text

    for _ in range(20):
        code = generate_code()
        row = conn.execute(
            text(
                "insert into access_codes (account_id, code) values (:a, :c) "
                "on conflict (code) do nothing returning code"
            ),
            {"a": account_id, "c": code},
        ).first()
        if row:
            return str(row[0])
    raise SystemExit("could not mint a unique code after retries")


def fetch_db_handles(conn) -> set[str]:
    """Every non-preview handle already in the DB (the collision set)."""
    from sqlalchemy import text

    return {
        str(r[0])
        for r in conn.execute(
            text("select handle from accounts where preview_owner is null")
        )
    }


# ---------------------------------------------------------------------------
# Sections.
# ---------------------------------------------------------------------------
def load_sections(path: Path = SECTIONS_JSON) -> list[dict]:
    """The REAL sections from data/sections.json, in file order."""
    with path.open(encoding="utf-8") as f:
        return [s for s in json.load(f) if s.get("is_real")]


def select_sections(sections: list[dict], wanted: str | None) -> list[dict]:
    """PURE: `wanted` = comma-separated section ids (default: all real ones)."""
    if not wanted:
        return sections
    by_id = {s["id"]: s for s in sections}
    ids = [w.strip() for w in wanted.split(",") if w.strip()]
    unknown = [i for i in ids if i not in by_id]
    if unknown:
        raise SystemExit(
            f"unknown section id(s) {unknown} — real sections are {sorted(by_id)}"
        )
    return [by_id[i] for i in ids]


# ---------------------------------------------------------------------------
# The plan (PURE).
# ---------------------------------------------------------------------------
def build_plan(sections: list[dict], count: int, existing: dict[str, int]) -> list[dict]:
    """PURE: [{section, count, existing}] — this script only ADDS accounts."""
    return [
        {"section": s, "count": count, "existing": existing.get(s["id"], 0)}
        for s in sections
    ]


def print_plan(plan: list[dict], out_path: Path) -> None:
    total = sum(p["count"] for p in plan)
    print(f"provision plan: {total} new access code(s) across {len(plan)} section(s)")
    for p in plan:
        s = p["section"]
        print(
            f"  + {p['count']:>3} for {s['id']:<8} ({s.get('section_number', '?')}, "
            f"{s.get('label', '')}) — {p['existing']} existing account(s) -> "
            f"{p['existing'] + p['count']}"
        )
    print(f"  csv -> {out_path}")


# ---------------------------------------------------------------------------
# Rows + CSV.
# ---------------------------------------------------------------------------
def build_rows(section: dict, credentials: list[tuple[str, str]]) -> list[dict]:
    """PURE: [(handle, code)] -> CSV rows, SHUFFLED (cryptographic RNG).

    The pack must carry no order: mint order, handle order and code order all
    leak nothing about a person, but a shuffled pack also cannot be re-derived
    from a re-run, which is what makes "hand the next card to the next student"
    safe to do in any order.
    """
    rows = [
        {
            "section_id": section["id"],
            "section_number": section.get("section_number", ""),
            "section_label": section.get("label", ""),
            "handle": handle,
            "code": format_code(code),
        }
        for handle, code in credentials
    ]
    secrets.SystemRandom().shuffle(rows)
    return rows


def write_codes_csv(path: Path, rows: list[dict]) -> None:
    """Write the card pack. Refuses to overwrite an existing file."""
    if path.exists():
        raise SystemExit(
            f"{path} already exists — refusing to overwrite a code file "
            "(it may be the only record of codes already in the DB). "
            "Pass a different --out."
        )
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=CODE_COLS)
        w.writeheader()
        for r in rows:
            w.writerow({k: r.get(k, "") for k in CODE_COLS})


# ---------------------------------------------------------------------------
# DB apply.
# ---------------------------------------------------------------------------
def existing_counts(conn) -> dict[str, int]:
    """{section_id -> non-preview account count} (the plan's "existing")."""
    from sqlalchemy import text

    return {
        str(r["section_id"]): int(r["n"])
        for r in conn.execute(
            text(
                "select section_id, count(*) as n from accounts "
                "where preview_owner is null and section_id is not null "
                "group by section_id"
            )
        ).mappings()
    }


def provision(conn, plan: list[dict], *, today: date) -> list[dict]:
    """Mint the pool and return the shuffled CSV rows (grouped by section).

    Handles are pre-deduped against every handle already in the DB AND the
    reserved preview handles (fetch_db_handles excludes preview rows, so the two
    instructor previews are seeded explicitly); the unique indexes on
    accounts.handle / access_codes.code are the real backstop.
    """
    taken = fetch_db_handles(conn) | set(RESERVED_HANDLES)
    rows: list[dict] = []
    for entry in plan:
        section = entry["section"]
        handles = assign_handles(entry["count"], taken)
        credentials: list[tuple[str, str]] = []
        for handle in handles:
            acct_id = insert_account(conn, handle, section["id"], today)
            credentials.append((handle, mint_code(conn, acct_id)))
        rows.extend(build_rows(section, credentials))
    return rows


# ---------------------------------------------------------------------------
def main() -> None:
    ap = argparse.ArgumentParser(
        description="Pre-provision unassigned access codes (a card pack per section)."
    )
    ap.add_argument("--count", type=int, default=65,
                    help="Codes to provision per section (default: 65).")
    ap.add_argument("--sections",
                    help="Comma-separated section ids (default: every real section).")
    ap.add_argument("--out", help=f"CSV path (default: {ROOT}/codes-<today>.csv).")
    ap.add_argument("--apply", action="store_true", help="Execute (default: dry run).")
    ap.add_argument("--force", action="store_true",
                    help=f"Allow --count above {MAX_PER_SECTION}.")
    args = ap.parse_args()

    if args.count < 1:
        raise SystemExit("--count must be at least 1.")
    if args.count > MAX_PER_SECTION and not args.force:
        raise SystemExit(
            f"--count {args.count} exceeds {MAX_PER_SECTION}/section — pass --force "
            "if that is really intended."
        )

    today = date.today()
    sections = select_sections(load_sections(), args.sections)
    out_path = Path(args.out) if args.out else ROOT / f"codes-{today.isoformat()}.csv"
    if out_path.exists():
        raise SystemExit(f"{out_path} already exists — refusing to overwrite. Pass --out.")

    from db import get_engine

    engine = get_engine()
    with engine.connect() as conn:
        existing = existing_counts(conn)
    plan = build_plan(sections, args.count, existing)
    print_plan(plan, out_path)

    if not args.apply:
        print("dry run — re-run with --apply to execute. No DB writes, no file written.")
        return

    with engine.begin() as conn:
        rows = provision(conn, plan, today=today)
        # Inside the transaction on purpose: if the file cannot be written the
        # accounts roll back, so a minted code never exists without a record.
        write_codes_csv(out_path, rows)

    where = out_path.resolve()
    if where.is_relative_to(REPO):
        where = where.relative_to(REPO)
    print(
        f"applied: provisioned {len(rows)} account(s) across {len(plan)} section(s); "
        f"codes -> {where} (gitignored — live credentials, never commit)."
    )


if __name__ == "__main__":
    main()
