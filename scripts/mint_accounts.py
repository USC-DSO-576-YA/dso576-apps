#!/usr/bin/env python3
"""THE account desk (FERPA plan §5.3) — mint pseudonymous accounts from the
official roster, on the USC laptop, before term.

An account is a random public HANDLE (`S-` + 6) + a secret 12-char access
CODE. The handle↔person mapping lives ONLY in the canonical mapping file on
USC OneDrive (name, email, section, handle, status — NEVER codes). The DB
receives only handle + section + a Pacific `created_on` date (+ the code).

Inputs:
  --roster ROSTER.csv    official export; column-mapping flags --col-name /
                         --col-email / --col-section (sensible header defaults).
                         The section value is matched to sections.section_number
                         (data/sections.json) or accepted as a section id.
  --mapping MAP.csv      the canonical mapping (name,email,section,handle,status).
                         Rows are NEVER removed; a drop flips status to
                         "dropped <date>"; a re-appearing person REACTIVATES the
                         SAME handle.

Modes:
  (default) initial MINT — mint accounts for roster people not yet mapped; apply
            section moves; NO drops.
  --sync    three-way reconciliation (roster ↔ mapping ↔ DB) FIRST — HARD STOPS
            on orphan DB accounts (unrecorded admin Add) / active mapping rows
            with no DB account / forked mapping — then mint + moves + drop
            CANDIDATES (status flip only). --apply-drops also DELETES dropped
            accounts (use only after the USC add/drop deadline).
  --rebuild recreate ALL accounts from the mapping (same handles, fresh codes) —
            the catastrophic-DB-loss recovery (plan §2.8). Emits one merge file.

Guards:
  DRY RUN by DEFAULT — prints the change plan; nothing is written. --apply
  executes. MASS-CHANGE guard: if moves+drops exceed ~10% of a section it
  refuses without --force ("a wrong section column shows up here as mass moves").

Outputs (on --apply): the updated mapping file (rows never removed); a mail-
merge CSV (email,handle,code,instructions) in --merge-out; a printed code-card
file for accounts that have never signed in (first_login_on IS NULL); per-
section lookup sheets (handle↔name, both sort orders) shared per-instructor via
OneDrive.

Usage:
  uv run mint_accounts.py --roster r.csv --mapping map.csv               # dry run
  uv run mint_accounts.py --roster r.csv --mapping map.csv --apply       # initial mint
  uv run mint_accounts.py --roster r.csv --mapping map.csv --sync --apply
  uv run mint_accounts.py --roster r.csv --mapping map.csv --sync --apply --apply-drops
  uv run mint_accounts.py --mapping map.csv --rebuild --apply
"""

from __future__ import annotations

import argparse
import csv
import json
from datetime import date
from pathlib import Path

from db import REPO, ROOT
from identifiers import format_code, generate_code, generate_handle

SECTIONS_JSON = REPO / "data" / "sections.json"
MAPPING_COLS = ["name", "email", "section", "handle", "status"]
STATUS_ACTIVE = "active"

MERGE_INSTRUCTIONS = (
    "Sign in at the course app with this 12-character access code (search your "
    "USC inbox for 'DSO-576 access code'). Your handle is your public name."
)

# Candidate headers (case-insensitive) when a --col flag is not given.
NAME_HEADERS = ["name", "student name", "student", "full name"]
EMAIL_HEADERS = ["email", "usc email", "email address", "emailaddress", "e-mail"]
SECTION_HEADERS = [
    "section", "section_number", "section number", "class nbr",
    "class number", "class", "class section", "section id",
]


# ---------------------------------------------------------------------------
# Small pure helpers.
# ---------------------------------------------------------------------------
def norm_email(raw: str | None) -> str:
    return (raw or "").strip().lower()


def is_dropped(status: str | None) -> bool:
    return (status or "").strip().lower().startswith("dropped")


def dropped_status(today: date) -> str:
    return f"dropped {today.isoformat()}"


# ---------------------------------------------------------------------------
# Section resolution (roster/mapping "section" -> canonical section id).
# ---------------------------------------------------------------------------
def load_section_maps(path: Path = SECTIONS_JSON) -> tuple[set[str], dict[str, str]]:
    """Return (known section ids, {section_number -> section_id})."""
    with path.open(encoding="utf-8") as f:
        data = json.load(f)
    ids = {s["id"] for s in data}
    by_number = {str(s["section_number"]): s["id"] for s in data if s.get("section_number")}
    return ids, by_number


