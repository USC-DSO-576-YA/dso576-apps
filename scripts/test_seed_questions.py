"""Tests for the parts-model seeder: schema validation, the 14 semantic
checks of QUIZ_BANK_SPEC.md §10 (exact error text pinned here), the
key-split, eval-cache invalidation + answer_key re-grade detection, and the
--dry-run / --all discovery paths. NO DB — data files live in tmp_path.

Run: uv run pytest test_seed_questions.py
"""

from __future__ import annotations

import copy
import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

import seed_questions as sq  # noqa: E402


# ------------------------------------------------------------ fixture builder

def _q_auto() -> dict:
    """Auto-only question exercising choice + table + pool table + blanks."""
    return {
        "source": "01-Q01",
        "route": "A",
        "title": "Trace the script",
        "prompt": "Read the script.\n\n```python\nx = 3\n```",
        "parts": [
            {
                "id": "a",
                "kind": "choice",
                "prompt": "(a) Which is exact?",
                "options": [{"id": "opt_a", "text": "3"}, {"id": "opt_b", "text": "6"}],
                "key": {
                    "correct": "opt_b",
                    "explanations": {"opt_a": "misses the doubling", "opt_b": "exact"},
                },
            },
            {
                "id": "t",
                "kind": "table",
                "columns": [{"header": "Name"}, {"header": "Value", "align": "right"}],
                "rows": [
                    [{"text": "`a`"}, {"blank": "a_val"}],
                    [{"text": "`b`"}, {"blank": "b_val"}],
                ],
                "key": {"blanks": {"a_val": "10", "b_val": "14"}},
                "explanation": "a is 10; b is 14.",
            },
            {
                "id": "p",
                "kind": "table",
                "columns": [{"header": "Call"}, {"header": "Return"}],
                "rows": [
                    [{"text": "P"}, {"blank": "p1"}],
                    [{"text": "Q"}, {"blank": "p2"}],
                ],
                "pool": ["1", "3", "6"],
                "key": {"blanks": {"p1": "3", "p2": "1"}},
            },
            {
                "id": "bl",
                "kind": "blanks",
                "template": "x = {{b1}} and {{b2}}",
                "key": {"blanks": {"b1": "3", "b2": "6"}},
            },
        ],
        "rubric": None,
    }


def _q_hybrid() -> dict:
    """Hybrid question exercising multi_select + code + text (+ rubric)."""
    return {
        "source": "01-Q02",
        "route": "A",
        "title": "Pick and justify",
        "prompt": "Pick the inputs, then explain.",
        "parts": [
            {
                "id": "m",
                "kind": "multi_select",
                "options": [
                    {"id": "i1", "text": "1"},
                    {"id": "i2", "text": "2"},
                    {"id": "i3", "text": "3"},
                ],
                "select_count": 2,
                "key": {
                    "correct": ["i1", "i3"],
                    "explanations": {"i1": "in", "i2": "out", "i3": "in"},
                },
            },
            {
                "id": "c",
                "kind": "code",
                "starter": "def f(x):\n    ...\n",
                "inputs": "print(f(1))\n",
                "key": {"model_answer": "def f(x):\n    return x\n"},
            },
            {
                "id": "j",
                "kind": "text",
                "min_chars": 10,
                "key": {"model_answer": "Because the boundary is inclusive."},
            },
        ],
        "rubric": "Grade (j) against the picks in (m).",
        "explanation": "Closing walkthrough.",
    }


def _doc(**overrides) -> dict:
    doc = {
        "slug": "ps-quiz-01",
        "instructor_id": "ps",
        "quiz_number": 1,
        "label": "Quiz 1 — Test",
        "description": "Scope description.",
        "draws": [{"route": "A", "count": 2}],
        "route_labels": {"A": "All shapes"},
        "questions": [_q_auto(), _q_hybrid()],
    }
    doc.update(overrides)
    return doc


FNAME = "quiz-01.json"


def _errors(doc: dict) -> list[str]:
    return sq.semantic_checks(doc, FNAME)[0]


def _warnings(doc: dict) -> list[str]:
    return sq.semantic_checks(doc, FNAME)[1]


# ------------------------------------------------------------ the happy path

def test_valid_doc_passes_schema_and_semantic_checks() -> None:
    doc = _doc()
    sq.validate_schema(doc, FNAME)  # no raise
    assert sq.semantic_checks(doc, FNAME) == ([], [])
    assert sq.required_count(doc) == 2


