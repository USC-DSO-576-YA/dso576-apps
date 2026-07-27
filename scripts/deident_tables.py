"""THE enforced de-identification table set (FERPA plan §7) — one shared
helper used by BOTH check_deident.py (invariant sweep) and purge_term.py
(end-of-term truncate).

The set is the **inbound FK closure of `accounts`, INCLUDING the root
`accounts` table itself** (the table most likely to grow an identity column),
**∪ EXTRA_TABLES = {eval_cache}** (answer-derived content with no FK path to
accounts). "Inbound" = follow foreign keys in the child→parent direction and
keep every table that transitively REFERENCES accounts. The OUTBOUND direction
is deliberately excluded: `sections` / `modules` / `icw_sessions` are parents
of account-linked rows and keep their timestamps by design, so they must NOT
appear in the set (asserted by the check's direction self-test).

check_deident.py applies BOTH invariants (no identity columns, no time-of-day)
to the whole set; purge_term.py truncates the same set with documented
row-level behavior on the root (delete non-preview `accounts` rows, keep the
two preview rows) — the divergence is stated, not silent.
"""

from __future__ import annotations

ROOT_TABLE = "accounts"
# Answer-derived content with no FK path to accounts (keyed by answer hash).
EXTRA_TABLES = frozenset({"eval_cache"})

# child → parent foreign-key edges within the public schema. regclass is not
# used so we get bare relnames regardless of search_path.
FK_EDGES_SQL = """
select c1.relname as child, c2.relname as parent
from pg_constraint con
join pg_class c1     on c1.oid = con.conrelid
join pg_class c2     on c2.oid = con.confrelid
join pg_namespace n1 on n1.oid = c1.relnamespace
join pg_namespace n2 on n2.oid = c2.relnamespace
where con.contype = 'f'
  and n1.nspname = 'public'
  and n2.nspname = 'public'
"""


def inbound_closure(edges: list[tuple[str, str]], roots: set[str]) -> set[str]:
    """PURE: every table that transitively REFERENCES a root (child→parent
    edges), roots included. Feed it mock edges in tests.

    `edges` are (child, parent) pairs. Starting from `roots`, repeatedly add
    any child whose parent is already in the set, to a fixpoint.
    """
    closure = set(roots)
    changed = True
    while changed:
        changed = False
        for child, parent in edges:
            if parent in closure and child not in closure:
                closure.add(child)
                changed = True
    return closure


def enforced_tables(edges: list[tuple[str, str]]) -> set[str]:
    """PURE: the enforced set = inbound closure of accounts ∪ EXTRA_TABLES."""
    return inbound_closure(edges, {ROOT_TABLE}) | set(EXTRA_TABLES)


def fetch_fk_edges(conn) -> list[tuple[str, str]]:
    from sqlalchemy import text

    return [(r[0], r[1]) for r in conn.execute(text(FK_EDGES_SQL))]


def enforced_tables_from_db(conn) -> set[str]:
    """THE enforced table set computed from a live connection."""
    return enforced_tables(fetch_fk_edges(conn))
