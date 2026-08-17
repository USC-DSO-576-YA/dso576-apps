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
    """The subset of a SQLAlchemy Result the minter touches.

    Keyed off the SQL the code emits. `code_conflicts` simulates the unique
    index rejecting the first N code inserts (`on conflict do nothing` returns
    no row), which is what drives mint_code's retry loop.
    """

    def __init__(self, sql: str, params: dict, conn: "_FakeConn") -> None:
        self._sql, self._params, self._conn = sql, params, conn

    def first(self):
        if "insert into accounts" in self._sql:
            return (f"acct-{self._params['h']}",)
        if "insert into access_codes" in self._sql:
            if self._conn.code_conflicts > 0:
                self._conn.code_conflicts -= 1
                return None  # unique violation swallowed by ON CONFLICT
            return (self._params["c"],)
        return None

    def mappings(self):
        if "count(*)" in self._sql:
            return iter(self._conn.section_counts)
        return iter([])

    def __iter__(self):
        if "select handle from accounts" in self._sql:
            return iter([(h,) for h in self._conn.handles])
        if "join access_codes" in self._sql:
            return iter(self._conn.pairs)
        return iter([])


class _FakeConn:
    """Records every executed statement. Doubles as its own context manager
    (engine.connect()/begin()) and records whether the block committed."""

    def __init__(self, handles: list[str] | None = None, *,
                 code_conflicts: int = 0,
                 section_counts: list[dict] | None = None,
                 pairs: list[tuple] | None = None) -> None:
        self.statements: list[tuple[str, dict]] = []
        self.handles = handles or []
        self.code_conflicts = code_conflicts
        self.section_counts = section_counts or []
        self.pairs = pairs or []
        self.committed: bool | None = None

    def __enter__(self) -> "_FakeConn":
        return self

    def __exit__(self, exc_type, *_a) -> bool:
        self.committed = exc_type is None
        return False

    def execute(self, statement, params=None):
        sql = str(statement)
        self.statements.append((sql, params or {}))
        return _FakeResult(sql, params or {}, self)


class _FakeEngine:
    def __init__(self, conn: _FakeConn) -> None:
        self._conn = conn

    def connect(self) -> _FakeConn:
        return self._conn

    def begin(self) -> _FakeConn:
        return self._conn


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
    """REGRESSION (2026-08-17): `set(RESERVED_HANDLES)` yields the dict KEYS
    ('ps'/'ya'), not the handles, so the two instructor preview handles were
    seeded into `taken` as the wrong strings and had NO collision protection.
    Assert on the real handle VALUES, and on a preview row present in the DB."""
    preview = RESERVED_HANDLES["ps"]  # 'S-PREVWP', not 'ps'
    assert preview.startswith("S-")
    proposals = iter([preview, "S-TAKEN2", "S-FRESH2"])
    real_assign = pc.assign_handles
    monkeypatch.setattr(
        pc, "assign_handles",
        lambda n, taken: real_assign(n, taken, generator=lambda: next(proposals)),
    )
    conn = _FakeConn(["S-TAKEN2"])
    rows = pc.provision(conn, pc.build_plan(SECTIONS[:1], 1, {}), today=TODAY)
    assert [r["handle"] for r in rows] == ["S-FRESH2"]


def test_fetch_db_handles_includes_preview_rows() -> None:
    """The collision set must NOT filter preview rows (the inherited
    `preview_owner is null` predicate is what hid them)."""
    conn = _FakeConn(["S-PREVWP", "S-AAAAAA"])
    assert pc.fetch_db_handles(conn) == {"S-PREVWP", "S-AAAAAA"}
    sql = conn.statements[0][0]
    assert "preview_owner" not in sql


def test_mint_code_retries_on_collision() -> None:
    """A code that trips the unique index is retried, not surfaced."""
    conn = _FakeConn(code_conflicts=3)
    code = pc.mint_code(conn, "acct-1")
    assert CODE_REGEX.match(code)
    assert len([s for s, _ in conn.statements if "insert into access_codes" in s]) == 4


def test_mint_code_gives_up_loudly() -> None:
    conn = _FakeConn(code_conflicts=999)
    with pytest.raises(SystemExit) as e:
        pc.mint_code(conn, "acct-1")
    assert "unique code" in str(e.value)


def test_assign_handles_gives_up_loudly() -> None:
    with pytest.raises(SystemExit) as e:
        pc.assign_handles(1, {"S-SAME22"}, generator=lambda: "S-SAME22")
    assert "unique handle" in str(e.value)


# ------------------------------------------------------------------ pack verify

def test_diff_pack_against_db_matches() -> None:
    rows = [{"handle": "S-AAAAAA", "code": "ABCD-EFGH-JKMN", "section_id": "mon_wed"}]
    db = {("S-AAAAAA", "ABCDEFGHJKMN", "mon_wed")}
    d = pc.diff_pack_against_db(rows, db)
    assert d == {"in_pack_only": [], "in_db_only": [], "matched": 1}