def test_schema_rejects_unknown_question_field() -> None:
    doc = _doc()
    doc["questions"][0]["difficulty"] = 2
    with pytest.raises(SystemExit, match="schema validation FAILED"):
        sq.validate_schema(doc, FNAME)


def test_schema_rejects_unknown_kind() -> None:
    doc = _doc()
    doc["questions"][0]["parts"][0]["kind"] = "essay"
    with pytest.raises(SystemExit, match="schema validation FAILED"):
        sq.validate_schema(doc, FNAME)


# ---------------------------------------------------------------- the key-split

def test_split_question_separates_config_and_key() -> None:
    row = sq.split_question(_q_hybrid())
    assert row["source"] == "01-Q02"
    for part in row["parts"]:
        assert "key" not in part and "explanation" not in part
    ak = row["answer_key"]
    assert ak["explanation"] == "Closing walkthrough."
    assert ak["parts"]["m"]["kind"] == "multi_select"
    assert ak["parts"]["m"]["correct"] == ["i1", "i3"]
    assert ak["parts"]["j"] == {
        "kind": "text",
        "model_answer": "Because the boundary is inclusive.",
    }


def test_split_question_keeps_part_explanation_in_key() -> None:
    row = sq.split_question(_q_auto())
    assert row["answer_key"]["parts"]["t"]["explanation"] == "a is 10; b is 14."
    assert "explanation" not in row["answer_key"]  # no question-level one authored
    # config side keeps pool (student-safe) but never blanks/keys
    p = next(p for p in row["parts"] if p["id"] == "p")
    assert p["pool"] == ["1", "3", "6"] and "blanks" not in p


def test_residue_check_fires_on_reserved_keys_in_split_parts() -> None:
    poisoned = [{"id": "a", "kind": "choice", "key": {"correct": "x"}}]
    errors = sq.residue_errors("01-Q01", poisoned)
    assert (
        'ERROR 01-Q01: reserved key "key" remains in split parts — refusing to seed'
        in errors
    )
    assert any('reserved key "correct"' in e for e in errors)


# ------------------------------------------- the 14 semantic checks, one by one

def test_check1_duplicate_part_id() -> None:
    doc = _doc()
    doc["questions"][0]["parts"][1]["id"] = "a"
    assert 'ERROR 01-Q01: duplicate part id "a"' in _errors(doc)


def test_check1_duplicate_blank_id() -> None:
    doc = _doc()
    doc["questions"][0]["parts"][1]["rows"][1][1] = {"blank": "a_val"}
    del doc["questions"][0]["parts"][1]["key"]["blanks"]["b_val"]
    assert 'ERROR 01-Q01 part "t": duplicate blank id "a_val"' in _errors(doc)


def test_check1_duplicate_option_id() -> None:
    doc = _doc()
    doc["questions"][0]["parts"][0]["options"][1]["id"] = "opt_a"
    assert 'ERROR 01-Q01 part "a": duplicate option id "opt_a"' in _errors(doc)


def test_check2_key_entry_matches_no_blank() -> None:
    doc = _doc()
    doc["questions"][0]["parts"][1]["key"]["blanks"]["a_vall"] = "10"
    assert 'ERROR 01-Q01 part "t": key entry "a_vall" matches no blank' in _errors(doc)


def test_check2_placeholder_without_key_entry() -> None:
    doc = _doc()
    doc["questions"][0]["parts"][3]["template"] = "x = {{b1}} and {{b2}} then {{r6}}"
    assert 'ERROR 01-Q01 part "bl": placeholder "{{r6}}" has no key entry' in _errors(doc)


def test_check2_table_blank_without_key_entry() -> None:
    doc = _doc()
    del doc["questions"][0]["parts"][1]["key"]["blanks"]["b_val"]
    assert 'ERROR 01-Q01 part "t": blank "b_val" has no key entry' in _errors(doc)


def test_check2_malformed_spaced_placeholder() -> None:
    doc = _doc()
    doc["questions"][0]["parts"][3]["template"] = "x = {{ b1 }} and {{b2}}"
    assert (
        'ERROR 01-Q01 part "bl": malformed placeholder "{{ b1 }}" — write "{{b1}}" '
        "(double braces, no spaces)"
    ) in _errors(doc)


