"""Pure-function tests for import_roster: CSV reading/normalization + the
change-plan computation. NO DB — existing rows are mocked dicts.

Run: uv run pytest test_import_roster.py
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from import_roster import (  # noqa: E402
    compute_plan,
    norm_email,
    partition_insert_deletions,
    plan_is_empty,
    read_roster,
    resolve_sections,
)


def _args(**overrides) -> argparse.Namespace:
    base = dict(email_col=None, name_col=None, first_col=None, last_col=None,
                section_col=None)
    base.update(overrides)
    return argparse.Namespace(**base)


def _student(**overrides) -> dict:
    base = {
        "id": "s1",
        "name": "Ada Lovelace",
        "email": "ada@usc.edu",
        "section_id": "mon_wed",
        "on_roster": True,
        "preview_owner": None,
        "has_code": True,
    }
    base.update(overrides)
    return base


def test_norm_email() -> None:
    assert norm_email("  Ada@USC.edu ") == "ada@usc.edu"
    assert norm_email(None) == ""


def test_read_roster_detects_columns_and_normalizes(tmp_path: Path) -> None:
    p = tmp_path / "r.csv"
    p.write_text(
        "Student Name,USC Email,Class Nbr\n"
        "Ada Lovelace,  Ada@USC.edu ,16314\n",
        encoding="utf-8",
    )
    rows = read_roster(p, _args())
    assert rows == [
        {"name": "Ada Lovelace", "email": "ada@usc.edu", "section_number": "16314"}
    ]


def test_read_roster_builds_name_from_first_last(tmp_path: Path) -> None:
    p = tmp_path / "r.csv"
    p.write_text(
        "First Name,Last Name,Email,Section\nAda,Lovelace,a@usc.edu,16314\n",
        encoding="utf-8",
    )
    assert read_roster(p, _args())[0]["name"] == "Ada Lovelace"


def test_resolve_sections_maps_and_rejects_unknown() -> None:
    rows = [{"name": "Ada", "email": "a@usc.edu", "section_number": "16314"}]
    covered = resolve_sections(rows, {"16314": "mon_wed"})
    assert covered == {"mon_wed"} and rows[0]["section_id"] == "mon_wed"

    import pytest

    with pytest.raises(SystemExit):
        resolve_sections(
            [{"name": "B", "email": "b@usc.edu", "section_number": "99999"}],
            {"16314": "mon_wed"},
        )


def test_plan_insert_update_flag() -> None:
    rows = [
        # unchanged
        {"name": "Ada Lovelace", "email": "ada@usc.edu", "section_id": "mon_wed"},
        # brand new -> insert (+ code)
        {"name": "Grace Hopper", "email": "grace@usc.edu", "section_id": "mon_wed"},
        # moved section + renamed -> update with both fields listed
        {"name": "Alan M. Turing", "email": "alan@usc.edu", "section_id": "mon_wed"},
    ]
    existing = [
        _student(),
        _student(id="s2", name="Alan Turing", email="alan@usc.edu",
                 section_id="tue_thu"),
        # in a covered section, absent from the file -> flagged
        _student(id="s3", name="Charles Babbage", email="chuck@usc.edu"),
        # preview student in a covered section -> NEVER flagged
        _student(id="s4", name="Peng (preview)", email="pv@usc.edu",
                 preview_owner="ps"),
        # already off-roster -> not flagged again
        _student(id="s5", name="Gone Already", email="gone@usc.edu",
                 on_roster=False),
    ]
    plan = compute_plan(rows, existing, covered={"mon_wed"})

    assert [i["email"] for i in plan["inserts"]] == ["grace@usc.edu"]
    assert plan["codes_to_mint"] == ["grace@usc.edu"]
    assert plan["unchanged"] == 1

    assert len(plan["updates"]) == 1
    upd = plan["updates"][0]
    assert upd["email"] == "alan@usc.edu"
    assert upd["changes"]["name"] == ("Alan Turing", "Alan M. Turing")
    assert upd["changes"]["section_id"] == ("tue_thu", "mon_wed")

    assert [f["email"] for f in plan["flagged"]] == ["chuck@usc.edu"]
    assert not plan_is_empty(plan)


def test_plan_reroster_and_duplicate_last_wins() -> None:
    # An off-roster student who reappears in the file gets on_roster flipped
    # back; duplicate file emails collapse to the LAST row (like the upsert).
    rows = [
        {"name": "Ada Lovelace", "email": "ada@usc.edu", "section_id": "mon_wed"},
        {"name": "Ada K. Lovelace", "email": "ada@usc.edu", "section_id": "mon_wed"},
    ]
    existing = [_student(on_roster=False)]
    plan = compute_plan(rows, existing, covered={"mon_wed"})
    assert len(plan["updates"]) == 1
    changes = plan["updates"][0]["changes"]
    assert changes["on_roster"] == (False, True)
    assert changes["name"] == ("Ada Lovelace", "Ada K. Lovelace")
    assert plan["inserts"] == [] and plan["flagged"] == []


def test_plan_empty_when_db_matches() -> None:
    rows = [{"name": "Ada Lovelace", "email": "ada@usc.edu", "section_id": "mon_wed"}]
    plan = compute_plan(rows, [_student()], covered={"mon_wed"})
    assert plan_is_empty(plan)

    # ...but a matching student missing an access code still needs a mint.
    plan = compute_plan(rows, [_student(has_code=False)], covered={"mon_wed"})
    assert plan["codes_to_mint"] == ["ada@usc.edu"]
    assert not plan_is_empty(plan)


def _candidate(**overrides) -> dict:
    base = {"id": "s1", "email": "new@usc.edu",
            "has_committed": False, "has_icw": False}
    base.update(overrides)
    return base


def test_delete_inserts_guard_partition() -> None:
    # --restore --delete-inserts: only students with NO committed attempt_items
    # and NO icw_submissions are deletable; everyone else is skipped with a
    # reason. Emails absent from the DB are reported, not errors.
    candidates = [
        _candidate(),  # clean -> deletable
        _candidate(id="s2", email="quiz@usc.edu", has_committed=True),
        _candidate(id="s3", email="icw@usc.edu", has_icw=True),
        _candidate(id="s4", email="both@usc.edu", has_committed=True, has_icw=True),
    ]
    emails = ["new@usc.edu", "quiz@usc.edu", "icw@usc.edu", "both@usc.edu",
              "gone@usc.edu"]
    deletable, skipped = partition_insert_deletions(candidates, emails)

    assert [c["email"] for c in deletable] == ["new@usc.edu"]
    assert dict(skipped) == {
        "quiz@usc.edu": "has committed attempt_items",
        "icw@usc.edu": "has icw_submissions",
        "both@usc.edu": "has committed attempt_items",  # first reason wins
        "gone@usc.edu": "not found in the DB (already deleted?)",
    }


def test_delete_inserts_nothing_listed() -> None:
    assert partition_insert_deletions([], []) == ([], [])