def resolve_section(raw: str, ids: set[str], by_number: dict[str, str]) -> str:
    """A section value is a section id if known, else a section_number to map."""
    value = (raw or "").strip()
    if value in ids:
        return value
    if value in by_number:
        return by_number[value]
    raise SystemExit(
        f"roster section {raw!r} matches no section id or section_number "
        f"(known ids: {sorted(ids)}; numbers: {sorted(by_number)})"
    )


# ---------------------------------------------------------------------------
# Roster + mapping IO.
# ---------------------------------------------------------------------------
def _pick(fieldnames: list[str], override: str | None, candidates: list[str]) -> str | None:
    if override:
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


def read_roster(path: Path, col_name, col_email, col_section) -> list[dict]:
    """Parse the official roster to [{name, email, section}] (email normalized).

    Section is the RAW value (resolved to a section id later).
    """
    if not path.exists():
        raise SystemExit(f"roster file not found: {path}")
    with path.open(newline="", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        fieldnames = [fn for fn in (reader.fieldnames or []) if fn is not None]
        if not fieldnames:
            raise SystemExit("roster CSV has no header row")
        name_c = _pick(fieldnames, col_name, NAME_HEADERS)
        email_c = _pick(fieldnames, col_email, EMAIL_HEADERS)
        section_c = _pick(fieldnames, col_section, SECTION_HEADERS)
        if not email_c:
            raise SystemExit(f"could not find an email column; headers are {fieldnames}")
        if not section_c:
            raise SystemExit(f"could not find a section column; headers are {fieldnames}")
        rows: list[dict] = []
        for r in reader:
            email = norm_email(r.get(email_c))
            section = (r.get(section_c) or "").strip()
            name = (r.get(name_c) or "").strip() if name_c else ""
            if not email:
                raise SystemExit(f"roster row missing email: {r!r}")
            if not section:
                raise SystemExit(f"roster row missing section: {r!r}")
            rows.append({"name": name or email, "email": email, "section": section})
    if not rows:
        raise SystemExit("roster is empty")
    return rows


def dedup_roster(rows: list[dict]) -> tuple[list[dict], int]:
    """Collapse duplicate-email roster rows to the LAST occurrence; return the
    deduped list + the count of duplicates dropped."""
    by_email: dict[str, dict] = {}
    for r in rows:
        by_email[r["email"]] = r
    return list(by_email.values()), len(rows) - len(by_email)


def read_mapping(path: Path) -> list[dict]:
    """Parse the canonical mapping CSV (never carries codes)."""
    if not path.exists():
        return []
    with path.open(newline="", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        fieldnames = reader.fieldnames or []
        missing = [c for c in ("email", "handle", "status") if c not in fieldnames]
        if missing:
            raise SystemExit(
                f"mapping {path.name} is malformed — missing column(s) {missing}; "
                f"headers are {fieldnames}"
            )
        return [
            {
                "name": (r.get("name") or "").strip(),
                "email": norm_email(r.get("email")),
                "section": (r.get("section") or "").strip(),
                "handle": (r.get("handle") or "").strip(),
                "status": (r.get("status") or "").strip() or STATUS_ACTIVE,
            }
            for r in reader
        ]


def validate_mapping(mapping: list[dict]) -> None:
    """Refuse a malformed / forked mapping (plan §5.3 hard stops)."""
    seen_email: dict[str, int] = {}
    seen_handle: dict[str, int] = {}
    for i, m in enumerate(mapping, start=2):  # header = line 1
        if not m["email"] or not m["handle"]:
            raise SystemExit(f"mapping line {i}: row missing email or handle: {m!r}")
        seen_email[m["email"]] = seen_email.get(m["email"], 0) + 1
        seen_handle[m["handle"]] = seen_handle.get(m["handle"], 0) + 1
    dup_email = sorted(e for e, n in seen_email.items() if n > 1)
    dup_handle = sorted(h for h, n in seen_handle.items() if n > 1)
    if dup_email or dup_handle:
        raise SystemExit(
            "mapping is FORKED / stale — duplicate "
            + (f"email(s) {dup_email} " if dup_email else "")
            + (f"handle(s) {dup_handle}" if dup_handle else "")
            + " (resolve against OneDrive versioning before re-running)."
        )


def write_mapping(path: Path, mapping: list[dict]) -> None:
    """Rewrite the mapping file — rows are NEVER removed, only status-updated."""
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=MAPPING_COLS)
        w.writeheader()
        for m in mapping:
            w.writerow({k: m.get(k, "") for k in MAPPING_COLS})


# ---------------------------------------------------------------------------
# THE reconciliation planner (PURE — the heart of the account desk).
# ---------------------------------------------------------------------------
def reconcile(
    roster: list[dict],
    mapping: list[dict],
    db_handles: dict[str, dict],
    *,
    covered_sections: set[str],
    today: date,
    with_drops: bool,
    reconcile_db: bool,
) -> dict:
    """PURE. Compute the change plan from the three sources.

    `roster`      : [{name, email, section(id)}] — deduped, section resolved.
    `mapping`     : [{name, email, section, handle, status}] (validated).
    `db_handles`  : {handle -> {section_id, first_login_on}} for non-preview
                    DB accounts.
    `with_drops`  : compute roster-missing drop candidates (sync mode).
    `reconcile_db`: enforce the three-way DB hard stops (sync / rebuild).

    Returns a plan dict: hard_stops, mint, reactivate, moves, drops, unchanged.
    """
    map_by_email = {m["email"]: m for m in mapping}
    map_by_handle = {m["handle"]: m for m in mapping}
    roster_emails = {r["email"] for r in roster}

    hard_stops: list[str] = []
    if reconcile_db:
        # Orphan DB account: a handle in the DB with no mapping row.
        for handle in sorted(db_handles):
            if handle not in map_by_handle:
                hard_stops.append(
                    f"orphan DB account {handle} — not in the mapping (unrecorded "
                    "admin Add?). Adopt it (add name/email to the mapping) or delete it."
                )
        # Active mapping row with no DB account (dropped rows legitimately have none).
        for m in mapping:
            if not is_dropped(m["status"]) and m["handle"] not in db_handles:
                hard_stops.append(
                    f"mapping row {m['handle']} ({m['email']}) is ACTIVE but has no "
                    "DB account — re-mint it (--rebuild) or mark it dropped."
                )

    mint: list[dict] = []
    reactivate: list[dict] = []
    moves: list[dict] = []
    unchanged = 0

    for r in roster:
        m = map_by_email.get(r["email"])
        if m is None:
            mint.append({"name": r["name"], "email": r["email"], "section": r["section"]})
            continue
        if is_dropped(m["status"]):
            reactivate.append(
                {"name": r["name"], "email": r["email"],
                 "section": r["section"], "handle": m["handle"]}
            )
            continue
        # Active mapping row: check for a section move (against the DB when we
        # have it, else the mapping's recorded section).
        current = db_handles.get(m["handle"], {}).get("section_id") or m["section"]
        if current != r["section"]:
            moves.append(
                {"handle": m["handle"], "email": r["email"],
                 "old_section": current, "new_section": r["section"]}
            )
        else:
            unchanged += 1

    drops: list[dict] = []
    if with_drops:
        for m in mapping:
            if is_dropped(m["status"]):
                continue
            if m["section"] not in covered_sections:
                continue  # another instructor's cohort — never touched
            if m["email"] not in roster_emails:
                drops.append(
                    {"handle": m["handle"], "email": m["email"], "section": m["section"]}
                )

    return {
        "hard_stops": hard_stops,
        "mint": mint,
        "reactivate": reactivate,
        "moves": moves,
        "drops": drops,
        "unchanged": unchanged,
    }


def mass_change_offenders(plan: dict, mapping: list[dict], threshold: float = 0.10) -> list[str]:
    """PURE: sections where moves+drops exceed `threshold` of the section's
    active accounts (plan §5.3). A move counts against its OLD section."""
    active_by_section: dict[str, int] = {}
    for m in mapping:
        if not is_dropped(m["status"]):
            active_by_section[m["section"]] = active_by_section.get(m["section"], 0) + 1

    changed_by_section: dict[str, int] = {}
    for mv in plan["moves"]:
        changed_by_section[mv["old_section"]] = changed_by_section.get(mv["old_section"], 0) + 1
    for d in plan["drops"]:
        changed_by_section[d["section"]] = changed_by_section.get(d["section"], 0) + 1

    offenders: list[str] = []
    for section, changed in sorted(changed_by_section.items()):
        size = active_by_section.get(section, 0)
        if size and changed > threshold * size:
            offenders.append(
                f"section {section}: {changed} move/drop change(s) of {size} active "
                f"account(s) (> {int(threshold * 100)}%)"
            )
    return offenders


def rebuild_plan(mapping: list[dict]) -> list[dict]:
    """PURE: the ACTIVE mapping rows to recreate on --rebuild (same handles)."""
    return [
        {"name": m["name"], "email": m["email"],
         "section": m["section"], "handle": m["handle"]}
        for m in mapping
        if not is_dropped(m["status"])
    ]


# ---------------------------------------------------------------------------
# Handle assignment (mint) — retry against the known-taken set.
# ---------------------------------------------------------------------------
def assign_handles(
    n: int, taken: set[str], generator=generate_handle
) -> list[str]:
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


# ---------------------------------------------------------------------------
# Plan printing.
# ---------------------------------------------------------------------------
def print_plan(plan: dict, mode: str, with_drops: bool, apply_drops: bool) -> None:
    print(f"change plan ({mode}):")
    if plan["hard_stops"]:
        print("  HARD STOPS (fix these, then re-run — nothing was changed):")
        for h in plan["hard_stops"]:
            print(f"    ! {h}")
    print(f"  {len(plan['mint'])} to mint:")
    for e in plan["mint"]:
        print(f"    + {e['email']} ({e['name']}) -> section {e['section']}")
    print(f"  {len(plan['reactivate'])} to reactivate (same handle):")
    for e in plan["reactivate"]:
        print(f"    ^ {e['email']} -> {e['handle']} (section {e['section']})")
    print(f"  {len(plan['moves'])} section move(s):")
    for e in plan["moves"]:
        print(f"    ~ {e['handle']} ({e['email']}): {e['old_section']} -> {e['new_section']}")
    verb = "DELETE" if apply_drops else "flag dropped"
    label = "drop(s)" if with_drops else "drop(s) [skipped — not --sync]"
    print(f"  {len(plan['drops'])} {label} ({verb}):")
    for e in plan["drops"]:
        print(f"    - {e['handle']} ({e['email']}, section {e['section']})")
    print(f"  {plan['unchanged']} unchanged.")


# ---------------------------------------------------------------------------
# DB apply (thin; the reconciliation above is where the logic lives).
# ---------------------------------------------------------------------------
def _mint_code(conn, account_id: str) -> str:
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


def _insert_account(conn, handle: str, section_id: str, today: date) -> str:
    from sqlalchemy import text

    row = conn.execute(
        text(
            "insert into accounts (handle, section_id, created_on) "
            "values (:h, :s, :d) returning id"
        ),
        {"h": handle, "s": section_id, "d": today},
    ).first()
    return str(row[0])


def _upsert_account(conn, handle: str, section_id: str, today: date) -> str:
    """Insert the account, or — if the handle row still exists (a status-flipped
    drop that has NOT yet been DELETEd) — re-point its section and keep it. Never
    touches created_on (the original mint date is preserved), so a reactivation
    before the add/drop-deadline delete no longer trips the handle unique index."""
    from sqlalchemy import text

    row = conn.execute(
        text(
            "insert into accounts (handle, section_id, created_on) "
            "values (:h, :s, :d) "
            "on conflict (handle) do update set section_id = excluded.section_id "
            "returning id"
        ),
        {"h": handle, "s": section_id, "d": today},
    ).first()
    return str(row[0])


def fetch_db_handles(conn) -> dict[str, dict]:
    from sqlalchemy import text

    return {
        r["handle"]: {"id": str(r["id"]), "section_id": str(r["section_id"]),
                      "first_login_on": r["first_login_on"]}
        for r in conn.execute(
            text(
                "select id, handle, section_id, first_login_on from accounts "
                "where preview_owner is null"
            )
        ).mappings()
    }


def apply_plan(
    conn,
    plan: dict,
    mapping: list[dict],
    db_handles: dict[str, dict],
    *,
    today: date,
    apply_drops: bool,
) -> list[dict]:
    """Execute the plan against the DB + mutate `mapping` in place (rows never
    removed). Returns the list of minted credentials [{email, handle, code}]
    (the ones that got a FRESH code — mints + reactivations) for the merge file.
    """
    from sqlalchemy import text

    map_by_email = {m["email"]: m for m in mapping}
    map_by_handle = {m["handle"]: m for m in mapping}
    taken = set(map_by_handle) | set(db_handles)
    minted: list[dict] = []

    # Mint: fresh handle + account + code + a NEW mapping row.
    new_handles = assign_handles(len(plan["mint"]), taken)
    for entry, handle in zip(plan["mint"], new_handles, strict=True):
        acct_id = _insert_account(conn, handle, entry["section"], today)
        code = _mint_code(conn, acct_id)
        row = {"name": entry["name"], "email": entry["email"],
               "section": entry["section"], "handle": handle, "status": STATUS_ACTIVE}
        mapping.append(row)
        minted.append({"email": entry["email"], "handle": handle, "code": code})

    # Reactivate: SAME handle; mapping status -> active. If the DB row still
    # exists (the drop was only a status flip — before the add/drop-deadline
    # DELETE), keep it AND its existing code, only re-pointing the section. If
    # the row is truly gone (deleted after the deadline), mint a FRESH code. The
    # upsert makes the kept-row case idempotent instead of a unique violation.
    for entry in plan["reactivate"]:
        row_existed = entry["handle"] in db_handles
        acct_id = _upsert_account(conn, entry["handle"], entry["section"], today)
        m = map_by_handle.get(entry["handle"]) or map_by_email.get(entry["email"])
        if m is not None:
            m["status"] = STATUS_ACTIVE
            m["section"] = entry["section"]
            if entry["name"]:
                m["name"] = entry["name"]
        if not row_existed:
            # Row was deleted: no code survives, so issue (and distribute) a new one.
            code = _mint_code(conn, acct_id)
            minted.append({"email": entry["email"], "handle": entry["handle"], "code": code})

    # Section moves: DB + mapping.
    for mv in plan["moves"]:
        conn.execute(
            text("update accounts set section_id = :s where handle = :h"),
            {"s": mv["new_section"], "h": mv["handle"]},
        )
        m = map_by_handle.get(mv["handle"])
        if m is not None:
            m["section"] = mv["new_section"]

    # Drops: status flip; DELETE only with --apply-drops (after add/drop).
    for d in plan["drops"]:
        m = map_by_handle.get(d["handle"])
        if m is not None:
            m["status"] = dropped_status(today)
        if apply_drops:
            conn.execute(
                text("delete from accounts where handle = :h and preview_owner is null"),
                {"h": d["handle"]},
            )

    return minted


def apply_rebuild(conn, rows: list[dict], *, today: date) -> list[dict]:
    """Recreate all accounts from the mapping (same handles, fresh codes)."""
    from sqlalchemy import text

    minted: list[dict] = []
    for r in rows:
        acct = conn.execute(
            text(
                "insert into accounts (handle, section_id, created_on) "
                "values (:h, :s, :d) "
                "on conflict (handle) do update set section_id = excluded.section_id "
                "returning id"
            ),
            {"h": r["handle"], "s": r["section"], "d": today},
        ).first()
        acct_id = str(acct[0])
        conn.execute(
            text("delete from access_codes where account_id = :a"), {"a": acct_id}
        )
        code = _mint_code(conn, acct_id)
        minted.append({"email": r["email"], "handle": r["handle"], "code": code})
    return minted


# ---------------------------------------------------------------------------
# Output artifacts.
# ---------------------------------------------------------------------------
def write_merge(path: Path, minted: list[dict]) -> None:
    """The mail-merge CSV: email, handle, code (displayed), instructions."""
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=["email", "handle", "code", "instructions"])
        w.writeheader()
        for m in minted:
            w.writerow(
                {
                    "email": m["email"],
                    "handle": m["handle"],
                    "code": format_code(m["code"]),
                    "instructions": MERGE_INSTRUCTIONS,
                }
            )


