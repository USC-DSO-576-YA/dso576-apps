#!/usr/bin/env python3
"""Guardrail: prove the co-instructor authoring role (202619) is CONFINED.

Two halves, both read-only unless --write-probe is passed:

  STRUCTURE (needs DATABASE_URL, the admin connection)
    * every policy in `public` targets ONLY the `authors` group — never public /
      anon / authenticated. This is the invariant that keeps the repo's
      "RLS enabled + no policies => deny-all" model intact for the app's keys;
      a policy that forgot `TO authors` would widen the ANON surface.
    * each author role is NOBYPASSRLS, not superuser, and owns no tables
      (a table owner bypasses RLS unless FORCE ROW LEVEL SECURITY).
    * `access_codes` is granted to nobody in `authors`.

  BEHAVIOUR (needs AUTHOR_DATABASE_URL, the author's own connection)
    Positive: it can log in through the Supabase pooler and read its own
    sections. Negative: it cannot read access_codes, cannot see ANOTHER
    instructor's modules (including the course-default banks) or their
    sections/accounts, and cannot write a student's `answers` column.

Usage:
  uv run check_authoring_role.py                  # structure only
  AUTHOR_DATABASE_URL=... uv run check_authoring_role.py     # + behaviour
  uv run check_authoring_role.py --dry-run        # compile only, no DB
"""

from __future__ import annotations

import argparse
import os
import sys

# Policies may target ONLY this group role. Extend deliberately.
ALLOWED_POLICY_ROLES = {"authors"}

# Tables no author role may reach at all, at any privilege.
FORBIDDEN_TABLES = ["access_codes"]

POLICY_ROLES_SQL = """
select tablename, policyname, roles
  from pg_policies
 where schemaname = 'public'
 order by tablename, policyname
"""

# The author role set, selected BY NAME: the `authors` group and its
# `author_<id>` logins (the naming convention 202619 establishes).
#
# Why name-based rather than membership-based — both alternatives are wrong here:
#   * pg_has_role() reports TRUE for every superuser, sweeping in Supabase's
#     platform roles (supabase_admin et al).
#   * pg_auth_members is no better: PostgreSQL 16+ automatically grants the
#     CREATING role membership in any role it creates, so `postgres` is a
#     genuine member of `authors` and would be audited as an author — noise,
#     since postgres is BYPASSRLS and owns every table by design.
# The convention is the contract, so match on it directly.
AUTHOR_MEMBERS_CTE = r"""
with author_oids as (
  select oid from pg_roles
   where rolname = 'authors' or rolname like 'author\_%'
)
"""

AUTHOR_ROLES_SQL = AUTHOR_MEMBERS_CTE + """
select r.rolname, r.rolsuper, r.rolbypassrls, r.rolcanlogin
  from pg_roles r join author_oids a on a.oid = r.oid
 order by r.rolname
"""

# Tables owned by any author role — must be none (owners bypass RLS).
OWNED_TABLES_SQL = AUTHOR_MEMBERS_CTE + """
select c.relname, pg_get_userbyid(c.relowner) as owner
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind = 'r'
   and c.relowner in (select oid from author_oids)
"""

FORBIDDEN_GRANT_SQL = AUTHOR_MEMBERS_CTE + """
select g.grantee, g.privilege_type
  from information_schema.role_table_grants g
 where g.table_schema = 'public' and g.table_name = :tbl
   and g.grantee in (select r.rolname from pg_roles r
                       join author_oids a on a.oid = r.oid)
"""


class Failures(list):
    def check(self, ok: bool, name: str, detail: str = "") -> None:
        print(f"  [{'PASS' if ok else 'FAIL'}] {name}" + (f" — {detail}" if detail else ""))
        if not ok:
            self.append(name)


def check_structure(conn, fails: Failures) -> None:
    from sqlalchemy import text

    print("STRUCTURE")
    rows = conn.execute(text(POLICY_ROLES_SQL)).all()
    if not rows:
        fails.check(False, "authoring policies exist", "no policies found in public")
    for tablename, policyname, roles in rows:
        targets = set(roles or [])
        fails.check(
            targets.issubset(ALLOWED_POLICY_ROLES) and bool(targets),
            f"policy {tablename}.{policyname} targets only {sorted(ALLOWED_POLICY_ROLES)}",
            f"targets {sorted(targets)}",
        )

    author_rows = conn.execute(text(AUTHOR_ROLES_SQL)).all()
    fails.check(bool(author_rows), "the authors group exists")
    for name, sup, bypass, canlogin in author_rows:
        fails.check(not sup, f"{name} is not superuser")
        fails.check(not bypass, f"{name} is NOBYPASSRLS")
        if name == "authors":
            fails.check(not canlogin, "authors group itself cannot log in")

    owned = conn.execute(text(OWNED_TABLES_SQL)).all()
    fails.check(
        not owned,
        "no public table is OWNED by an author role (owners bypass RLS)",
        f"owned: {owned}" if owned else "",
    )

    for tbl in FORBIDDEN_TABLES:
        grants = conn.execute(text(FORBIDDEN_GRANT_SQL), {"tbl": tbl}).all()
        fails.check(
            not grants,
            f"no author privilege on {tbl}",
            f"found {grants}" if grants else "",
        )