def test_diff_pack_against_db_flags_both_directions() -> None:
    rows = [{"handle": "S-DEADXX", "code": "ABCD-EFGH-JKMN", "section_id": "mon_wed"}]
    db = {("S-LIVEXX", "MNJK-HGFE-DCBA".replace("-", ""), "mon_wed")}
    d = pc.diff_pack_against_db(rows, db)
    assert [h for h, _c, _s in d["in_pack_only"]] == ["S-DEADXX"]
    assert [h for h, _c, _s in d["in_db_only"]] == ["S-LIVEXX"]
    assert d["matched"] == 0


def test_read_pack_missing_file(tmp_path: Path) -> None:
    with pytest.raises(SystemExit) as e:
        pc.read_pack(tmp_path / "nope.csv")
    assert "not found" in str(e.value)


# ------------------------------------------------- the --out gitignore guard

def test_out_path_outside_the_repo_is_allowed(tmp_path: Path) -> None:
    pc.assert_out_path_is_ignored(tmp_path / "codes.csv")  # must not raise


def test_out_path_inside_repo_but_not_ignored_is_refused() -> None:
    with pytest.raises(SystemExit) as e:
        pc.assert_out_path_is_ignored(pc.REPO / "pack.csv")
    assert "NOT gitignored" in str(e.value)


def test_default_out_path_is_ignored() -> None:
    pc.assert_out_path_is_ignored(pc.ROOT / "codes-2026-01-01.csv")  # must not raise


# --------------------------------------------------------- main(): the envelope

def _run_main(monkeypatch, argv: list[str], conn: _FakeConn):
    monkeypatch.setattr(sys, "argv", ["provision_codes.py"] + argv)
    monkeypatch.setattr("db.get_engine", lambda: _FakeEngine(conn))
    monkeypatch.setattr(pc, "load_sections", lambda *a, **k: SECTIONS)
    pc.main()


def test_main_dry_run_writes_nothing(monkeypatch, tmp_path, capsys) -> None:
    out = tmp_path / "codes.csv"
    conn = _FakeConn()
    _run_main(monkeypatch, ["--count", "3", "--out", str(out)], conn)
    assert not out.exists()
    assert not [s for s, _ in conn.statements if "insert" in s]
    assert "dry run" in capsys.readouterr().out


def test_main_apply_writes_the_pack(monkeypatch, tmp_path, capsys) -> None:
    out = tmp_path / "codes.csv"
    conn = _FakeConn()
    # provision() returns rows; the post-commit check re-reads them from the DB,
    # so the fake must serve the same pairs back on the verify query.
    real_provision = pc.provision

    def provision_and_record(c, plan, *, today):
        rows = real_provision(c, plan, today=today)
        c.pairs = [(r["handle"], r["code"].replace("-", ""), r["section_id"]) for r in rows]
        return rows

    monkeypatch.setattr(pc, "provision", provision_and_record)
    _run_main(monkeypatch, ["--count", "2", "--apply", "--out", str(out)], conn)
    assert out.exists()
    with out.open(newline="", encoding="utf-8") as f:
        assert len(list(csv.DictReader(f))) == 4
    assert conn.committed is True
    assert "applied:" in capsys.readouterr().out


def test_main_refuses_an_existing_out_file(monkeypatch, tmp_path) -> None:
    out = tmp_path / "codes.csv"
    out.write_text("keep me\n", encoding="utf-8")
    with pytest.raises(SystemExit) as e:
        _run_main(monkeypatch, ["--count", "1", "--apply", "--out", str(out)], _FakeConn())
    assert "refusing to overwrite" in str(e.value)
    assert out.read_text(encoding="utf-8") == "keep me\n"


def test_main_rejects_bad_counts(monkeypatch, tmp_path) -> None:
    for argv, expect in (
        (["--count", "0"], "at least 1"),
        (["--count", "999"], "exceeds"),
    ):
        with pytest.raises(SystemExit) as e:
            _run_main(monkeypatch, argv + ["--out", str(tmp_path / "x.csv")], _FakeConn())
        assert expect in str(e.value)


def test_main_post_commit_check_refuses_to_write_an_unconfirmed_pack(
    monkeypatch, tmp_path, capsys
) -> None:
    """If the DB does not confirm every minted pair after commit, no file is
    written and the operator gets the recovery SQL."""
    out = tmp_path / "codes.csv"
    conn = _FakeConn()  # .pairs stays empty -> nothing confirms
    with pytest.raises(SystemExit) as e:
        _run_main(monkeypatch, ["--count", "1", "--apply", "--out", str(out)], conn)
    assert "post-commit check FAILED" in str(e.value)
    assert not out.exists()