def build_lookup_sheets(mapping: list[dict]) -> dict[str, str]:
    """PURE: per-section lookup sheet text (handle↔name, BOTH sort orders),
    active rows only. Returns {section -> text}."""
    by_section: dict[str, list[dict]] = {}
    for m in mapping:
        if is_dropped(m["status"]):
            continue
        by_section.setdefault(m["section"], []).append(m)
    sheets: dict[str, str] = {}
    for section, rows in by_section.items():
        lines = [f"# Section {section} — lookup sheet ({len(rows)} accounts)", ""]
        lines.append("## By name")
        for m in sorted(rows, key=lambda r: (r["name"].lower(), r["handle"])):
            lines.append(f"  {m['name']:<32} {m['handle']}")
        lines.append("")
        lines.append("## By handle")
        for m in sorted(rows, key=lambda r: r["handle"]):
            lines.append(f"  {m['handle']}   {m['name']}")
        sheets[section] = "\n".join(lines) + "\n"
    return sheets


def write_lookup_sheets(out_dir: Path, mapping: list[dict]) -> int:
    out_dir.mkdir(parents=True, exist_ok=True)
    sheets = build_lookup_sheets(mapping)
    for section, text_body in sheets.items():
        (out_dir / f"{section}.txt").write_text(text_body, encoding="utf-8")
    return len(sheets)


