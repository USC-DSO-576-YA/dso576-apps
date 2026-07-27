"""Pure test matrix for the account desk (mint_accounts.py, FERPA plan §5.3):
fresh mint; sync add/move/drop; idempotent re-run; reconciliation hard-stops
(orphan DB account, orphaned mapping row, forked/stale mapping); reactivation;
mass-change refusal; rebuild; duplicate-email roster rows; malformed mapping
refusal. NO DB — the reconciliation planner is pure.

Run: uv run pytest test_mint_accounts.py
"""

from __future__ import annotations

import sys
from datetime import date
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

import mint_accounts as ma  # noqa: E402

TODAY = date(2026, 8, 24)


def _roster(*people):
    return [{"name": n, "email": e, "section": s} for n, e, s in people]


def _map(name, email, section, handle, status="active"):
    return {"name": name, "email": email, "section": section,
            "handle": handle, "status": status}


def _reconcile(roster, mapping, db, *, with_drops, reconcile_db, covered=None):
    return ma.reconcile(
        roster, mapping, db,
        covered_sections=covered if covered is not None else {r["section"] for r in roster},
        today=TODAY, with_drops=with_drops, reconcile_db=reconcile_db,
    )


# ------------------------------------------------------------------ fresh mint

def test_fresh_mint_all_new() -> None:
    roster = _roster(("Ada", "ada@usc.edu", "mon_wed"), ("Bo", "bo@usc.edu", "tue_thu"))
    plan = _reconcile(roster, [], {}, with_drops=False, reconcile_db=False)
    assert plan["hard_stops"] == []
    assert {e["email"] for e in plan["mint"]} == {"ada@usc.edu", "bo@usc.edu"}
    assert plan["moves"] == [] and plan["drops"] == [] and plan["reactivate"] == []
    assert plan["unchanged"] == 0


def test_assign_handles_unique_against_taken() -> None:
    seq = iter(["S-AAAAAA", "S-AAAAAA", "S-BBBBBB", "S-CCCCCC"])
    handles = ma.assign_handles(2, {"S-CCCCCC"}, generator=lambda: next(seq))
    assert handles == ["S-AAAAAA", "S-BBBBBB"]  # dup + already-taken skipped


# ----------------------------------------------------------------- sync add/move/drop

def test_sync_add_move_drop() -> None:
    roster = _roster(
        ("Ada", "ada@usc.edu", "mon_wed"),   # existing, moved from tue_thu
        ("Cy", "cy@usc.edu", "mon_wed"),      # new -> mint
    )
    mapping = [
        _map("Ada", "ada@usc.edu", "tue_thu", "S-AAAAAA"),
        _map("Deb", "deb@usc.edu", "mon_wed", "S-DDDDDD"),  # absent from roster -> drop
    ]
    db = {
        "S-AAAAAA": {"section_id": "tue_thu", "first_login_on": None},
        "S-DDDDDD": {"section_id": "mon_wed", "first_login_on": None},
    }
    plan = _reconcile(roster, mapping, db, with_drops=True, reconcile_db=True,
                      covered={"mon_wed", "tue_thu"})
    assert plan["hard_stops"] == []
    assert [e["email"] for e in plan["mint"]] == ["cy@usc.edu"]
    assert plan["moves"] == [{"handle": "S-AAAAAA", "email": "ada@usc.edu",
                              "old_section": "tue_thu", "new_section": "mon_wed"}]
    assert plan["drops"] == [{"handle": "S-DDDDDD", "email": "deb@usc.edu",
                              "section": "mon_wed"}]


