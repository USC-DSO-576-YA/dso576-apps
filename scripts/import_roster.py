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

SAFETY (verify-before-overwrite + undo):
  * before writing it prints a CHANGE PLAN (inserts, per-student changed fields,
    flag-absent list) and asks for confirmation (skip the prompt with --yes);
  * before mutating it dumps the affected students' current rows to a timestamped
    JSON backup under the repo-root `backups/` dir (gitignored) and prints the
    restore hint;
  * `--restore <backup.json>` re-applies the dumped rows (name / section_id /
    on_roster, keyed by student id) — the undo. Students the import INSERTED are
    listed in the backup but NOT deleted by a plain restore;
  * `--restore <backup.json> --delete-inserts` ALSO deletes those inserted
    students (+ their access codes, via cascade) — but ONLY where the student
    has no committed attempt_items and no icw_submissions (the guard is
    re-checked in the DELETE's SQL). Anyone with real work is skipped and
    reported, never deleted.

Column detection is flexible; override with --email-col / --name-col / --section-col
(or --first-col + --last-col to build the name). The section column value is matched
against `sections.section_number`.

Usage:
  uv run import_roster.py --roster roster_usc.csv           # plan -> confirm -> apply
  uv run import_roster.py --roster r.csv --yes              # no interactive prompt
  uv run import_roster.py --roster r.csv --email-col "USC Email" --section-col "Class Nbr"
  uv run import_roster.py --roster r.csv --dry-run          # parse + map sections, NO DB
  uv run import_roster.py --restore ../backups/roster-....json   # undo the last import
  uv run import_roster.py --restore ../backups/roster-....json --delete-inserts
"""

from __future__ import annotations

import argparse
import csv
import json
import secrets
from datetime import datetime
from pathlib import Path

from sqlalchemy import text

from db import REPO, ROOT

SECTIONS_JSON = REPO / "data" / "sections.json"
BACKUPS_DIR = REPO / "backups"  # gitignored — backups carry student data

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


# ---------------------------------------------------------------------------
# Change plan (pure — no DB) + verify/backup/restore plumbing.
# ---------------------------------------------------------------------------
def compute_plan(rows: list[dict], existing: list[dict], covered: set[str]) -> dict:
    """Compute the change plan. PURE — feed it mock rows in tests.

    `rows` are roster rows with `section_id` resolved; `existing` are the
    current student rows ({id, name, email, section_id, on_roster,
    preview_owner, has_code}) for every student matched by email OR sitting in
    a covered section. Duplicate file emails collapse to the LAST occurrence
    (matching the upsert, which writes in file order so the last row wins).
    """
    by_email: dict[str, dict] = {}
    for r in rows:
        by_email[r["email"]] = r
    db_by_email = {norm_email(s.get("email")): s for s in existing if s.get("email")}

    inserts: list[dict] = []
    updates: list[dict] = []
    codes_to_mint: list[str] = []
    unchanged = 0
    for email, r in by_email.items():
        s = db_by_email.get(email)
        if s is None:
            inserts.append(
                {"email": email, "name": r["name"], "section_id": r["section_id"]}
            )
            codes_to_mint.append(email)
            continue
        if not s.get("has_code", True):
            codes_to_mint.append(email)
        changes: dict[str, tuple] = {}
        if s.get("name") != r["name"]:
            changes["name"] = (s.get("name"), r["name"])
        if s.get("section_id") != r["section_id"]:
            changes["section_id"] = (s.get("section_id"), r["section_id"])
        if not s.get("on_roster"):
            changes["on_roster"] = (bool(s.get("on_roster")), True)
        if changes:
            updates.append({"id": s.get("id"), "email": email, "changes": changes})
        else:
            unchanged += 1

    flagged = [
        {
            "id": s.get("id"),
            "email": norm_email(s.get("email")),
            "name": s.get("name"),
            "section_id": s.get("section_id"),
        }
        for s in existing
        if s.get("section_id") in covered
        and s.get("on_roster")
        and s.get("preview_owner") is None
        and norm_email(s.get("email")) not in by_email
    ]
    return {
        "inserts": inserts,
        "updates": updates,
        "flagged": flagged,
        "codes_to_mint": codes_to_mint,
        "unchanged": unchanged,
    }


def print_plan(plan: dict, covered: set[str]) -> None:
    print(f"change plan (covered sections: {sorted(covered)}):")
    print(f"  {len(plan['inserts'])} insert(s):")
    for i in plan["inserts"]:
        print(f"    + {i['email']}  ({i['name']}, -> {i['section_id']})")
    print(f"  {len(plan['updates'])} update(s):")
    for u in plan["updates"]:
        fields = ", ".join(
            f"{k}: {old!r} -> {new!r}" for k, (old, new) in u["changes"].items()
        )
        print(f"    ~ {u['email']}  {fields}")
    print(f"  {len(plan['flagged'])} flagged absent (on_roster=false):")
    for f in plan["flagged"]:
        print(f"    - {f['email'] or f['name']}  (section {f['section_id']})")
    print(
        f"  {len(plan['codes_to_mint'])} access code(s) to mint; "
        f"{plan['unchanged']} student(s) unchanged."
    )


def plan_is_empty(plan: dict) -> bool:
    return not (
        plan["inserts"] or plan["updates"] or plan["flagged"] or plan["codes_to_mint"]
    )


def fetch_existing(conn, file_emails: list[str], covered: set[str]) -> list[dict]:
    """Current rows for every student the import could touch: matched by email
    (anywhere — an upsert may move them in) or sitting in a covered section."""
    return [
        dict(r)
        for r in conn.execute(
            text(
                """
                select st.id, st.name, st.email, st.section_id, st.on_roster,
                       st.preview_owner,
                       exists (select 1 from access_codes ac
                               where ac.student_id = st.id) as has_code
                from students st
                where lower(trim(coalesce(st.email, ''))) = any(:emails)
                   or st.section_id = any(:secs)
                """
            ),
            {"emails": file_emails, "secs": list(covered)},
        ).mappings()
    ]


def confirm_or_abort(assume_yes: bool) -> None:
    if assume_yes:
        return
    try:
        answer = input("Apply these changes? [y/N] ")
    except EOFError:
        raise SystemExit(
            "aborted — stdin is not interactive (pass --yes to apply non-interactively)."
        ) from None
    if answer.strip().lower() not in ("y", "yes"):
        raise SystemExit("aborted — no changes made.")


def write_backup(plan: dict, existing: list[dict], roster_path: Path) -> Path:
    """Dump the PRE-CHANGE rows of every student the import will mutate."""
    mutated_ids = {u["id"] for u in plan["updates"]} | {f["id"] for f in plan["flagged"]}
    rows = [
        {
            "id": str(s["id"]),
            "name": s["name"],
            "email": s["email"],
            "section_id": s["section_id"],
            "on_roster": bool(s["on_roster"]),
        }
        for s in existing
        if s["id"] in mutated_ids
    ]
    BACKUPS_DIR.mkdir(exist_ok=True)
    path = BACKUPS_DIR / f"roster-{datetime.now():%Y%m%d-%H%M%S}.json"
    path.write_text(
        json.dumps(
            {
                "created_at": datetime.now().isoformat(timespec="seconds"),
                "roster_file": str(roster_path),
                # a plain --restore never deletes these; --restore
                # --delete-inserts removes the ones with no committed work:
                "inserted_emails": [i["email"] for i in plan["inserts"]],
                "students": rows,
            },
            indent=2,
        ),
        encoding="utf-8",
    )
    print(f"backup: {path}")
    print(f"  undo with: uv run import_roster.py --restore {path}")
    return path


def partition_insert_deletions(
    candidates: list[dict], emails: list[str]
) -> tuple[list[dict], list[tuple[str, str]]]:
    """Split the backup's inserted students into (deletable, skipped+reason).

    PURE — feed it mock rows in tests. The guard: a student may be deleted
    ONLY with no committed attempt_items AND no icw_submissions. `candidates`
    are the current DB rows ({id, email, has_committed, has_icw}); emails
    absent from the DB are reported, not errors (already deleted / renamed).
    """
    by_email = {c["email"]: c for c in candidates}
    deletable: list[dict] = []
    skipped: list[tuple[str, str]] = []
    for email in emails:
        c = by_email.get(email)
        if c is None:
            skipped.append((email, "not found in the DB (already deleted?)"))
        elif c["has_committed"]:
            skipped.append((email, "has committed attempt_items"))
        elif c["has_icw"]:
            skipped.append((email, "has icw_submissions"))
        else:
            deletable.append(c)
    return deletable, skipped


def fetch_insert_candidates(conn, emails: list[str]) -> list[dict]:
    """Current state of the backup's inserted students: id + the guard facts."""
    return [
        dict(r)
        for r in conn.execute(
            text(
                """
                select st.id, lower(trim(st.email)) as email,
                       exists (select 1 from attempt_items ai
                               join attempts a on a.id = ai.attempt_id
                               where a.student_id = st.id
                                 and ai.is_committed) as has_committed,
                       exists (select 1 from icw_submissions sub
                               where sub.student_id = st.id) as has_icw
                from students st
                where lower(trim(coalesce(st.email, ''))) = any(:emails)
                """
            ),
            {"emails": emails},
        ).mappings()
    ]


def delete_inserted_students(
    conn, emails: list[str]
) -> tuple[list[str], list[tuple[str, str]]]:
    """Delete the import's inserted students that have NO committed work.

    Access codes (and any draft attempts) go via ON DELETE CASCADE. The
    no-committed-work guard is re-checked INSIDE the DELETE's SQL, so a commit
    that lands between the plan and the delete still blocks the delete.
    """
    candidates = fetch_insert_candidates(conn, emails)
    deletable, skipped = partition_insert_deletions(candidates, emails)
    deleted: list[str] = []
    for c in deletable:
        result = conn.execute(
            text(
                """
                delete from students st
                 where st.id = :id
                   and not exists (select 1 from attempt_items ai
                                   join attempts a on a.id = ai.attempt_id
                                   where a.student_id = st.id
                                     and ai.is_committed)
                   and not exists (select 1 from icw_submissions sub
                                   where sub.student_id = st.id)
                """
            ),
            {"id": c["id"]},
        )
        if result.rowcount:
            deleted.append(c["email"])
        else:
            skipped.append((c["email"], "guard re-check failed at delete time"))
    return deleted, skipped


def restore_backup(path: Path, assume_yes: bool, delete_inserts: bool = False) -> None:
    """Re-apply the dumped rows (name / section_id / on_roster, by id); with
    delete_inserts, also undo the import's inserts (guarded — see above)."""
    if not path.exists():
        raise SystemExit(f"backup file not found: {path}")
    doc = json.loads(path.read_text(encoding="utf-8"))
    rows = doc.get("students", [])
    inserted = [norm_email(e) for e in doc.get("inserted_emails", []) if norm_email(e)]
    print(
        f"restore plan: re-apply {len(rows)} student row(s) from {path.name} "
        f"(taken {doc.get('created_at')}, before importing {doc.get('roster_file')})."
    )
    for r in rows:
        print(f"    ~ {r['email'] or r['name']}  -> section {r['section_id']}, "
              f"on_roster={r['on_roster']}")
    if inserted and delete_inserts:
        print(
            f"  ...and DELETE up to {len(inserted)} student(s) that import "
            "INSERTED (skipping any with committed attempt_items or "
            "icw_submissions):"
        )
        for e in inserted:
            print(f"    - {e}")
    elif inserted:
        print(
            f"  note: that import also INSERTED {len(inserted)} student(s); "
            "pass --delete-inserts to delete the ones with no committed work."
        )
    if not rows and not (delete_inserts and inserted):
        print("nothing to restore.")
        return
    confirm_or_abort(assume_yes)

    from db import get_engine

    engine = get_engine()
    restored, missing = 0, []
    with engine.begin() as conn:
        for r in rows:
            result = conn.execute(
                text(
                    "update students set name = :n, section_id = :sec, "
                    "on_roster = :onr where id = :id"
                ),
                {"n": r["name"], "sec": r["section_id"], "onr": r["on_roster"],
                 "id": r["id"]},
            )
            if result.rowcount:
                restored += 1
            else:
                missing.append(r["email"] or r["id"])
        if delete_inserts and inserted:
            deleted, skipped = delete_inserted_students(conn, inserted)
            print(
                f"deleted {len(deleted)} inserted student(s) "
                "(+ their access codes via cascade):"
            )
            for e in deleted:
                print(f"    - {e}")
            for e, why in skipped:
                print(f"  skipped {e}: {why}")
    print(f"restored {restored} student row(s) from {path.name}.")
    if missing:
        print(f"  WARNING: {len(missing)} row(s) had no matching student id: {missing}")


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
    ap.add_argument(
        "--yes",
        action="store_true",
        help="Apply without the interactive confirmation (non-interactive runs).",
    )
    ap.add_argument(
        "--restore",
        metavar="BACKUP_JSON",
        help="UNDO mode: re-apply student rows (name/section_id/on_roster) from a "
        "backup JSON written by a previous import. Ignores --roster.",
    )
    ap.add_argument(
        "--delete-inserts",
        action="store_true",
        help="With --restore: also DELETE the students that import INSERTED "
        "(the backup's inserted_emails) — ONLY those with no committed "
        "attempt_items and no icw_submissions; the rest are skipped and "
        "reported.",
    )
    args = ap.parse_args()

    if args.delete_inserts and not args.restore:
        raise SystemExit("--delete-inserts only makes sense with --restore <backup>.")

    if args.restore:
        restore_path = Path(args.restore)
        if not restore_path.is_absolute() and not restore_path.exists():
            restore_path = ROOT / args.restore
        restore_backup(restore_path, assume_yes=args.yes,
                       delete_inserts=args.delete_inserts)
        return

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

    # 1. Read-only pass: resolve sections, fetch current rows, print the plan.
    file_emails = sorted({r["email"] for r in rows})
    with engine.connect() as conn:
        sec_map = section_map_from_db(conn)
        covered = resolve_sections(rows, sec_map)
        existing = fetch_existing(conn, file_emails, covered)
    plan = compute_plan(rows, existing, covered)
    print_plan(plan, covered)

    if plan_is_empty(plan):
        print("nothing to do — the DB already matches the roster.")
        return

    # 2. Verify: explicit confirmation, then a restorable backup of the
    #    pre-change rows, BEFORE anything is mutated.
    confirm_or_abort(args.yes)
    write_backup(plan, existing, roster_path)

    # 3. Apply — all writes in ONE transaction, as before.
    with engine.begin() as conn:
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

        flagged = flag_absent(conn, covered, file_emails)

    print(
        f"imported {len(rows)} roster students into sections {sorted(covered)}; "
        f"minted {new_codes} new access code(s); "
        f"flagged {flagged} absent student(s) on_roster=false."
    )


if __name__ == "__main__":
    main()