def write_code_cards(path: Path, cards: list[dict], sign_in_url: str) -> None:
    """Printed code-card file for never-signed-in accounts (first_login_on IS
    NULL). `cards` = [{handle, name, section, code}]."""
    path.parent.mkdir(parents=True, exist_ok=True)
    blocks: list[str] = []
    for c in cards:
        blocks.append(
            "\n".join(
                [
                    "=" * 40,
                    f"{c['name']}   (section {c['section']})",
                    "-" * 40,
                    f"  Handle:  {c['handle']}   (your public name)",
                    f"  Code:    {format_code(c['code'])}   (SECRET — like a password)",
                    f"  Sign in: {sign_in_url}",
                    "  Sign in on your laptop AND phone now.",
                    "=" * 40,
                    "",
                ]
            )
        )
    path.write_text("\n".join(blocks), encoding="utf-8")


def fetch_never_signed_in_cards(conn, mapping: list[dict]) -> list[dict]:
    """[{handle, name, section, code}] for first_login_on IS NULL accounts."""
    from sqlalchemy import text

    name_by_handle = {m["handle"]: m["name"] for m in mapping}
    return [
        {
            "handle": r["handle"],
            "name": name_by_handle.get(r["handle"], ""),
            "section": str(r["section_id"]),
            "code": str(r["code"]),
        }
        for r in conn.execute(
            text(
                """
                select a.handle, a.section_id, ac.code
                from accounts a
                join access_codes ac on ac.account_id = a.id
                where a.first_login_on is null and a.preview_owner is null
                order by a.section_id, a.handle
                """
            )
        ).mappings()
    ]