def test_drops_scoped_to_covered_sections() -> None:
    """A mapping row in a section the roster does not cover is never dropped."""
    roster = _roster(("Ada", "ada@usc.edu", "mon_wed"))
    mapping = [
        _map("Ada", "ada@usc.edu", "mon_wed", "S-AAAAAA"),
        _map("Zoe", "zoe@usc.edu", "ya_a", "S-ZZZZZZ"),  # another instructor's section
    ]
    db = {"S-AAAAAA": {"section_id": "mon_wed", "first_login_on": None},
          "S-ZZZZZZ": {"section_id": "ya_a", "first_login_on": None}}
    plan = _reconcile(roster, mapping, db, with_drops=True, reconcile_db=True,
                      covered={"mon_wed"})
    assert plan["drops"] == []  # ya_a is out of scope


# -------------------------------------------------------------- idempotent re-run

def test_idempotent_rerun_no_changes() -> None:
    roster = _roster(("Ada", "ada@usc.edu", "mon_wed"), ("Bo", "bo@usc.edu", "tue_thu"))
    mapping = [
        _map("Ada", "ada@usc.edu", "mon_wed", "S-AAAAAA"),
        _map("Bo", "bo@usc.edu", "tue_thu", "S-BBBBBB"),
    ]
    db = {"S-AAAAAA": {"section_id": "mon_wed", "first_login_on": None},
          "S-BBBBBB": {"section_id": "tue_thu", "first_login_on": None}}
    plan = _reconcile(roster, mapping, db, with_drops=True, reconcile_db=True,
                      covered={"mon_wed", "tue_thu"})
    assert plan["mint"] == [] and plan["moves"] == [] and plan["drops"] == []
    assert plan["reactivate"] == [] and plan["hard_stops"] == []
    assert plan["unchanged"] == 2


# ------------------------------------------------------ reconciliation hard-stops

def test_hard_stop_orphan_db_account() -> None:
    roster = _roster(("Ada", "ada@usc.edu", "mon_wed"))
    mapping = [_map("Ada", "ada@usc.edu", "mon_wed", "S-AAAAAA")]
    db = {"S-AAAAAA": {"section_id": "mon_wed", "first_login_on": None},
          "S-ORPHAN": {"section_id": "mon_wed", "first_login_on": None}}
    plan = _reconcile(roster, mapping, db, with_drops=True, reconcile_db=True)
    assert any("orphan DB account S-ORPHAN" in h for h in plan["hard_stops"])


def test_hard_stop_active_mapping_row_without_db_account() -> None:
    roster = _roster(("Ada", "ada@usc.edu", "mon_wed"))
    mapping = [_map("Ada", "ada@usc.edu", "mon_wed", "S-AAAAAA")]  # active, no db
    plan = _reconcile(roster, mapping, {}, with_drops=True, reconcile_db=True)
    assert any("S-AAAAAA" in h and "no DB account" in h for h in plan["hard_stops"])


def test_forked_mapping_refused() -> None:
    forked = [
        _map("Ada", "ada@usc.edu", "mon_wed", "S-AAAAAA"),
        _map("Ada2", "ada@usc.edu", "mon_wed", "S-BBBBBB"),  # duplicate email
    ]
    with pytest.raises(SystemExit, match="FORKED"):
        ma.validate_mapping(forked)

    dup_handle = [
        _map("Ada", "ada@usc.edu", "mon_wed", "S-AAAAAA"),
        _map("Bo", "bo@usc.edu", "tue_thu", "S-AAAAAA"),  # duplicate handle
    ]
    with pytest.raises(SystemExit, match="FORKED"):
        ma.validate_mapping(dup_handle)


# ----------------------------------------------------------------- reactivation

def test_reactivation_reuses_same_handle() -> None:
    roster = _roster(("Ada", "ada@usc.edu", "mon_wed"))
    mapping = [_map("Ada", "ada@usc.edu", "mon_wed", "S-AAAAAA",
                    status="dropped 2026-08-20")]
    # dropped -> the account was deleted, so no db row (must NOT hard-stop).
    plan = _reconcile(roster, mapping, {}, with_drops=True, reconcile_db=True)
    assert plan["hard_stops"] == []
    assert plan["reactivate"] == [{"name": "Ada", "email": "ada@usc.edu",
                                   "section": "mon_wed", "handle": "S-AAAAAA"}]
    assert plan["mint"] == []


