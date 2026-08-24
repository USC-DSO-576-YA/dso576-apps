"""Tests for the homework-week seeder: schema validation, the filename/envelope
agreement rules, discovery, and the "omitted field is left alone" upsert shape.
NO DB — files live in tmp_path and the connection is a tiny fake.

Run: uv run pytest test_seed_homework.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

import seed_homework as sh  # noqa: E402


def _doc(**overrides) -> dict:
    doc = {
        "instructor_id": "ya",
        "quiz_number": 3,
        "sections": ["ya_a", "ya_b", "ya_c"],
        "clone_repo": "USC-DSO-576-YA/03-frame",
        "gradescope_url": "https://www.gradescope.com/courses/1364142/assignments/8455924/outline/edit",
        "instructions_md": "Clone the repo and work through part 1.",
        "due_items": ["Practice Quiz 3", "Project: Vision draft"],
    }
    doc.update(overrides)
    return doc


FNAME = "ya-hw-03.json"


def _errors(doc: dict, slug: str = "ya-hw-03") -> list[str]:
    return sh.semantic_checks(doc, slug, FNAME)


# ------------------------------------------------------------------- schema

def test_valid_doc_passes() -> None:
    sh.validate_schema(_doc(), FNAME)
    assert _errors(_doc()) == []


def test_schema_requires_owner_week_and_sections() -> None:
    for missing in ("instructor_id", "quiz_number", "sections"):
        doc = _doc()
        del doc[missing]
        with pytest.raises(SystemExit, match="schema validation FAILED"):
            sh.validate_schema(doc, FNAME)


def test_schema_rejects_unknown_field() -> None:
    with pytest.raises(SystemExit, match="schema validation FAILED"):
        sh.validate_schema(_doc(surprise=1), FNAME)


def test_schema_rejects_empty_and_duplicate_sections() -> None:
    with pytest.raises(SystemExit, match="schema validation FAILED"):
        sh.validate_schema(_doc(sections=[]), FNAME)
    with pytest.raises(SystemExit, match="schema validation FAILED"):
        sh.validate_schema(_doc(sections=["ya_a", "ya_a"]), FNAME)


def test_schema_rejects_an_out_of_range_week() -> None:
    for bad in (0, 14):
        with pytest.raises(SystemExit, match="schema validation FAILED"):
            sh.validate_schema(_doc(quiz_number=bad), FNAME)


def test_schema_allows_a_null_clone_repo_manual_week() -> None:
    sh.validate_schema(_doc(clone_repo=None), FNAME)
    assert _errors(_doc(clone_repo=None)) == []


# -------------------------------------------------- filename/envelope agreement

def test_filename_owner_must_match_instructor_id() -> None:
    errs = _errors(_doc(instructor_id="ps"), slug="ya-hw-03")
    assert any('filename owner "ya" does not match instructor_id "ps"' in e for e in errs)


def test_filename_week_must_match_quiz_number() -> None:
    errs = _errors(_doc(quiz_number=7), slug="ya-hw-03")
    assert any("filename week 3 does not match quiz_number 7" in e for e in errs)


def test_a_non_conforming_filename_is_rejected() -> None:
    errs = _errors(_doc(), slug="homework3")
    assert any("is not a <owner>-hw-NN name" in e for e in errs)


# ------------------------------------------------------------------ clone_repo

@pytest.mark.parametrize(
    "bad",
    [
        "https://github.com/USC-DSO-576-YA/03-frame",
        "USC-DSO-576-YA/03-frame.git/extra",
        "no-slash",
        "too/many/parts",
        "has space/repo",
    ],
)
def test_clone_repo_must_be_owner_slash_repo(bad: str) -> None:
    assert any("must be \"owner/repo\"" in e for e in _errors(_doc(clone_repo=bad)))


def test_clone_repo_happy_shape() -> None:
    assert _errors(_doc(clone_repo="owner/repo")) == []


# --------------------------------------------------------------- Gradescope URL

def test_gradescope_deep_url_is_normalized_to_the_student_assignment() -> None:
    assert sh.normalize_gradescope_url(
        "https://www.gradescope.com/courses/1364142/assignments/8455924/outline/edit"
    ) == "https://www.gradescope.com/courses/1364142/assignments/8455924"


@pytest.mark.parametrize(
    "bad",
    [
        "javascript:alert(1)",
        "http://www.gradescope.com/courses/1/assignments/2",
        "https://gradescope.example/courses/1/assignments/2",
        "https://www.gradescope.com/courses/1",
    ],
)
def test_schema_rejects_unsafe_or_non_assignment_gradescope_urls(bad: str) -> None:
    with pytest.raises(SystemExit, match="schema validation FAILED"):
        sh.validate_schema(_doc(gradescope_url=bad), FNAME)


def test_schema_allows_clearing_gradescope_url() -> None:
    sh.validate_schema(_doc(gradescope_url=None), FNAME)


# ------------------------------------------------------------------- discovery

def test_discovery_finds_only_week_files(tmp_path: Path) -> None:
    (tmp_path / "ya-hw-01.json").write_text("{}", encoding="utf-8")
    (tmp_path / "ya-hw-03.json").write_text("{}", encoding="utf-8")
    (tmp_path / "ps-hw-02.json").write_text("{}", encoding="utf-8")
    (tmp_path / "ya-quiz-01.json").write_text("{}", encoding="utf-8")  # a BANK, not a week
    (tmp_path / "notes.json").write_text("{}", encoding="utf-8")
    assert sh.discover_week_slugs(tmp_path) == ["ps-hw-02", "ya-hw-01", "ya-hw-03"]


def test_load_and_validate_reads_from_the_data_dir(tmp_path: Path) -> None:
    (tmp_path / FNAME).write_text(json.dumps(_doc()), encoding="utf-8")
    doc = sh.load_and_validate("ya-hw-03", tmp_path)
    assert doc["quiz_number"] == 3


def test_missing_file_fails_clearly(tmp_path: Path) -> None:
    with pytest.raises(SystemExit, match="not found"):
        sh.load_and_validate("ya-hw-09", tmp_path)


# ----------------------------------------------------------------- the upsert
# The contract that keeps file-seeding and the admin console compatible: a field
# ABSENT from the file is never written, so seeding a repo-only week cannot blank
# instructions somebody typed in the console.


class FakeConn:
    def __init__(self, sections=("ya_a", "ya_b", "ya_c")):
        self.sections = list(sections)
        self.statements: list[tuple[str, dict]] = []

    def execute(self, stmt, params=None):
        sql = str(stmt)
        self.statements.append((sql, params or {}))
        if "from sections" in sql:
            return [(s,) for s in self.sections]
        return self

    def __iter__(self):
        return iter([])


def test_upsert_writes_only_declared_fields() -> None:
    conn = FakeConn()
    wrote = sh.upsert_week(conn, {"quiz_number": 3, "clone_repo": "o/r"}, "ya_a")
    sql, params = conn.statements[-1]
    assert "clone_repo" in sql
    assert "instructions_md" not in sql
    assert "due_items" not in sql
    assert params["repo"] == "o/r"
    assert "clone_repo" in wrote


def test_upsert_normalizes_a_declared_gradescope_url() -> None:
    conn = FakeConn()
    wrote = sh.upsert_week(
        conn,
        {
            "quiz_number": 3,
            "gradescope_url": "https://www.gradescope.com/courses/1364142/assignments/8455924/outline/edit",
        },
        "ya_a",
    )
    sql, params = conn.statements[-1]
    assert "gradescope_url" in sql
    assert params["gradescope"] == (
        "https://www.gradescope.com/courses/1364142/assignments/8455924"
    )
    assert "gradescope_url" in wrote


def test_upsert_can_explicitly_clear_gradescope_url() -> None:
    conn = FakeConn()
    sh.upsert_week(conn, {"quiz_number": 3, "gradescope_url": None}, "ya_a")
    _, params = conn.statements[-1]
    assert params["gradescope"] is None


def test_upsert_can_explicitly_clear_due_items() -> None:
    conn = FakeConn()
    sh.upsert_week(conn, {"quiz_number": 3, "due_items": []}, "ya_a")
    sql, params = conn.statements[-1]
    assert "due_items" in sql
    assert params["due"] == "[]"


def test_upsert_trims_and_drops_blank_due_items() -> None:
    conn = FakeConn()
    sh.upsert_week(conn, {"quiz_number": 3, "due_items": ["  Quiz 3 ", "", "   "]}, "ya_a")
    _, params = conn.statements[-1]
    assert json.loads(params["due"]) == ["Quiz 3"]


def test_upsert_with_no_editable_field_writes_nothing() -> None:
    conn = FakeConn()
    wrote = sh.upsert_week(conn, {"quiz_number": 3}, "ya_a")
    assert conn.statements == []
    assert "nothing to write" in wrote


def test_upsert_is_an_insert_on_conflict_so_a_new_week_works() -> None:
    conn = FakeConn()
    sh.upsert_week(conn, {"quiz_number": 3, "instructions_md": "hi"}, "ya_a")
    sql, _ = conn.statements[-1]
    assert "insert into hw_weeks" in sql
    assert "on conflict (section_id, quiz_number) do update set" in sql


# ------------------------------------------------------------ section ownership

def test_foreign_section_is_refused() -> None:
    conn = FakeConn(sections=("ya_a", "ya_b", "ya_c"))
    doc = _doc(sections=["ya_a", "mon_wed"])
    with pytest.raises(SystemExit, match=r"not owned by 'ya'"):
        sh.check_section_ownership(conn, doc, FNAME)


def test_own_sections_pass_ownership() -> None:
    conn = FakeConn()
    sh.check_section_ownership(conn, _doc(), FNAME)  # no raise


def test_ownership_error_lists_the_visible_sections() -> None:
    conn = FakeConn(sections=("ya_a",))
    with pytest.raises(SystemExit, match=r"\['ya_a'\]"):
        sh.check_section_ownership(conn, _doc(sections=["ya_z"]), FNAME)
