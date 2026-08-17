#!/usr/bin/env python3
"""End-of-term purge (FERPA plan §5.5): wipe the DB clean for next term's mint.

Uses the SHARED enforced table set (deident_tables.py — the inbound FK closure
of accounts ∪ {eval_cache}) with the documented row-level behavior on the root:

  1. TRUNCATE every enforced table EXCEPT `accounts` (access_codes, attempts,
     attempt_items, icw_submissions, account_checkins, eval_cache) — one
     multi-table truncate, FK ordering moot.
  2. DELETE all NON-PREVIEW `accounts` rows — the full purge includes the root
     (handle + dates would otherwise stay joinable to whatever record the
     instructor keeps outside this repo);
     their access_codes are already gone from step 1's truncate.
  3. KEEP the two preview_owner rows, but NULL their instructor_note and
     RE-MINT a fresh 12-char code each (truncate removed the old ones).

After this the DB holds only the two instructor preview accounts (fresh codes,
no notes) and the content tables — ready for next term's provision_codes.py.

IRREVERSIBLE and there are NO backups: run final exports and verify them on
OneDrive FIRST (plan §8.8). Guarded two ways — dry-run by DEFAULT (prints the
plan, no writes) and, on --apply, a typed confirm phrase.

Usage:
  uv run purge_term.py                # DRY RUN — print the plan, no writes
  uv run purge_term.py --dry-run      # same (explicit)
  uv run purge_term.py --apply        # execute (prompts for the confirm phrase)
"""

from __future__ import annotations

import argparse

from deident_tables import ROOT_TABLE, enforced_tables_from_db
from identifiers import generate_code

CONFIRM_PHRASE = "purge the term"


# ---------------------------------------------------------------------------
# Pure helpers (feed them mock values in tests).
# ---------------------------------------------------------------------------
def tables_to_truncate(enforced: set[str]) -> list[str]:
    """The enforced set minus the root — the tables that get a full TRUNCATE."""
    return sorted(enforced - {ROOT_TABLE})


def format_plan(
    truncate: list[str], nonpreview_count: int, preview_handles: list[str]
) -> list[str]:
    """PURE: the printed change plan (list of lines)."""
    lines = [
        f"  1. TRUNCATE {len(truncate)} table(s): {', '.join(truncate)}",
        f"  2. DELETE {nonpreview_count} non-preview account(s) "
        "(their access_codes cascade / were truncated)",
        f"  3. KEEP {len(preview_handles)} preview account(s), NULL their "
        "instructor_note, and RE-MINT a fresh code each:",
    ]
    lines += [f"       - {h}" for h in preview_handles]
    return lines


# ---------------------------------------------------------------------------
def gather(conn):
    """Read-only: the enforced set, non-preview count, and preview (id, handle)."""
    from sqlalchemy import text

    enforced = enforced_tables_from_db(conn)
    nonpreview = int(
        conn.execute(
            text("select count(*) from accounts where preview_owner is null")
        ).scalar_one()
    )
    preview = [
        (str(r[0]), r[1])
        for r in conn.execute(
            text(
                "select id, handle from accounts where preview_owner is not null "
                "order by handle"
            )
        )
    ]
    return enforced, nonpreview, preview


def _remint_preview_code(conn, account_id: str) -> str:
    from sqlalchemy import text

    for _ in range(20):
        code = generate_code()
        inserted = conn.execute(
            text(
                "insert into access_codes (account_id, code) values (:a, :c) "
                "on conflict (code) do nothing returning code"
            ),
            {"a": account_id, "c": code},
        ).first()
        if inserted:
            return str(inserted[0])
    raise SystemExit("could not mint a unique preview code after retries")


def apply_purge(conn, enforced: set[str], preview: list[tuple[str, str]]) -> None:
    from sqlalchemy import text

    truncate = tables_to_truncate(enforced)
    conn.execute(text("truncate table " + ", ".join(truncate)))
    conn.execute(text("delete from accounts where preview_owner is null"))
    conn.execute(
        text("update accounts set instructor_note = null where preview_owner is not null")
    )
    for account_id, handle in preview:
        _remint_preview_code(conn, account_id)
        print(f"  re-minted code for {handle}")


def confirm_or_abort() -> None:
    try:
        answer = input(f'Type "{CONFIRM_PHRASE}" to permanently purge: ')
    except EOFError:
        raise SystemExit("aborted — stdin is not interactive.") from None
    if answer.strip() != CONFIRM_PHRASE:
        raise SystemExit("aborted — phrase did not match; no changes made.")


def main() -> None:
    ap = argparse.ArgumentParser(description="End-of-term DB purge (plan §5.5).")
    ap.add_argument(
        "--apply",
        action="store_true",
        help="Execute the purge (prompts for the confirm phrase). Default: dry run.",
    )
    ap.add_argument(
        "--dry-run",
        "--dry",
        dest="dry_run",
        action="store_true",
        help="Print the plan only; no writes (this is the default when --apply is absent).",
    )
    args = ap.parse_args()

    from db import get_engine

    engine = get_engine()
    with engine.connect() as conn:
        enforced, nonpreview, preview = gather(conn)

    plan = format_plan(tables_to_truncate(enforced), nonpreview, [h for _id, h in preview])

    if not args.apply:
        print("purge_term: DRY RUN — would perform:")
        for line in plan:
            print(line)
        print("Re-run with --apply to execute.")
        return

    print("purge_term: about to PERMANENTLY purge (IRREVERSIBLE, no backups):")
    for line in plan:
        print(line)
    confirm_or_abort()

    with engine.begin() as conn:
        apply_purge(conn, enforced, preview)
    print(
        f"purged: truncated {len(tables_to_truncate(enforced))} table(s), deleted "
        f"{nonpreview} non-preview account(s), kept {len(preview)} preview "
        "account(s) with fresh codes and NULL notes."
    )


if __name__ == "__main__":
    main()