# ------------------------------------------------------------- mass-change guard

def test_mass_change_guard_trips() -> None:
    mapping = [_map(f"P{i}", f"p{i}@usc.edu", "mon_wed", f"S-{i:06d}") for i in range(10)]
    plan = {"moves": [{"old_section": "mon_wed"}], "drops": [{"section": "mon_wed"}]}
    # 2 changes of 10 active = 20% > 10%.
    offenders = ma.mass_change_offenders(plan, mapping)
    assert offenders and "mon_wed" in offenders[0]


def test_mass_change_guard_ok_under_threshold() -> None:
    mapping = [_map(f"P{i}", f"p{i}@usc.edu", "mon_wed", f"S-{i:06d}") for i in range(100)]
    plan = {"moves": [{"old_section": "mon_wed"}], "drops": []}  # 1 of 100 = 1%
    assert ma.mass_change_offenders(plan, mapping) == []


# ---------------------------------------------------------------------- rebuild

def test_rebuild_plan_active_rows_only() -> None:
    mapping = [
        _map("Ada", "ada@usc.edu", "mon_wed", "S-AAAAAA"),
        _map("Deb", "deb@usc.edu", "mon_wed", "S-DDDDDD", status="dropped 2026-08-20"),
    ]
    rows = ma.rebuild_plan(mapping)
    assert [r["handle"] for r in rows] == ["S-AAAAAA"]


# ----------------------------------------------------- duplicate-email roster rows

def test_dedup_roster_keeps_last() -> None:
    raw = _roster(
        ("Ada", "ada@usc.edu", "mon_wed"),
        ("Ada Renamed", "ada@usc.edu", "tue_thu"),  # same email, later row wins
        ("Bo", "bo@usc.edu", "tue_thu"),
    )
    deduped, dups = ma.dedup_roster(raw)
    assert dups == 1
    by_email = {r["email"]: r for r in deduped}
    assert by_email["ada@usc.edu"]["section"] == "tue_thu"


# ------------------------------------------------------- malformed mapping refusal

def test_malformed_mapping_missing_handle_refused() -> None:
    bad = [{"name": "Ada", "email": "ada@usc.edu", "section": "mon_wed",
            "handle": "", "status": "active"}]
    with pytest.raises(SystemExit, match="missing email or handle"):
        ma.validate_mapping(bad)


def test_read_mapping_missing_column_refused(tmp_path: Path) -> None:
    p = tmp_path / "map.csv"
    p.write_text("name,email,section\nAda,ada@usc.edu,mon_wed\n", encoding="utf-8")
    with pytest.raises(SystemExit, match="malformed"):
        ma.read_mapping(p)


# ------------------------------------------------------------- roundtrip helpers

def test_write_and_read_mapping_roundtrip(tmp_path: Path) -> None:
    mapping = [_map("Ada", "ada@usc.edu", "mon_wed", "S-AAAAAA")]
    p = tmp_path / "map.csv"
    ma.write_mapping(p, mapping)
    back = ma.read_mapping(p)
    assert back == mapping


def test_lookup_sheets_both_sort_orders() -> None:
    mapping = [
        _map("Zed", "zed@usc.edu", "mon_wed", "S-AAAAAA"),
        _map("Ann", "ann@usc.edu", "mon_wed", "S-ZZZZZZ"),
    ]
    sheets = ma.build_lookup_sheets(mapping)
    body = sheets["mon_wed"]
    by_name = body.index("## By name")
    by_handle = body.index("## By handle")
    # By name: Ann before Zed.
    assert body.index("Ann", by_name) < body.index("Zed", by_name)
    # By handle: S-AAAAAA before S-ZZZZZZ.
    assert body.index("S-AAAAAA", by_handle) < body.index("S-ZZZZZZ", by_handle)
