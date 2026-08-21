"""Fixture tests for the parts-model records copies (pull_responses.py):
per-kind part rendering, the full per-student markdown document, and the
verdicts drawn from the STORED part_correct. NO DB.

Run: uv run pytest test_pull_responses.py
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import pull_responses as pr  # noqa: E402


# ------------------------------------------------------------------ per kind

def test_render_choice_marks_student_and_correct() -> None:
    part = {
        "id": "a", "kind": "choice", "prompt": "(a) Which?",
        "options": [{"id": "opt_a", "text": "3"}, {"id": "opt_b", "text": "6"}],
    }
    key = {"kind": "choice", "correct": "opt_b",
           "explanations": {"opt_a": "no", "opt_b": "yes"},
           "explanation": "walkthrough"}
    md = pr.render_part_md(part, key, "opt_a", {"correct": False})
    assert "(a) Which?" in md
    assert "- (opt_a) 3  ← student" in md
    assert "- (opt_b) 6  ← correct" in md
    assert "**Result:** incorrect" in md
    assert "**Explanation:** walkthrough" in md


def test_render_choice_student_picked_correct() -> None:
    part = {"id": "a", "kind": "choice",
            "options": [{"id": "x", "text": "X"}, {"id": "y", "text": "Y"}]}
    key = {"kind": "choice", "correct": "x", "explanations": {"x": "1", "y": "2"}}
    md = pr.render_part_md(part, key, "x", {"correct": True})
    assert "- (x) X  ← student, correct" in md
    assert "**Result:** correct" in md


def test_render_multi_select_choose_n() -> None:
    part = {
        "id": "m", "kind": "multi_select", "select_count": 2,
        "options": [{"id": "i1", "text": "1"}, {"id": "i2", "text": "2"},
                    {"id": "i3", "text": "3"}],
    }
    key = {"kind": "multi_select", "correct": ["i1", "i3"],
           "explanations": {"i1": "a", "i2": "b", "i3": "c"}}
    md = pr.render_part_md(part, key, ["i1", "i2"], {"correct": False})
    assert "_Choose 2._" in md
    assert "- (i1) 1  ← student, correct" in md
    assert "- (i2) 2  ← student" in md
    assert "- (i3) 3  ← correct" in md
    assert "**Result:** incorrect" in md


def test_render_table_per_cell_student_vs_expected() -> None:
    part = {
        "id": "t", "kind": "table",
        "columns": [{"header": "Name"}, {"header": "Value"}],
        "rows": [
            [{"text": "`a`"}, {"blank": "a_val"}],
            [{"text": "`b`"}, {"blank": "b_val"}],
        ],
    }
    key = {"kind": "table", "blanks": {"a_val": "10", "b_val": ["14", "14.0"]}}
    grade = {"correct": False, "cells": {"a_val": True, "b_val": False}}
    md = pr.render_part_md(part, key, {"a_val": "10", "b_val": "15"}, grade)
    assert "| Name | Value |" in md
    assert "| `a` | 10 ✓ |" in md
    assert "| `b` | 15 ✗ (expected: 14) |" in md  # canonical = first alternate
    assert "**Result:** incorrect" in md


def test_render_table_empty_cell_and_pool() -> None:
    part = {
        "id": "t", "kind": "table",
        "columns": [{"header": "Call"}, {"header": "Return"}],
        "rows": [[{"text": "P"}, {"blank": "p1"}]],
        "pool": ["1", "3", "6"],
    }
    key = {"kind": "table", "blanks": {"p1": "3"}}
    md = pr.render_part_md(part, key, {}, {"correct": False, "cells": {"p1": False}})
    assert "_Options: 1, 3, 6_" in md
    assert "| P | (blank) ✗ (expected: 3) |" in md


def test_render_table_verdict_uses_stored_cells_not_regrade() -> None:
    """The records copy renders from part_correct — a stored ✗ stays ✗ even
    if the current key would now accept the answer (plan §4: stored grades
    and displayed marks never disagree)."""
    part = {"id": "t", "kind": "table", "columns": [{"header": "V"}],
            "rows": [[{"blank": "v"}]]}
    key = {"kind": "table", "blanks": {"v": "10"}}
    md = pr.render_part_md(part, key, {"v": "10"}, {"correct": False, "cells": {"v": False}})
    assert "10 ✗ (expected: 10)" in md


def test_render_blanks_filled_template_and_cells() -> None:
    part = {"id": "bl", "kind": "blanks", "template": "x = {{b1}}\ny = {{b2}}",
            "language": "python"}
    key = {"kind": "blanks", "blanks": {"b1": "3", "b2": "6"}}
    grade = {"correct": False, "cells": {"b1": True, "b2": False}}
    md = pr.render_part_md(part, key, {"b1": "3"}, grade)
    assert "```python\nx = 3\ny = ____\n```" in md
    assert "- `b1`: 3 ✓" in md
    assert "- `b2`: (blank) ✗ (expected: 6)" in md


def test_render_blanks_prose_template_not_fenced() -> None:
    part = {"id": "bl", "kind": "blanks", "template": "`answer` = {{val}}"}
    key = {"kind": "blanks", "blanks": {"val": "36"}}
    md = pr.render_part_md(part, key, {"val": "36"}, {"correct": True, "cells": {"val": True}})
    assert "```" not in md
    assert "`answer` = 36" in md


def test_render_text_student_and_model_answer() -> None:
    part = {"id": "j", "kind": "text", "prompt": "(b) Why?", "min_chars": 10}
    key = {"kind": "text", "model_answer": "Because the boundary is inclusive."}
    md = pr.render_part_md(part, key, "The tie at 20 exposes it.", None)
    assert "**Student answer:**" in md
    assert "The tie at 20 exposes it." in md
    assert "**Model answer:**" in md
    assert "Because the boundary is inclusive." in md
    assert "**Result:**" not in md  # open parts carry no auto verdict


def test_render_code_fenced_with_inputs() -> None:
    part = {"id": "c", "kind": "code", "starter": "def f(x):\n    ...",
            "inputs": "print(f(1))"}
    key = {"kind": "code", "model_answer": "def f(x):\n    return x"}
    md = pr.render_part_md(part, key, "def f(x):\n    return x + 0", None)
    assert "**Inputs:**" in md
    assert "```python\nprint(f(1))\n```" in md
    assert "```python\ndef f(x):\n    return x + 0\n```" in md
    assert "```python\ndef f(x):\n    return x\n```" in md


def test_render_code_blank_answer() -> None:
    part = {"id": "c", "kind": "code"}
    key = {"kind": "code", "model_answer": "pass"}
    md = pr.render_part_md(part, key, None, None)
    assert "_(blank)_" in md


# ------------------------------------------------------------- whole document

def _item() -> dict:
    return {
        "order_index": 0,
        "is_homework": True,
        "route": "A",
        "title": "Trace the script",
        "prompt": "Read the script.",
        "parts": [
            {"id": "a", "kind": "choice",
             "options": [{"id": "o1", "text": "3"}, {"id": "o2", "text": "6"}]},
            {"id": "j", "kind": "text", "min_chars": 5},
        ],
        "answers": {"a": "o2", "j": "Because inclusive."},
        "part_correct": {"a": {"correct": True}},
        "is_correct": True,
        "ai_evaluation": {"feedback_markdown": "Good reasoning."},
        "ai_model": "test-model",
        "committed_at": None,
        "answer_key": {
            "parts": {
                "a": {"kind": "choice", "correct": "o2",
                      "explanations": {"o1": "no", "o2": "yes"}},
                "j": {"kind": "text", "model_answer": "Inclusive boundary."},
            },
            "explanation": "Closing walkthrough.",
        },
        "rubric": "Grade (j) against (a).",
    }


META = {
    "handle": "S-K4M7X2", "code": "ABCDEFGHJKMN",
    "section": "mon_wed", "slug": "quiz-01", "label": "Quiz 1 — Test",
    "quiz_number": 1, "committed": 1, "committed_homework": 1,
    "required": 5,  # the EFFECTIVE homework target R (see effective_required)
}


def test_render_student_document() -> None:
    md = pr.render_student(META, [_item()])
    assert md.startswith("# S-K4M7X2 — Quiz 1 — Test (RECORDS COPY)")
    assert "- Handle: S-K4M7X2" in md
    assert "Ada Lovelace" not in md and "@" not in md  # no name / email in the copy
    assert "- Homework committed: 1 / 5" in md
    assert "- Auto parts: 1 / 1 correct · open parts answered: 1 / 1" in md
    assert "## 1. Trace the script (A · homework)" in md
    assert "### Part a — Multiple choice" in md
    assert "### Part j — Short answer" in md
    assert "**Auto parts:** 1 / 1 correct" in md
    assert "**AI feedback** [test-model]:" in md
    assert "Good reasoning." in md
    assert "**Walkthrough:** Closing walkthrough." in md
    assert "**Rubric:**" in md and "Grade (j) against (a)." in md


def test_render_student_not_evaluated_and_practice_tag() -> None:
    item = _item()
    item["is_homework"] = False
    item["ai_evaluation"] = None
    md = pr.render_student(META, [item])
    assert "(A · practice)" in md
    assert "**AI feedback:** (not evaluated)" in md


def test_render_item_handles_jsonb_strings() -> None:
    """jsonb columns may arrive as JSON strings — rendering still works."""
    import json

    item = _item()
    item["parts"] = json.dumps(item["parts"])
    item["answers"] = json.dumps(item["answers"])
    item["part_correct"] = json.dumps(item["part_correct"])
    item["answer_key"] = json.dumps(item["answer_key"])
    md = "\n".join(pr.render_item_md(1, item))
    assert "### Part a — Multiple choice" in md
    assert "**Auto parts:** 1 / 1 correct" in md


# ------------------------------------------------- effective homework target

def test_effective_required_legacy_unchanged() -> None:
    """Grandfathered rows (expected_samples=1, no override): R = required_count,
    exactly the pre-202616 behavior."""
    assert pr.effective_required(5, None, 1, 12) == 5


def test_effective_required_expected_samples() -> None:
    # S=2 per sample × 6 expected samples, pool of 20 → R = 12
    assert pr.effective_required(2, None, 6, 20) == 12


def test_effective_required_override_wins_over_seed() -> None:
    # seed says 12/sample, admin override S=2: R = 2 × 6, not 12 × 6
    assert pr.effective_required(12, 2, 6, 20) == 12


def test_effective_required_caps_at_pool() -> None:
    # 2 × 6 = 12 wanted but only 9 questions exist → completion stays reachable
    assert pr.effective_required(2, None, 6, 9) == 9


class _FakeFirst:
    def __init__(self, row):
        self._row = row

    def first(self):
        return self._row


class _FakeMappings:
    def __init__(self, rows):
        self._rows = rows

    def mappings(self):
        return self

    def all(self):
        return self._rows


class _FakeConn:
    """Stands in for the SQLAlchemy connection in iter_student_grading: serves
    the module row for the `from modules` query, the view rows otherwise."""

    def __init__(self, module_row, response_rows):
        self._module_row = module_row
        self._rows = response_rows

    def execute(self, clause, params=None):
        if "from modules" in str(clause):
            return _FakeFirst(self._module_row)
        return _FakeMappings(self._rows)


def _view_row(order_index: int, is_homework: bool) -> dict:
    return {
        "account_id": "acc1", "handle": "S-K4M7X2", "section_id": "mon_wed",
        "order_index": order_index, "is_homework": is_homework,
        "route": "A", "title": "T", "prompt": "P",
        "parts": [], "answers": {}, "part_correct": None, "is_correct": None,
        "ai_evaluation": None, "ai_model": None, "committed_on": None,
        "answer_key": None, "rubric": None, "code": "ABCDEFGHJKMN",
    }


def test_iter_student_grading_required_is_effective_r() -> None:
    """Module row = (id, label, quiz_number, required_count, override,
    expected_samples, question_count): override S=2 × E=6 on a 20-question
    pool → required 12; is_homework arrives precomputed from the view."""
    module_row = ("mid", "Quiz 1 — Test", 1, 5, 2, 6, 20)
    rows = [_view_row(0, True), _view_row(1, True), _view_row(12, False)]
    (meta, items), = pr.iter_student_grading(_FakeConn(module_row, rows), "quiz-01")
    assert meta["required"] == 12
    assert meta["committed_homework"] == 2
    assert meta["committed"] == 3 and len(items) == 3


def test_iter_student_grading_legacy_module_unchanged() -> None:
    # expected_samples=1, no override: required = required_count, as before
    module_row = ("mid", "Quiz 1 — Test", 1, 5, None, 1, 20)
    (meta, _), = pr.iter_student_grading(_FakeConn(module_row, [_view_row(0, True)]), "quiz-01")
    assert meta["required"] == 5


def test_iter_student_grading_pool_count_excludes_retired() -> None:
    """The effective-R pool subquery counts ACTIVE questions only (202617
    question retirement) — retired rows are undealt and must not inflate R."""

    class _RecordingConn(_FakeConn):
        def __init__(self, module_row, rows):
            super().__init__(module_row, rows)
            self.clauses: list[str] = []

        def execute(self, clause, params=None):
            self.clauses.append(str(clause))
            return super().execute(clause, params)

    conn = _RecordingConn(("mid", "Quiz 1 — Test", 1, 5, None, 6, 12), [_view_row(0, True)])
    (meta, _), = pr.iter_student_grading(conn, "quiz-01")
    assert meta["required"] == 12  # min(5 × 6, ACTIVE pool 12)
    module_clause = next(c for c in conn.clauses if "from modules" in c)
    assert "q.retired_on is null" in module_clause


# ------------------------------------------------------------- participation

def _sessions():
    # sec1: two real sessions (one closed, one live) + one WARM-UP.
    return [
        {"id": "s1", "section_id": "sec1", "is_warmup": False, "closed": True},
        {"id": "s2", "section_id": "sec1", "is_warmup": False, "closed": False},
        {"id": "w1", "section_id": "sec1", "is_warmup": True, "closed": True},
    ]


def test_participation_warmup_excluded_from_held() -> None:
    held, _ = pr.compute_inclass_counts(_sessions(), [])
    assert held == {"sec1": 2}  # the warm-up is not counted as held


def test_participation_effective_submitted_and_warmup_excluded() -> None:
    # a1/s1: draft but session closed -> counts. a1/s2: explicit submit (live)
    # -> counts. a2/s2: live draft -> not counted. a2/w1: warm-up -> excluded.
    submissions = [
        {"account_id": "a1", "session_id": "s1", "submitted": False},
        {"account_id": "a1", "session_id": "s2", "submitted": True},
        {"account_id": "a2", "session_id": "s2", "submitted": False},
        {"account_id": "a2", "session_id": "w1", "submitted": True},
    ]
    _, subs = pr.compute_inclass_counts(_sessions(), submissions)
    assert subs == {("a1", "sec1"): 2}


def test_participation_warmup_submission_changes_neither_side() -> None:
    """Plan §2.2.3 unit test: a warm-up submission changes neither the held
    count nor the submission count."""
    base_held, base_subs = pr.compute_inclass_counts(_sessions(), [])
    warm_sub = [{"account_id": "a9", "session_id": "w1", "submitted": True}]
    held, subs = pr.compute_inclass_counts(_sessions(), warm_sub)
    assert held == base_held and subs == base_subs == {}


# ------------------------------------- in-class session evidence (issue #4)

def _exp_session(sid: str, **over) -> dict:
    base = {
        "id": sid, "section_id": "sec1", "is_real": True,
        "session_date": "2026-09-01", "is_warmup": False, "closed": True,
        "question_slug": "warmup-loops", "question_title": "Trace the loop",
        "question_prompt": "What prints?", "fields": [{"id": "f1", "kind": "text"}],
    }
    base.update(over)
    return base


def _exp_sub(sid: str, handle: str, **over) -> dict:
    base = {"session_id": sid, "handle": handle, "submitted": True,
            "responses": {"f1": "42"}, "preview": False}
    base.update(over)
    return base


def test_inclass_effective_submitted_matches_participation_rule() -> None:
    """The four submitted×closed cases: an explicit submit is always
    effective; a draft is effective ONLY once its session closed (the same
    is_effective_submission the cumulative --participation export uses)."""
    sessions = [_exp_session("s1", closed=True), _exp_session("s2", closed=False)]
    subs = [
        _exp_sub("s1", "S-AAAAAA", submitted=True),
        _exp_sub("s1", "S-BBBBBB", submitted=False),  # draft, session closed
        _exp_sub("s2", "S-AAAAAA", submitted=True),
        _exp_sub("s2", "S-BBBBBB", submitted=False),  # live draft
    ]
    _, rows = pr.build_inclass_export(sessions, subs)
    got = {(r[0], r[1]): (r[2], r[3]) for r in rows}
    assert got == {
        ("s1", "S-AAAAAA"): ("true", "true"),
        ("s1", "S-BBBBBB"): ("false", "true"),   # auto-finalize at close
        ("s2", "S-AAAAAA"): ("true", "true"),
        ("s2", "S-BBBBBB"): ("false", "false"),  # not yet a submission
    }


def test_inclass_warmup_retained_and_flagged() -> None:
    """Warm-ups stay IN this export with is_warmup=true (downstream audits the
    exclusion) — unlike the cumulative export, which drops them from both
    sides (tested above)."""
    sessions = [_exp_session("w1", is_warmup=True)]
    session_rows, response_rows = pr.build_inclass_export(
        sessions, [_exp_sub("w1", "S-AAAAAA")]
    )
    assert [r[0] for r in session_rows] == ["w1"]
    assert session_rows[0][3] == "true"  # is_warmup column
    assert [r[1] for r in response_rows] == ["S-AAAAAA"]


def test_inclass_preview_submission_excluded() -> None:
    _, rows = pr.build_inclass_export(
        [_exp_session("s1")],
        [_exp_sub("s1", "S-PREVIW", preview=True), _exp_sub("s1", "S-AAAAAA")],
    )
    assert [r[1] for r in rows] == ["S-AAAAAA"]


def test_inclass_nonreal_section_session_excluded() -> None:
    session_rows, response_rows = pr.build_inclass_export(
        [_exp_session("s1"), _exp_session("dbg", section_id="debug", is_real=False)],
        [_exp_sub("dbg", "S-AAAAAA"), _exp_sub("s1", "S-AAAAAA")],
    )
    assert [r[0] for r in session_rows] == ["s1"]
    assert [r[0] for r in response_rows] == ["s1"]


def test_inclass_missing_submission_is_absent_row() -> None:
    """NO cross-product: a session nobody answered still appears in
    sessions.csv, but responses.csv has no row for it — the private roster /
    roll-call workbook decides who was expected."""
    session_rows, response_rows = pr.build_inclass_export(
        [_exp_session("s1"), _exp_session("s2")], [_exp_sub("s1", "S-AAAAAA")]
    )
    assert [r[0] for r in session_rows] == ["s1", "s2"]
    assert [(r[0], r[1]) for r in response_rows] == [("s1", "S-AAAAAA")]


def test_inclass_session_section_preserved_after_account_move() -> None:
    """A student later moved to another section: the response row carries NO
    section column at all, and the session row keeps its SESSION-TIME
    section_id — a move can never rewrite the historical record."""
    session_rows, response_rows = pr.build_inclass_export(
        [_exp_session("s1", section_id="old_sec")],
        [_exp_sub("s1", "S-MOVEDX")],  # account now lives in some other section
    )
    assert session_rows[0][1] == "old_sec"
    assert response_rows[0] == ["s1", "S-MOVEDX", "true", "true", '{"f1": "42"}']
    assert len(response_rows[0]) == len(pr.RESPONSES_HEADER)  # no section cell


def test_inclass_snapshot_columns_and_ordering() -> None:
    """Sessions sort by (date, section, id); responses follow session order
    then handle. The question SNAPSHOT (slug/title/prompt/fields) is emitted
    verbatim; fields JSON is key-sorted, non-ASCII kept (UTF-8, not \\u)."""
    sessions = [
        _exp_session("s9", session_date="2026-09-08"),
        _exp_session("s2", session_date="2026-09-01", section_id="sec2",
                     question_slug=None,
                     fields=[{"kind": "choice", "id": "f1", "label": "π ≈ ?"}]),
        _exp_session("s1", session_date="2026-09-01"),
    ]
    subs = [
        _exp_sub("s9", "S-BBBBBB"),
        _exp_sub("s9", "S-AAAAAA"),
        _exp_sub("s2", "S-CCCCCC", responses={"f1": "café ✓"}),
    ]
    session_rows, response_rows = pr.build_inclass_export(sessions, subs)
    assert [r[0] for r in session_rows] == ["s1", "s2", "s9"]
    s2 = session_rows[1]
    assert s2[2] == "2026-09-01" and s2[5] == ""  # null slug -> empty cell
    assert s2[6] == "Trace the loop" and s2[7] == "What prints?"
    assert s2[8] == '[{"id": "f1", "kind": "choice", "label": "π ≈ ?"}]'
    assert [(r[0], r[1]) for r in response_rows] == [
        ("s2", "S-CCCCCC"), ("s9", "S-AAAAAA"), ("s9", "S-BBBBBB"),
    ]
    assert response_rows[0][4] == '{"f1": "café ✓"}'


def test_inclass_jsonb_string_cells_normalized() -> None:
    """jsonb may arrive as JSON strings (as in the records copies) — cells
    still come out parsed + deterministically re-serialized."""
    import json

    session_rows, response_rows = pr.build_inclass_export(
        [_exp_session("s1", fields=json.dumps([{"id": "f1"}]))],
        [_exp_sub("s1", "S-AAAAAA", responses=json.dumps({"f1": "x"}))],
    )
    assert session_rows[0][8] == '[{"id": "f1"}]'
    assert response_rows[0][4] == '{"f1": "x"}'


def test_write_inclass_export_refuses_overwrite(tmp_path) -> None:
    import pytest

    out = tmp_path / "inclass"
    pr.write_inclass_export([], [], out)
    with pytest.raises(SystemExit, match="refusing to overwrite"):
        pr.write_inclass_export([], [], out)
    # --force replaces; both files land with headers, UTF-8 content intact.
    rows, _ = pr.build_inclass_export(
        [_exp_session("s1", question_title="π day")], []
    )
    pr.write_inclass_export(rows, [], out, force=True)
    sessions_csv = (out / "sessions.csv").read_text(encoding="utf-8")
    assert sessions_csv.splitlines()[0] == ",".join(pr.SESSIONS_HEADER)
    assert "π day" in sessions_csv
    assert (out / "responses.csv").read_text(encoding="utf-8").splitlines()[0] \
        == ",".join(pr.RESPONSES_HEADER)


def test_inclass_dry_run_no_db_no_files(monkeypatch, capsys, tmp_path) -> None:
    """--dry-run prints the plan and performs no DB connection or file write."""
    def _boom():  # pragma: no cover - called only on regression
        raise AssertionError("dry run must not touch the DB")

    monkeypatch.setattr(pr, "get_engine", _boom)
    out = tmp_path / "protected"
    monkeypatch.setattr(
        sys, "argv",
        ["pull_responses.py", "--inclass-sessions", "--out", str(out), "--dry-run"],
    )
    pr.main()
    printed = capsys.readouterr().out
    assert "dry run" in printed
    # --out is the output ROOT; the inclass pair lands in <root>/inclass/.
    inclass = out / "inclass"
    assert str(inclass / "sessions.csv") in printed
    assert str(inclass / "responses.csv") in printed
    assert not out.exists()  # zero file writes


# ------------------------------------------------------- --out (output root)

def test_resolve_out_root_defaults_to_scripts_out() -> None:
    """No --out: the repo-local scripts/out/ default, unchanged."""
    assert pr.resolve_out_root(None) == pr.DEFAULT_OUT
    assert pr.DEFAULT_OUT.name == "out"


def test_resolve_out_root_accepts_str_and_path(tmp_path) -> None:
    """Every CLI passes --out through this one resolver, str or Path."""
    assert pr.resolve_out_root(tmp_path) == tmp_path
    assert pr.resolve_out_root(str(tmp_path)) == tmp_path


def _dry_plan(monkeypatch, capsys, argv: list[str]) -> str:
    def _boom():  # pragma: no cover - called only on regression
        raise AssertionError("dry run must not touch the DB")

    monkeypatch.setattr(pr, "get_engine", _boom)
    monkeypatch.setattr(sys, "argv", ["pull_responses.py", *argv, "--dry-run"])
    pr.main()
    return capsys.readouterr().out


def test_out_root_redirects_every_mode(monkeypatch, capsys, tmp_path) -> None:
    """--out moves the whole weekly pull to a protected folder — no mode still
    writes into the repository, and the layout under the root is unchanged."""
    out = tmp_path / "protected"

    plan = _dry_plan(monkeypatch, capsys, ["--participation", "--out", str(out)])
    assert str(out / "participation.csv") in plan

    plan = _dry_plan(monkeypatch, capsys, ["--module", "quiz-01", "--out", str(out)])
    assert str(out / "quiz-01") in plan

    plan = _dry_plan(monkeypatch, capsys, ["--all", "--out", str(out)])
    assert f"{out}/<slug>/" in plan

    assert not out.exists()  # still a dry run: zero file writes


def test_default_plans_stay_under_scripts_out(monkeypatch, capsys) -> None:
    """Without --out the destinations are the historical scripts/out/ ones."""
    plan = _dry_plan(monkeypatch, capsys, ["--participation"])
    assert str(pr.DEFAULT_OUT / "participation.csv") in plan
    plan = _dry_plan(monkeypatch, capsys, ["--module", "quiz-01"])
    assert str(pr.DEFAULT_OUT / "quiz-01") in plan
    plan = _dry_plan(monkeypatch, capsys, ["--inclass-sessions"])
    assert str(pr.DEFAULT_OUT / "inclass" / "sessions.csv") in plan


def test_force_still_rejected_outside_inclass(monkeypatch) -> None:
    """The overwrite guard is inclass-only; --out is now mode-independent."""
    import pytest

    monkeypatch.setattr(
        sys, "argv", ["pull_responses.py", "--participation", "--force", "--dry-run"]
    )
    with pytest.raises(SystemExit):
        pr.main()