def test_check2_malformed_single_brace_placeholder() -> None:
    doc = _doc()
    doc["questions"][0]["parts"][3]["template"] = "x = {b1} and {{b2}}"
    assert (
        'ERROR 01-Q01 part "bl": malformed placeholder "{b1}" — write "{{b1}}" '
        "(double braces, no spaces)"
    ) in _errors(doc)


def test_check3_table_geometry() -> None:
    doc = _doc()
    doc["questions"][0]["parts"][1]["rows"][1] = [{"text": "`b`"}]
    del doc["questions"][0]["parts"][1]["key"]["blanks"]["b_val"]
    assert 'ERROR 01-Q01 part "t": row 2 has 1 cells, expected 2' in _errors(doc)


def test_check4_correct_not_an_option() -> None:
    doc = _doc()
    doc["questions"][0]["parts"][0]["key"]["correct"] = "opt_e"
    errs = _errors(doc)
    assert 'ERROR 01-Q01 part "a": key.correct "opt_e" is not an option id' in errs


def test_check4_explanations_full_coverage() -> None:
    doc = _doc()
    del doc["questions"][0]["parts"][0]["key"]["explanations"]["opt_a"]
    assert (
        'ERROR 01-Q01 part "a": explanations missing for option(s): opt_a' in _errors(doc)
    )


def test_check4_multi_select_correct_subset_and_select_count() -> None:
    doc = _doc()
    ms = doc["questions"][1]["parts"][0]
    ms["select_count"] = 3
    assert 'ERROR 01-Q02 part "m": select_count 3 != len(key.correct) 2' in _errors(doc)
    doc = _doc()
    doc["questions"][1]["parts"][0]["key"]["correct"] = ["i1", "i9"]
    assert 'ERROR 01-Q02 part "m": key.correct "i9" is not an option id' in _errors(doc)


def test_check5_pool_accept_must_be_single_string() -> None:
    doc = _doc()
    doc["questions"][0]["parts"][2]["key"]["blanks"]["p1"] = ["3", "6"]
    assert (
        'ERROR 01-Q01 part "p": blank "p1" is pool-matched — accept must be a single '
        "string equal to one pool entry (got a list)"
    ) in _errors(doc)
    doc["questions"][0]["parts"][2]["key"]["blanks"]["p1"] = {"equals": ["3"]}
    assert any("(got an object)" in e for e in _errors(doc))


def test_check5_pool_accept_must_be_a_pool_entry() -> None:
    doc = _doc()
    doc["questions"][0]["parts"][2]["key"]["blanks"]["p1"] = "7"
    assert (
        'ERROR 01-Q01 part "p": accept "7" for blank "p1" is not a pool entry'
        in _errors(doc)
    )


def test_check5_no_distractors_warning() -> None:
    doc = _doc()
    doc["questions"][0]["parts"][2]["pool"] = ["1", "3"]
    assert (
        'WARN 01-Q01 part "p": pool size equals blank count — no distractors'
        in _warnings(doc)
    )


def test_check6_empty_accept() -> None:
    doc = _doc()
    doc["questions"][0]["parts"][1]["key"]["blanks"]["a_val"] = "   "
    assert 'ERROR 01-Q01 part "t": empty accept for blank "a_val"' in _errors(doc)


def test_check6_trailing_zero_lint() -> None:
    doc = _doc()
    doc["questions"][0]["parts"][1]["key"]["blanks"]["a_val"] = "4.5"
    assert (
        'WARN 01-Q01 part "t": accept "4.5" parses as a number but the trailing-zero '
        'variant "4.50" is not listed'
    ) in _warnings(doc)
    # listing the variant silences the lint; integers never warn
    doc["questions"][0]["parts"][1]["key"]["blanks"]["a_val"] = ["4.5", "4.50"]
    doc["questions"][0]["parts"][1]["key"]["blanks"]["b_val"] = "6"
    assert _warnings(doc) == []


def test_check7_rubric_required_with_open_parts() -> None:
    doc = _doc()
    doc["questions"][1]["rubric"] = None
    assert (
        "ERROR 01-Q02: question has text/code parts but rubric is null" in _errors(doc)
    )


def test_check7_rubric_forbidden_without_open_parts() -> None:
    doc = _doc()
    doc["questions"][0]["rubric"] = "stray rubric"
    assert (
        "ERROR 01-Q01: question has no text/code parts but rubric is set — rubric "
        "must be null"
    ) in _errors(doc)


