#!/usr/bin/env python3
"""De-identification guardrail (FERPA plan §7): assert the DB carries no
identifiable student data and no time-of-day on account-linked rows.

Four invariants, using the shared enforced table set (deident_tables.py):

  (a) NO IDENTITY COLUMNS on ANY public base table — the strictest read: the
      whole schema is swept for column names any of whose SEGMENTS (split on
      non-alphanumerics + camelCase) is an identity term (name/first/last/
      email/github/usc/phone/dob/contact/...), with a small allowlist of the
      known-good (instructors.*, cron_health.*, accounts.first_login_on). A new
      `name`/`email`/`phone` column anywhere is the exact regression this catches.

  (b) NO TIME-OF-DAY COLUMNS (timestamp/timestamptz/time types) on the
      ENFORCED SET (the inbound FK closure of accounts ∪ {eval_cache}) — those
      rows are account-linked and store at most a Pacific DATE. `sections` /
      `modules` / `icw_sessions` keep their timestamps by design and are NOT in
      the set.

  (d) NO ACCOUNT-LINKING COLUMN (account_id/handle) on a BASE TABLE OUTSIDE the
      enforced closure — such a table is account-linked but lacks a declared FK
      to accounts, so it never enters the closure and would escape (a)/(b).

  (c) The export_responses VIEW's column list equals the exact allowlist
      (migration 202614 step 15) — a leaked name/email/committed_at would show
      up here.

Read-only: only information_schema / pg_catalog SELECTs. Exits non-zero and
lists offenders on any failure. Wire into ops after applying the migration
(alongside check_rls.py).

Usage:
  uv run check_deident.py             # connect (DATABASE_URL) and assert
  uv run check_deident.py --dry-run   # compile/import only, NO DB (--dry works too)
"""

from __future__ import annotations

import argparse
import re

from deident_tables import enforced_tables_from_db

# --- (a) identity-column vocabulary + allowlist ----------------------------
# A column is an identity column if ANY of its name SEGMENTS (the name split on
# non-alphanumerics AND camelCase humps, lowercased) is one of these terms. This
# is word/segment matching, NOT prefix or naive substring: `surname` matches
# only because it is listed, not because it "contains" name; `session_label`,
# `question_title`, `feedback_markdown`, `handle` do NOT match. `full` is
# deliberately omitted (too noisy alone) — `full_name` is caught by `name`.
IDENTITY_TERMS = frozenset({
    "name", "first", "last", "surname", "given", "legal", "preferred",
    "student", "email", "mail", "github", "usc", "phone", "address",
    "dob", "birth", "ssn", "contact",
})
# (table, column) allowlist; column "*" = the whole table is exempt.
#   instructors.*   — the ONE table that carries staff identity by design.
#   cron_health.*   — ops table (name/last_status/last_success_at are not PII).
#   accounts.first_login_on — a DATE, not identity; `first` is only banned for
#                             identity fields like first_name.
IDENTITY_ALLOWLIST = frozenset({
    ("instructors", "*"),
    ("cron_health", "*"),
    ("accounts", "first_login_on"),
})

# --- (d) account-linking columns (the closure blind-spot guard) -------------
# A BASE TABLE that carries one of these but is OUTSIDE the enforced FK closure
# is account-linked WITHOUT a declared FK to accounts — the exact regression
# that would silently escape both the identity and time-of-day sweeps.
ACCOUNT_LINK_COLUMNS = frozenset({"account_id", "handle"})

# --- (c) the exact export_responses column list (migration 202614 step 15) --
EXPORT_RESPONSES_COLS = [
    "attempt_item_id", "account_id", "handle", "section_id", "module_id",
    "module_slug", "quiz_number", "question_id", "order_index", "is_homework",
    "route", "title", "prompt", "parts", "answers", "part_correct",
    "is_committed", "committed_on", "is_correct", "ai_evaluation", "ai_model",
    "answer_key", "rubric",
]

BASE_COLUMNS_SQL = """
select c.table_name, c.column_name, c.data_type
from information_schema.columns c
join information_schema.tables t
  on t.table_schema = c.table_schema and t.table_name = c.table_name
where c.table_schema = 'public'
  and t.table_type = 'BASE TABLE'
order by c.table_name, c.ordinal_position
"""

VIEW_COLUMNS_SQL = """
select column_name
from information_schema.columns
where table_schema = 'public' and table_name = 'export_responses'
order by ordinal_position
"""


# ---------------------------------------------------------------------------
# Pure checks (feed them mock rows in tests).
# ---------------------------------------------------------------------------
def _is_allowlisted(table: str, column: str) -> bool:
    return (table, "*") in IDENTITY_ALLOWLIST or (table, column) in IDENTITY_ALLOWLIST