# ---------------------------------------------------------------------------
def main() -> None:
    ap = argparse.ArgumentParser(description="Mint pseudonymous accounts from the roster.")
    ap.add_argument("--roster", help="Official roster CSV (not needed for --rebuild).")
    ap.add_argument("--mapping", required=True,
                    help="Canonical mapping CSV (name,email,section,handle,status).")
    ap.add_argument("--col-name")
    ap.add_argument("--col-email")
    ap.add_argument("--col-section")
    ap.add_argument("--sync", action="store_true", help="Three-way reconcile + drops.")
    ap.add_argument("--rebuild", action="store_true",
                    help="Recreate all accounts from the mapping.")
    ap.add_argument("--apply", action="store_true", help="Execute (default: dry run).")
    ap.add_argument("--apply-drops", action="store_true",
                    help="With --sync: DELETE dropped accounts (after the add/drop deadline).")
    ap.add_argument("--force", action="store_true", help="Override the mass-change guard.")
    ap.add_argument("--merge-out", default=str(ROOT / "out" / "merge"),
                    help="Folder for the mail-merge CSV (default: scripts/out/merge/).")
    ap.add_argument("--sign-in-url", default="https://dso576.vercel.app",
                    help="Sign-in URL printed on code cards.")
    args = ap.parse_args()

    if args.sync and args.rebuild:
        raise SystemExit("--sync and --rebuild are mutually exclusive.")
    if args.apply_drops and not args.sync:
        raise SystemExit("--apply-drops only makes sense with --sync.")

    today = date.today()
    mapping_path = Path(args.mapping)
    mapping = read_mapping(mapping_path)
    validate_mapping(mapping)

    merge_dir = Path(args.merge_out)
    out_dir = ROOT / "out"

    # --- rebuild: mapping-only, no roster/DB reconciliation --------------
    if args.rebuild:
        rows = rebuild_plan(mapping)
        print(f"rebuild plan: recreate {len(rows)} active account(s) from the mapping "
              "(same handles, fresh codes).")
        if not args.apply:
            print("dry run — re-run with --apply to execute. No DB, no files written.")
            return
        from db import get_engine
        engine = get_engine()
        with engine.begin() as conn:
            minted = apply_rebuild(conn, rows, today=today)
        write_merge(merge_dir / "merge.csv", minted)
        n_sheets = write_lookup_sheets(out_dir / "lookup", mapping)
        print(f"rebuilt {len(minted)} account(s); merge -> {merge_dir/'merge.csv'}; "
              f"{n_sheets} lookup sheet(s) -> {out_dir/'lookup'}.")
        return

    # --- mint / sync -----------------------------------------------------
    if not args.roster:
        raise SystemExit("--roster is required (except for --rebuild).")
    roster_raw = read_roster(Path(args.roster), args.col_name, args.col_email, args.col_section)
    roster, dups = dedup_roster(roster_raw)
    if dups:
        print(f"note: collapsed {dups} duplicate-email roster row(s) to the last occurrence.")
    ids, by_number = load_section_maps()
    for r in roster:
        r["section"] = resolve_section(r["section"], ids, by_number)
    covered_sections = {r["section"] for r in roster}

    db_handles: dict[str, dict] = {}
    if args.apply or args.sync:
        # Reconcile (--sync, even as a DRY RUN) and apply BOTH need the live DB
        # handles — the three-way hard-stops compare the mapping against them, so
        # fetching only under --apply made every --sync dry run see an empty DB
        # and hard-stop on every active row. This read is harmless (SELECT only);
        # the apply writes happen later in their own begin(). A dry-run INITIAL
        # mint is the one mode that can run without the DB.
        from db import get_engine
        engine = get_engine()
        with engine.connect() as conn:
            db_handles = fetch_db_handles(conn)

    plan = reconcile(
        roster, mapping, db_handles,
        covered_sections=covered_sections, today=today,
        with_drops=args.sync, reconcile_db=args.sync,
    )
    mode = "sync" if args.sync else "initial mint"
    print_plan(plan, mode, with_drops=args.sync, apply_drops=args.apply_drops)

    if plan["hard_stops"]:
        raise SystemExit("HARD STOP — resolve the repair items above, then re-run.")

    offenders = mass_change_offenders(plan, mapping)
    if offenders and not args.force:
        print("MASS-CHANGE GUARD tripped (pass --force to override):")
        for o in offenders:
            print(f"  ! {o}")
        raise SystemExit("refused — a wrong section column shows up here as mass moves.")

    if not args.apply:
        print("dry run — re-run with --apply to execute. Mapping + outputs unchanged.")
        return

    from db import get_engine
    engine = get_engine()
    with engine.begin() as conn:
        minted = apply_plan(conn, plan, mapping, db_handles,
                            today=today, apply_drops=args.apply_drops)
        write_mapping(mapping_path, mapping)
        write_merge(merge_dir / "merge.csv", minted)
        cards = fetch_never_signed_in_cards(conn, mapping)
        write_code_cards(out_dir / "code_cards.txt", cards, args.sign_in_url)
        n_sheets = write_lookup_sheets(out_dir / "lookup", mapping)

    print(
        f"applied: minted {len(plan['mint'])}, reactivated {len(plan['reactivate'])}, "
        f"moved {len(plan['moves'])}, dropped {len(plan['drops'])} "
        f"({'deleted' if args.apply_drops else 'flagged'}). "
        f"merge -> {merge_dir/'merge.csv'} ({len(minted)} row(s)); "
        f"{len(cards)} code card(s); {n_sheets} lookup sheet(s)."
    )


if __name__ == "__main__":
    main()