def test_check7_title_missing() -> None:
    doc = _doc()
    doc["questions"][0]["title"] = "   "
    assert "ERROR 01-Q01: title missing or empty" in _errors(doc)


def test_check7_spoiler_title_warning() -> None:
    doc = _doc()
    doc["questions"][0]["title"] = "The group that vanished"
    assert (
        'WARN 01-Q01: title "The group that vanished" looks like a spoiler '
        '(matched: "vanished")'
    ) in _warnings(doc)


def test_check8_draw_satisfiability() -> None:
    doc = _doc(draws=[{"route": "A", "count": 2}, {"route": "B", "count": 3}],
               route_labels={"A": "All shapes", "B": "More"})
    assert (
        'ERROR quiz-01.json: route "B" draws 3 but only 0 questions carry route "B"'
        in _errors(doc)
    )


def test_check8_route_label_coverage() -> None:
    doc = _doc(route_labels={"X": "Other"})
    assert (
        'ERROR quiz-01.json: route "A" appears on questions but is missing from '
        "route_labels"
    ) in _errors(doc)
    doc = _doc(draws=[{"route": "A", "count": 2}, {"route": "Z", "count": 0}])
    assert (
        'ERROR quiz-01.json: route "Z" appears in draws but is missing from route_labels'
        in _errors(doc)
    )


def test_check8_variety_warning() -> None:
    doc = _doc()
    doc["questions"][1]["route"] = "B"
    doc["route_labels"]["B"] = "Route B"
    doc["draws"] = [{"route": "A", "count": 1}, {"route": "B", "count": 1}]
    warns = _warnings(doc)
    assert 'WARN quiz-01.json: route "A" has only 1 question — practice needs >= 2' in warns
    assert 'WARN quiz-01.json: route "B" has only 1 question — practice needs >= 2' in warns


def test_check8_practice_only_route_is_legal() -> None:
    doc = _doc(draws=[{"route": "A", "count": 0}])
    assert _errors(doc) == []


def test_check9_starter_and_inputs_must_parse() -> None:
    doc = _doc()
    doc["questions"][1]["parts"][1]["starter"] = "def f(:\n"
    errs = _errors(doc)
    assert any(
        e.startswith('ERROR 01-Q02 part "c": starter is not valid Python: SyntaxError:')
        for e in errs
    )
    doc = _doc()
    doc["questions"][1]["parts"][1]["inputs"] = "for x in y:\n# no body\n"
    errs = _errors(doc)
    assert any(
        e.startswith('ERROR 01-Q02 part "c": inputs is not valid Python: IndentationError:')
        for e in errs
    )


def test_check10_odd_fence_count() -> None:
    doc = _doc()
    doc["questions"][0]["prompt"] = "Look:\n```python\nx = 1\n"
    assert (
        "ERROR 01-Q01: prompt has an odd number of code fences — a fence is unclosed"
        in _errors(doc)
    )
    doc = _doc()
    doc["questions"][0]["parts"][0]["prompt"] = "```\nunclosed"
    assert (
        'ERROR 01-Q01 part "a": prompt has an odd number of code fences — a fence '
        "is unclosed"
    ) in _errors(doc)


def test_check11_duplicate_source() -> None:
    doc = _doc()
    doc["questions"][1]["source"] = "01-Q01"
    assert 'ERROR quiz-01.json: duplicate source "01-Q01"' in _errors(doc)


def test_check11_source_prefix_matches_quiz_number() -> None:
    doc = _doc()
    doc["questions"][1]["source"] = "02-Q04"
    assert (
        'ERROR quiz-01.json: source "02-Q04" does not match quiz_number 1' in _errors(doc)
    )


def test_check11_legacy_synthetic_sources_are_exempt() -> None:
    doc = _doc()
    doc["questions"][1]["source"] = "MCQ-07"
    assert not any("does not match quiz_number" in e for e in _errors(doc))


def test_envelope_slug_must_match_quiz_number() -> None:
    doc = _doc(quiz_number=2)
    assert (
        'ERROR quiz-01.json: slug "ps-quiz-01" does not match quiz_number 2' in _errors(doc)
    )