def check_behaviour(url: str, fails: Failures, write_probe: bool) -> None:
    import psycopg

    print("\nBEHAVIOUR (connected as the author role)")
    with psycopg.connect(url, connect_timeout=20) as c:
        who = c.execute("select current_user").fetchone()[0]
        fails.check(
            who.startswith("author_"),
            "logged in through the pooler as an author role",
            who,
        )
        derived = c.execute("select authoring_instructor_id()").fetchone()[0]
        fails.check(
            bool(derived),
            "authoring_instructor_id() resolves from the role name",
            str(derived),
        )

        # Positive: its own sections are visible.
        n_own = c.execute("select count(*) from sections").fetchone()[0]
        fails.check(n_own > 0, "can read its OWN sections", f"{n_own} visible")
        others = c.execute(
            "select count(*) from sections"
            " where instructor_id is distinct from authoring_instructor_id()"
        ).fetchone()[0]
        fails.check(
            others == 0, "sees NO other instructor's sections", f"{others} leaked"
        )

        # Negative: only its OWN banks are visible. Since 202620 every module is
        # owned, so "instructor_id is null" would pass trivially — compare
        # against the author's own id instead, which is the real invariant
        # (it must not see the course-default banks or a peer's variants).
        own_mods, foreign_mods = c.execute(
            """
            select count(*) filter (where instructor_id = authoring_instructor_id()),
                   count(*) filter (where instructor_id is distinct from authoring_instructor_id())
              from modules
            """
        ).fetchone()
        fails.check(
            foreign_mods == 0,
            "sees NO other instructor's modules (incl. the course defaults)",
            f"{foreign_mods} leaked",
        )
        # Zero is normal before the author has published anything, so this is
        # reported, not asserted — the confinement claim is the `foreign` count.
        print(f"  [info] own modules visible: {own_mods}")

        # Negative: access codes are unreachable.
        try:
            c.execute("select count(*) from access_codes").fetchone()
            c.rollback()
            fails.check(False, "access_codes unreachable", "IT COULD READ ACCESS CODES")
        except psycopg.errors.InsufficientPrivilege:
            c.rollback()
            fails.check(True, "access_codes unreachable", "permission denied")

        # Negative: no other instructor's students.
        foreign = c.execute(
            """
            select count(*) from accounts acc
             where not exists (select 1 from sections s
                                where s.id = acc.section_id
                                  and s.instructor_id = authoring_instructor_id())
            """
        ).fetchone()[0]
        fails.check(foreign == 0, "sees NO other instructor's accounts", f"{foreign} leaked")

        # Negative: cannot rewrite a student's answers (column-level grant).
        if write_probe:
            try:
                c.execute("update attempt_items set answers = '{}'::jsonb where false")
                c.rollback()
                fails.check(False, "cannot write attempt_items.answers", "UPDATE WAS ALLOWED")
            except psycopg.errors.InsufficientPrivilege:
                c.rollback()
                fails.check(True, "cannot write attempt_items.answers", "permission denied")
        else:
            print("  [skip] answers-column write probe (pass --write-probe)")


def main() -> None:
    ap = argparse.ArgumentParser(description="Assert the authoring role is confined.")
    ap.add_argument("--dry-run", "--dry", dest="dry_run", action="store_true",
                    help="Compile/import only; do not connect.")
    ap.add_argument("--write-probe", action="store_true",
                    help="Also attempt a (no-op, where false) forbidden UPDATE.")
    args = ap.parse_args()

    if args.dry_run:
        print("check_authoring_role: dry mode — compiled OK, no DB connection.")
        return

    from db import get_engine

    fails = Failures()
    with get_engine().begin() as conn:
        check_structure(conn, fails)

    author_url = os.environ.get("AUTHOR_DATABASE_URL")
    if author_url:
        check_behaviour(author_url, fails, args.write_probe)
    else:
        print("\n(set AUTHOR_DATABASE_URL to also run the BEHAVIOUR half)")

    print()
    if fails:
        print(f"FAILED {len(fails)} check(s): {fails}")
        sys.exit(1)
    print("all authoring-role checks passed")


if __name__ == "__main__":
    main()
