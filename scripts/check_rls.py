#!/usr/bin/env python3
"""RLS guardrail: assert EVERY base table in the public schema has RLS enabled.

Security model (schema.sql): RLS is ENABLED on every table with NO policies =>
deny-all for the anon/authenticated keys; only the service-role key / direct
postgres connection reach data. A new table that forgets `enable row level
security` silently becomes publicly reachable via the anon key — exactly the bug
fixed for access_codes/attempts on 2026-06-30. This check catches that class of
regression and is intended to be wired into CI.

Read-only: it only SELECTs from pg_class/pg_namespace. Exits non-zero (and lists
the offenders) if any public base table has relrowsecurity = false.

Usage:
  uv run check_rls.py             # connect (DATABASE_URL) and assert RLS everywhere
  uv run check_rls.py --dry-run   # compile/import only, NO DB connection (--dry works too)
"""

from __future__ import annotations

import argparse

# Base tables only (relkind='r'): views/materialized views don't carry RLS, and
# partitioned parents ('p') are covered via their partitions. Adjust here if the
# schema ever adds partitioned tables that must be checked directly.
RLS_CHECK_SQL = """
select c.relname
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind = 'r'
  and not c.relrowsecurity
order by c.relname
"""


def find_tables_without_rls(conn) -> list[str]:
    from sqlalchemy import text

    return [row[0] for row in conn.execute(text(RLS_CHECK_SQL))]


def main() -> None:
    ap = argparse.ArgumentParser(description="Assert RLS is enabled on every public table.")
    ap.add_argument(
        "--dry-run",
        "--dry",
        dest="dry_run",
        action="store_true",
        help="Compile/import only; do not connect to the DB.",
    )
    args = ap.parse_args()

    if args.dry_run:
        print("check_rls: dry mode — compiled OK, no DB connection.")
        return

    from db import get_engine

    engine = get_engine()
    with engine.connect() as conn:
        offenders = find_tables_without_rls(conn)

    if offenders:
        print("RLS CHECK FAILED — these public tables have RLS DISABLED:")
        for t in offenders:
            print(f"  - {t}")
        raise SystemExit(1)

    print("RLS check passed: every public base table has row level security enabled.")


if __name__ == "__main__":
    main()