# -------------------------- check 15: module ownership (202618 + 202620)
# EVERY bank is owned and its slug carries the matching <id>- prefix. The slip
# this guards is a slug whose prefix disagrees with instructor_id — e.g. 'ya'
# content aimed at "ps-quiz-01", which would target the COURSE DEFAULT bank that
# every other instructor's sections fall back to.


def test_module_owner_reads_the_envelope() -> None:
    assert sq.module_owner(_doc()) == "ps"
    assert sq.module_owner(_doc(instructor_id="ya")) == "ya"
    # Required now, but reported as a validation error rather than raising.
    assert sq.module_owner(_doc(instructor_id=None)) is None


def test_default_owner_bank_is_clean() -> None:
    assert _errors(_doc()) == []


def test_owned_bank_with_matching_prefix_is_clean() -> None:
    assert _errors(_doc(slug="ya-quiz-01", instructor_id="ya")) == []


def test_check15_unowned_envelope_is_rejected() -> None:
    """There is no unowned tier: a prefixed slug with no instructor_id fails."""
    doc = _doc(slug="ya-quiz-01", instructor_id=None)
    assert (
        'ERROR quiz-01.json: slug "ya-quiz-01" does not match instructor_id '
        'None (expected slug "quiz-01")' in _errors(doc)
    )


def test_check15_schema_requires_instructor_id() -> None:
    """The structural half of the same rule — an omitted owner never validates."""
    doc = _doc()
    del doc["instructor_id"]
    with pytest.raises(SystemExit, match="schema validation FAILED"):
        sq.validate_schema(doc, FNAME)


def test_check15_schema_rejects_an_unprefixed_slug() -> None:
    with pytest.raises(SystemExit, match="schema validation FAILED"):
        sq.validate_schema(_doc(slug="quiz-01"), FNAME)


def test_check15_targeting_the_default_owners_bank_is_rejected() -> None:
    """The dangerous case: her content aimed at the COURSE DEFAULT bank."""
    doc = _doc(slug="ps-quiz-01", instructor_id="ya")
    assert (
        'ERROR quiz-01.json: slug "ps-quiz-01" does not match instructor_id '
        "'ya' (expected slug \"ya-quiz-01\")" in _errors(doc)
    )


def test_check15_owner_prefix_does_not_confuse_the_quiz_number_check() -> None:
    """An owned slug with the RIGHT number must not also trip the NN check."""
    doc = _doc(slug="ya-quiz-01", instructor_id="ya")
    assert not any("does not match quiz_number" in e for e in _errors(doc))


def test_check15_owned_slug_with_wrong_number_trips_only_the_number_check() -> None:
    doc = _doc(slug="ya-quiz-09", instructor_id="ya", quiz_number=1)
    errs = _errors(doc)
    assert 'ERROR quiz-01.json: slug "ya-quiz-09" does not match quiz_number 1' in errs
    assert not any("does not match instructor_id" in e for e in errs)


def test_check12_runs_via_semantic_checks(monkeypatch: pytest.MonkeyPatch) -> None:
    """A buggy split (reserved key left in parts) aborts the seed."""
    doc = _doc()
    real_split = sq.split_question

    def buggy_split(q):
        row = real_split(q)
        row["parts"][0]["correct"] = "opt_b"  # simulated seeder bug
        return copy.deepcopy(row)

    monkeypatch.setattr(sq, "split_question", buggy_split)
    assert (
        'ERROR 01-Q01: reserved key "correct" remains in split parts — refusing to seed'
        in _errors(doc)
    )


def test_check13_stale_route_warning_is_pure() -> None:
    doc = _doc()
    warns = sq.stale_route_warnings({"MCQ", "A"}, doc, FNAME)
    assert warns == [
        'WARN quiz-01.json: DB has questions with route "MCQ" not present in this '
        "file's draws — stale content?"
    ]
    # a count-0 draw counts as declared — no warning
    doc = _doc(draws=[{"route": "A", "count": 2}, {"route": "MCQ", "count": 0}])
    assert sq.stale_route_warnings({"MCQ", "A"}, doc, FNAME) == []


def test_check14_reserved_ids() -> None:
    doc = _doc()
    doc["questions"][0]["parts"][0]["options"][0]["id"] = "correct"
    doc["questions"][0]["parts"][0]["key"]["explanations"] = {
        "correct": "x", "opt_b": "y"
    }
    assert (
        'ERROR 01-Q01 part "a": id "correct" collides with a reserved answer-key name'
        in _errors(doc)
    )
    doc = _doc()
    doc["questions"][0]["parts"][3]["key"]["blanks"] = {"rubric": "3", "b2": "6"}
    doc["questions"][0]["parts"][3]["template"] = "x = {{rubric}} and {{b2}}"
    assert (
        'ERROR 01-Q01 part "bl": id "rubric" collides with a reserved answer-key name'
        in _errors(doc)
    )