def _segments(column: str) -> set[str]:
    """Split a column name into lowercased segments on non-alphanumeric
    separators AND camelCase humps: `first_login_on` -> {first, login, on};
    `githubUsername` -> {github, username}; `full_name` -> {full, name}."""
    spaced = re.sub(r"(?<=[a-z0-9])(?=[A-Z])", " ", column)
    return {p.lower() for p in re.split(r"[^A-Za-z0-9]+", spaced) if p}


def find_identity_offenders(columns: list[tuple[str, str, str]]) -> list[tuple[str, str]]:
    """PURE: (table, column) rows whose column name has a SEGMENT matching an
    identity term and is not allowlisted. `columns` are (table, column, dtype)."""
    offenders: list[tuple[str, str]] = []
    for table, column, _dtype in columns:
        if _segments(column) & IDENTITY_TERMS and not _is_allowlisted(table, column):
            offenders.append((table, column))
    return offenders


def find_unlinked_account_offenders(
    columns: list[tuple[str, str, str]], enforced: set[str]
) -> list[tuple[str, str]]:
    """PURE: (table, column) rows on a BASE TABLE OUTSIDE the enforced closure
    that carry an account-linking column (account_id/handle). Such a table is
    account-linked but has no declared FK reaching accounts, so it never entered
    the closure and escapes the identity/time sweeps."""
    return [
        (table, column)
        for table, column, _dtype in columns
        if table not in enforced and column in ACCOUNT_LINK_COLUMNS
    ]


def find_time_offenders(
    columns: list[tuple[str, str, str]], enforced: set[str]
) -> list[tuple[str, str]]:
    """PURE: (table, column) rows on the ENFORCED SET with a time-of-day type
    (timestamp/timestamptz/time/timetz). DATE columns are fine — 'date' has no
    'time' substring; 'timestamp...' and 'time...' both do."""
    return [
        (table, column)
        for table, column, dtype in columns
        if table in enforced and "time" in dtype
    ]


def find_view_column_mismatch(actual: list[str]) -> tuple[list[str], list[str]] | None:
    """PURE: None when the view's ordered column list equals the allowlist,
    else (missing, unexpected)."""
    if actual == EXPORT_RESPONSES_COLS:
        return None
    missing = [c for c in EXPORT_RESPONSES_COLS if c not in actual]
    unexpected = [c for c in actual if c not in EXPORT_RESPONSES_COLS]
    return missing, unexpected


# ---------------------------------------------------------------------------
def run_checks(conn) -> list[str]:
    """Run all four invariants; return a list of failure lines (empty = pass)."""
    from sqlalchemy import text

    columns = [
        (r[0], r[1], r[2]) for r in conn.execute(text(BASE_COLUMNS_SQL))
    ]
    enforced = enforced_tables_from_db(conn)
    view_cols = [r[0] for r in conn.execute(text(VIEW_COLUMNS_SQL))]

    failures: list[str] = []

    ident = find_identity_offenders(columns)
    if ident:
        failures.append(f"IDENTITY COLUMNS found (segment in {sorted(IDENTITY_TERMS)}):")
        failures += [f"  - {t}.{c}" for t, c in ident]

    unlinked = find_unlinked_account_offenders(columns, enforced)
    if unlinked:
        failures.append("account-linked table without declared FK to accounts:")
        failures += [f"  - {t}.{c}" for t, c in unlinked]

    times = find_time_offenders(columns, enforced)
    if times:
        failures.append(
            f"TIME-OF-DAY COLUMNS on the enforced set {sorted(enforced)}:"
        )
        failures += [f"  - {t}.{c}" for t, c in times]

    if not view_cols:
        failures.append("export_responses view not found (expected the §15 view).")
    else:
        mismatch = find_view_column_mismatch(view_cols)
        if mismatch is not None:
            missing, unexpected = mismatch
            failures.append("export_responses column list DOES NOT match the allowlist:")
            if missing:
                failures.append(f"  missing: {missing}")
            if unexpected:
                failures.append(f"  unexpected: {unexpected}")

    return failures


def main() -> None:
    ap = argparse.ArgumentParser(
        description="Assert no identity columns / no time-of-day on account rows / "
        "the export_responses column allowlist."
    )
    ap.add_argument(
        "--dry-run",
        "--dry",
        dest="dry_run",
        action="store_true",
        help="Compile/import only; do not connect to the DB.",
    )
    args = ap.parse_args()

    if args.dry_run:
        print("check_deident: dry mode — compiled OK, no DB connection.")
        return

    from db import get_engine

    engine = get_engine()
    with engine.connect() as conn:
        failures = run_checks(conn)

    if failures:
        print("DE-IDENTIFICATION CHECK FAILED:")
        for line in failures:
            print(line)
        raise SystemExit(1)

    print(
        "de-identification check passed: no identity columns, no time-of-day on "
        "the enforced set, no account-linked table outside the FK closure, "
        "export_responses column list matches the allowlist."
    )


if __name__ == "__main__":
    main()
