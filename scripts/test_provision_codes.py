"""Pure test matrix for THE account minter (provision_codes.py): section
selection, the add-only plan, row shaping + shuffle, the never-overwrite guard,
the CSV round trip, and the DB apply against the fake connection (handles/codes
unique, reserved preview handles avoided, one code per account).

NO real DB, and no identities anywhere: an account is a handle + a code.
Run: uv run pytest test_provision_codes.py
"""

from __future__ import annotations

import csv
import sys
from datetime import date
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

import provision_codes as pc  # noqa: E402
from identifiers import CODE_REGEX, HANDLE_REGEX, RESERVED_HANDLES  # noqa: E402


# ----------------------------------------------------- DB fakes (no real SQL)

class _FakeResult:
    """The subset of a SQLAlchemy Result the minter touches: .first() / rows."""

    def __init__(self, sql: str, params: dict, handles: list[str]) -> None:
        self._sql, self._params, self._handles = sql, params, handles

    def first(self):
        if "insert into accounts" in self._sql:
            return (f"acct-{self._params['h']}",)
        if "insert into access_codes" in self._sql:
            return (self._params["c"],)
        return None

    def __iter__(self):
        if "select handle from accounts" in self._sql:
            return iter([(h,) for h in self._handles])
        return iter([])


class _FakeConn:
    """Records every executed statement; serves fetch_db_handles from `handles`.
    Doubles as its own context manager (engine.connect()/begin())."""

    def __init__(self, handles: list[str] | None = None) -> None:
        self.statements: list[tuple[str, dict]] = []
        self._handles = handles or []

    def __enter__(self) -> "_FakeConn":
        return self

    def __exit__(self, *_a) -> bool:
        return False

    def execute(self, statement, params=None):
        sql = str(statement)
        self.statements.append((sql, params or {}))
        return _FakeResult(sql, params or {}, self._handles)

TODAY = date(2026, 8, 24)

SECTIONS = [
    {"id": "mon_wed", "section_number": "16314", "label": "Peng — Mon/Wed", "is_real": True},
    {"id": "ya_a", "section_number": "16315", "label": "Yeganeh — A", "is_real": True},
]


# ------------------------------------------------------------ section selection

def test_load_sections_keeps_only_real(tmp_path: Path) -> None:
    path = tmp_path / "sections.json"
    path.write_text(
        '[{"id":"a","is_real":true},{"id":"demo","is_real":false},{"id":"b"}]',
        encoding="utf-8",
    )
    assert [s["id"] for s in pc.load_sections(path)] == ["a"]


def test_select_sections_defaults_to_all() -> None:
    assert pc.select_sections(SECTIONS, None) == SECTIONS


def test_select_sections_honors_order_and_subset() -> None:
    picked = pc.select_sections(SECTIONS, "ya_a, mon_wed")
    assert [s["id"] for s in picked] == ["ya_a", "mon_wed"]


def test_select_sections_refuses_unknown_id() -> None:
    with pytest.raises(SystemExit) as e:
        pc.select_sections(SECTIONS, "mon_wed,nope")
    assert "nope" in str(e.value)


# --------------------------------------------------------------------- the plan

def test_plan_is_add_only_and_reports_existing() -> None:
    plan = pc.build_plan(SECTIONS, 65, {"mon_wed": 12})
    assert [(p["section"]["id"], p["count"], p["existing"]) for p in plan] == [
        ("mon_wed", 65, 12),
        ("ya_a", 65, 0),
    ]


# ----------------------------------------------------------------- rows + shuffle

def test_build_rows_preserves_the_pairs_and_tags_the_section() -> None:
    creds = [(f"S-AAAA{i:02d}", f"CODE{i:08d}") for i in range(20)]
    rows = pc.build_rows(SECTIONS[0], creds)
    assert len(rows) == 20
    assert {(r["handle"], r["code"].replace("-", "")) for r in rows} == set(creds)
    assert {r["section_id"] for r in rows} == {"mon_wed"}
    assert {r["section_number"] for r in rows} == {"16314"}


def test_build_rows_shuffles() -> None:
    """20 items: a run that preserves mint order is a 1-in-20! accident."""
    creds = [(f"S-AAAA{i:02d}", f"CODE{i:08d}") for i in range(20)]
    orders = {
        tuple(r["handle"] for r in pc.build_rows(SECTIONS[0], creds))
        for _ in range(5)
    }
    assert len(orders) > 1
    assert tuple(h for h, _ in creds) not in orders


def test_build_rows_formats_the_code_in_groups_of_four() -> None:
    rows = pc.build_rows(SECTIONS[0], [("S-AAAAAA", "ABCDEFGHJKMN")])
    assert rows[0]["code"] == "ABCD-EFGH-JKMN"


# ----------------------------------------------------------------------- the CSV

def test_write_csv_round_trip(tmp_path: Path) -> None:
    rows = pc.build_rows(SECTIONS[0], [("S-AAAAAA", "ABCDEFGHJKMN")])
    out = tmp_path / "codes.csv"
    pc.write_codes_csv(out, rows)
    with out.open(newline="", encoding="utf-8") as f:
        read = list(csv.DictReader(f))
    assert list(read[0]) == pc.CODE_COLS
    assert read[0]["handle"] == "S-AAAAAA"
    assert read[0]["code"] == "ABCD-EFGH-JKMN"


def test_write_csv_never_overwrites(tmp_path: Path) -> None:
    out = tmp_path / "codes.csv"
    out.write_text("keep me\n", encoding="utf-8")
    with pytest.raises(SystemExit) as e:
        pc.write_codes_csv(out, [])
    assert "refusing to overwrite" in str(e.value)
    assert out.read_text(encoding="utf-8") == "keep me\n"


# ------------------------------------------------------------------- the DB apply

def test_provision_mints_one_account_and_one_code_each() -> None:
    conn = _FakeConn()
    rows = pc.provision(conn, pc.build_plan(SECTIONS, 3, {}), today=TODAY)
    assert len(rows) == 6
    inserts = [s for s, _ in conn.statements if "insert into accounts" in s]
    codes = [s for s, _ in conn.statements if "insert into access_codes" in s]
    assert len(inserts) == 6 and len(codes) == 6
    assert len({r["handle"] for r in rows}) == 6
    assert len({r["code"] for r in rows}) == 6
    assert sorted(r["section_id"] for r in rows) == ["mon_wed"] * 3 + ["ya_a"] * 3


def test_provision_emits_spec_shaped_identifiers() -> None:
    rows = pc.provision(_FakeConn(), pc.build_plan(SECTIONS[:1], 5, {}), today=TODAY)
    for r in rows:
        assert HANDLE_REGEX.match(r["handle"])
        assert CODE_REGEX.match(r["code"].replace("-", ""))


def test_provision_avoids_reserved_and_existing_handles(monkeypatch) -> None:
    """The preview handles are absent from fetch_db_handles (it filters preview
    rows), so they are seeded into `taken` explicitly — a generator that keeps
    proposing one must not be allowed to mint it."""
    reserved = sorted(RESERVED_HANDLES)[0]
    proposals = iter([reserved, "S-TAKEN2", "S-FRESH2"])
    real_assign = pc.assign_handles
    monkeypatch.setattr(
        pc, "assign_handles",
        lambda n, taken: real_assign(n, taken, generator=lambda: next(proposals)),
    )
    conn = _FakeConn(["S-TAKEN2"])
    rows = pc.provision(conn, pc.build_plan(SECTIONS[:1], 1, {}), today=TODAY)
    assert [r["handle"] for r in rows] == ["S-FRESH2"]