# --------------------------------------------- invalidation + re-grade detection

def _before_from(rows: list[dict]) -> dict[str, dict]:
    return {
        r["source"]: {
            "prompt": r["prompt"],
            "parts": copy.deepcopy(r["parts"]),
            "answer_key": copy.deepcopy(r["answer_key"]),
            "rubric": r["rubric"],
            "route": r["route"],
        }
        for r in rows
    }


def test_revised_sources_compares_all_four_eval_fields() -> None:
    rows = [sq.split_question(q) for q in _doc()["questions"]]
    before = _before_from(rows)
    assert sq.revised_sources(before, rows) == []

    prompt_changed = copy.deepcopy(rows)
    prompt_changed[0]["prompt"] = "New stem."
    assert sq.revised_sources(before, prompt_changed) == ["01-Q01"]

    parts_changed = copy.deepcopy(rows)  # starter lives inside parts (old inputs col)
    parts_changed[1]["parts"][1]["starter"] = "def f(x):\n    return 0\n"
    assert sq.revised_sources(before, parts_changed) == ["01-Q02"]

    rubric_changed = copy.deepcopy(rows)
    rubric_changed[1]["rubric"] = "stricter"
    assert sq.revised_sources(before, rubric_changed) == ["01-Q02"]

    key_changed = copy.deepcopy(rows)
    key_changed[0]["answer_key"]["parts"]["t"]["blanks"]["a_val"] = "11"
    assert sq.revised_sources(before, key_changed) == ["01-Q01"]

    new_only = [dict(rows[0], source="01-Q99")]
    assert sq.revised_sources(before, new_only) == []  # new question: nothing cached


def test_key_changed_sources_only_fires_on_answer_key() -> None:
    rows = [sq.split_question(q) for q in _doc()["questions"]]
    before = _before_from(rows)
    assert sq.key_changed_sources(before, rows) == []

    prompt_changed = copy.deepcopy(rows)
    prompt_changed[0]["prompt"] = "New stem."  # revision, but NOT a key change
    assert sq.key_changed_sources(before, prompt_changed) == []

    key_changed = copy.deepcopy(rows)
    key_changed[0]["answer_key"]["parts"]["a"]["correct"] = "opt_a"
    assert sq.key_changed_sources(before, key_changed) == ["01-Q01"]


# ------------------------------------------------------- discovery + dry-run

@pytest.fixture
def data_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setattr(sq, "DATA_DIR", tmp_path)
    return tmp_path


def test_discovery_keyed_on_questions_envelope(data_dir: Path) -> None:
    (data_dir / "ps-quiz-01.json").write_text(json.dumps(_doc()), encoding="utf-8")
    (data_dir / "sections.json").write_text(json.dumps([{"id": "s"}]), encoding="utf-8")
    (data_dir / "instructors.json").write_text(json.dumps([{"id": "i"}]), encoding="utf-8")
    (data_dir / "some-array.json").write_text(json.dumps([{"id": "x"}]), encoding="utf-8")
    (data_dir / "legacy.json").write_text(json.dumps({"blueprint": []}), encoding="utf-8")
    (data_dir / "_module-template.json").write_text("{}", encoding="utf-8")
    (data_dir / "broken.json").write_text("{not json", encoding="utf-8")
    assert sq.discover_data_slugs() == ["ps-quiz-01"]


def test_dry_run_all_validates_without_db(
    data_dir: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture
) -> None:
    (data_dir / "ps-quiz-01.json").write_text(json.dumps(_doc()), encoding="utf-8")
    monkeypatch.setattr(sys, "argv", ["seed_questions.py", "--dry-run", "--all"])
    sq.main()
    out = capsys.readouterr().out
    assert "Validating modules: ['ps-quiz-01']" in out
    assert "[ps-quiz-01] validation OK: 2 questions, 1 route(s), required_count=2." in out
    assert "dry-run: validation OK — no DB writes." in out


def test_dry_run_fails_loudly_on_semantic_error(
    data_dir: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture
) -> None:
    doc = _doc()
    doc["questions"][1]["rubric"] = None
    (data_dir / "ps-quiz-01.json").write_text(json.dumps(doc), encoding="utf-8")
    monkeypatch.setattr(sys, "argv", ["seed_questions.py", "--dry-run", "--module", "ps-quiz-01"])
    with pytest.raises(SystemExit, match="validation FAILED — 1 error"):
        sq.main()
    out = capsys.readouterr().out
    assert "ERROR 01-Q02: question has text/code parts but rubric is null" in out


def test_load_and_validate_slug_mismatch(data_dir: Path) -> None:
    doc = _doc()
    (data_dir / "quiz-02.json").write_text(json.dumps(doc), encoding="utf-8")
    with pytest.raises(SystemExit, match="has slug='ps-quiz-01'"):
        sq.load_and_validate("quiz-02")


def test_warnings_print_but_do_not_fail(
    data_dir: Path, capsys: pytest.CaptureFixture
) -> None:
    doc = _doc()
    doc["questions"][0]["parts"][2]["pool"] = ["1", "3"]  # no-distractors warning
    (data_dir / "ps-quiz-01.json").write_text(json.dumps(doc), encoding="utf-8")
    sq.load_and_validate("ps-quiz-01")
    out = capsys.readouterr().out
    assert "WARN 01-Q01" in out and "validation OK" in out


# ------------------------------------------------------------------ --data-dir

def test_data_dir_flag_validates_bank_from_arbitrary_dir(
    data_dir: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture
) -> None:
    """--data-dir points load_and_validate at an arbitrary directory (the
    in-place course-contents validation path). The default DATA_DIR is left
    EMPTY so success proves the flag is what resolved the file."""
    bank = data_dir / "course-contents-module"
    bank.mkdir()
    (bank / "ps-quiz-01.json").write_text(json.dumps(_doc()), encoding="utf-8")
    monkeypatch.setattr(
        sys,
        "argv",
        ["seed_questions.py", "--dry-run", "--module", "ps-quiz-01", "--data-dir", str(bank)],
    )
    sq.main()
    out = capsys.readouterr().out
    assert "[ps-quiz-01] validation OK: 2 questions, 1 route(s), required_count=2." in out
    assert "dry-run: validation OK — no DB writes." in out


def test_data_dir_flag_drives_all_discovery(
    data_dir: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture
) -> None:
    bank = data_dir / "bank"
    bank.mkdir()
    (bank / "ps-quiz-01.json").write_text(json.dumps(_doc()), encoding="utf-8")
    (data_dir / "quiz-02.json").write_text(json.dumps(_doc()), encoding="utf-8")  # decoy
    monkeypatch.setattr(
        sys, "argv", ["seed_questions.py", "--dry-run", "--all", "--data-dir", str(bank)]
    )
    sq.main()
    out = capsys.readouterr().out
    assert "Validating modules: ['ps-quiz-01']" in out


def test_data_dir_flag_missing_file_fails_with_flagged_path(
    data_dir: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    bank = data_dir / "empty-bank"
    bank.mkdir()
    (data_dir / "ps-quiz-01.json").write_text(json.dumps(_doc()), encoding="utf-8")  # decoy
    monkeypatch.setattr(
        sys,
        "argv",
        ["seed_questions.py", "--dry-run", "--module", "ps-quiz-01", "--data-dir", str(bank)],
    )
    with pytest.raises(SystemExit, match="not found"):
        sq.main()


def test_data_dir_defaults_to_module_data_dir(
    data_dir: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture
) -> None:
    (data_dir / "ps-quiz-01.json").write_text(json.dumps(_doc()), encoding="utf-8")
    monkeypatch.setattr(
        sys, "argv", ["seed_questions.py", "--dry-run", "--module", "ps-quiz-01"]
    )
    sq.main()
    out = capsys.readouterr().out
    assert "[ps-quiz-01] validation OK" in out


# ------------------------------------------------- --replace-bank retirement

from datetime import date  # noqa: E402


class _FakeResult:
    """Stands in for a SQLAlchemy CursorResult: first()/iteration/rowcount."""

    def __init__(self, row=None, rows=(), rowcount=0):
        self._row = row
        self._rows = list(rows)
        self.rowcount = rowcount

    def first(self):
        return self._row

    def __iter__(self):
        return iter(self._rows)


class _FakeConn:
    """Records every (sql, params) executed; serves canned results in order."""

    def __init__(self, results):
        self.calls: list[tuple[str, dict | None]] = []
        self._results = list(results)

    def execute(self, clause, params=None):
        self.calls.append((str(clause), params))
        return self._results.pop(0)


def test_retirement_stamp_is_compact_date() -> None:
    assert sq.retirement_stamp(date(2026, 7, 29)) == "20260729"


def test_retirement_update_statement_shape() -> None:
    """The one sweep statement: stamps retired_on, archives the source with a
    per-row uuid disambiguator (same-day re-runs stay unique), and only ever
    touches ACTIVE rows of the one module."""
    sql = sq.RETIREMENT_UPDATE
    assert "set retired_on = :today" in sql
    assert "'zz-retired-' || :stamp || '-' || left(id::text, 8) || '/' || source" in sql
    assert "where module_id = :m" in sql
    assert "and retired_on is null" in sql  # already-retired rows are skipped
    assert "delete" not in sql.lower()  # retire, NEVER delete


def test_retire_active_questions_binds_module_and_date_and_reports_count() -> None:
    conn = _FakeConn([_FakeResult(rowcount=5)])
    n = sq.retire_active_questions(conn, "mod-1", date(2026, 7, 29))
    assert n == 5
    sql, params = conn.calls[0]
    assert sql == sq.RETIREMENT_UPDATE
    assert params == {"m": "mod-1", "today": date(2026, 7, 29), "stamp": "20260729"}


def test_retirement_applied_probes_information_schema() -> None:
    applied = _FakeConn([_FakeResult(row=(1,))])
    assert sq.retirement_applied(applied) is True
    assert "information_schema.columns" in applied.calls[0][0]
    assert "retired_on" in applied.calls[0][0]
    missing = _FakeConn([_FakeResult(row=None)])
    assert sq.retirement_applied(missing) is False


def test_ensure_retirement_applied_fails_clearly_without_the_migration() -> None:
    conn = _FakeConn([_FakeResult(row=None)])
    with pytest.raises(SystemExit, match="202617_question_retirement"):
        sq.ensure_retirement_applied(conn)
    # And is a no-op once the column exists.
    sq.ensure_retirement_applied(_FakeConn([_FakeResult(row=(1,))]))


def test_existing_rows_active_only_filters_retired() -> None:
    conn = _FakeConn([_FakeResult(rows=[])])
    sq._existing_rows(conn, "mod-1", active_only=True)
    assert "retired_on is null" in conn.calls[0][0]
    conn = _FakeConn([_FakeResult(rows=[])])
    sq._existing_rows(conn, "mod-1")  # pre-migration default: no filter
    assert "retired_on" not in conn.calls[0][0]


def test_replace_bank_requires_module(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture
) -> None:
    monkeypatch.setattr(sys, "argv", ["seed_questions.py", "--all", "--replace-bank"])
    with pytest.raises(SystemExit):
        sq.main()
    assert "--replace-bank requires --module" in capsys.readouterr().err


def test_replace_bank_dry_run_still_validates_without_db(
    data_dir: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture
) -> None:
    (data_dir / "ps-quiz-01.json").write_text(json.dumps(_doc()), encoding="utf-8")
    monkeypatch.setattr(
        sys,
        "argv",
        ["seed_questions.py", "--dry-run", "--module", "ps-quiz-01", "--replace-bank"],
    )
    sq.main()
    out = capsys.readouterr().out
    assert "dry-run: validation OK — no DB writes." in out


# --------------------------------------------------- sample-collapse warning

def test_sample_collapse_warns_when_sum_draws_shrinks_at_expected_samples_1() -> None:
    w = sq.sample_collapse_warning(10, 1, 2, "quiz-01.json")
    assert w is not None and w.startswith("WARN quiz-01.json:")
    assert "COLLAPSE 10 → 2" in w
    assert "/admin sample-settings" in w


def test_sample_collapse_silent_when_expected_samples_raised() -> None:
    assert sq.sample_collapse_warning(10, 6, 2, "quiz-01.json") is None


def test_sample_collapse_silent_when_sum_draws_not_smaller() -> None:
    assert sq.sample_collapse_warning(10, 1, 10, "quiz-01.json") is None
    assert sq.sample_collapse_warning(10, 1, 12, "quiz-01.json") is None
