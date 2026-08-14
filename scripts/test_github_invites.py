"""Pure tests for github_invites.py — the parts that never touch the network:
username normalization / validation and survey parsing. NO API, NO DB.

Run: uv run pytest test_github_invites.py
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import github_invites as gi  # noqa: E402


def test_normalize_strips_url_and_at() -> None:
    assert gi.normalize_github("https://github.com/octocat") == "octocat"
    assert gi.normalize_github("github.com/octocat/") == "octocat"
    assert gi.normalize_github("www.github.com/Octo-Cat?tab=repositories") == "Octo-Cat"
    assert gi.normalize_github("@octocat") == "octocat"
    assert gi.normalize_github("  octocat  ") == "octocat"


def test_valid_usernames() -> None:
    assert gi.is_valid_username("octocat")
    assert gi.is_valid_username("Octo-Cat")
    assert gi.is_valid_username("a")
    assert gi.is_valid_username("a" * 39)


def test_invalid_usernames() -> None:
    assert not gi.is_valid_username("")
    assert not gi.is_valid_username("-octocat")     # leading hyphen
    assert not gi.is_valid_username("octocat-")      # trailing hyphen
    assert not gi.is_valid_username("octo--cat")     # double hyphen
    assert not gi.is_valid_username("a" * 40)        # too long
    assert not gi.is_valid_username("ada@usc.edu")   # an email, not a username


def test_read_survey_normalizes_and_dedups(tmp_path: Path) -> None:
    p = tmp_path / "survey.csv"
    p.write_text(
        "Email,GitHub Username\n"
        "ada@usc.edu,https://github.com/ada-lovelace\n"
        "bo@usc.edu,@ada-lovelace\n"        # duplicate (case/url variant) -> dropped
        "cy@usc.edu,\n"                       # blank -> skipped
        "dee@usc.edu,octocat\n",
        encoding="utf-8",
    )
    rows = gi.read_survey(p)
    assert [r["username"] for r in rows] == ["ada-lovelace", "octocat"]
    assert rows[0]["email"] == "ada@usc.edu"


def test_read_survey_reads_a_qualtrics_export(tmp_path: Path) -> None:
    """Qualtrics: question-text headers + a two-row metadata preamble whose
    second row is `{"ImportId": ...}`. Both must be handled with no flags."""
    p = tmp_path / "qualtrics.csv"
    p.write_text(
        '"Recipient Email","What is your GitHub username?"\n'
        '"Recipient Email","What is your GitHub username?"\n'
        '"{""ImportId"":""RecipientEmail""}","{""ImportId"":""QID7""}"\n'
        '"ada@usc.edu","https://github.com/ada-lovelace"\n'
        '"dee@usc.edu","@octocat"\n',
        encoding="utf-8",
    )
    rows = gi.read_survey(p)
    # The two preamble rows must NOT show up as students.
    assert [r["username"] for r in rows] == ["ada-lovelace", "octocat"]
    assert rows[0]["email"] == "ada@usc.edu"


def test_strip_export_preamble_leaves_a_plain_csv_alone() -> None:
    rows = [{"GitHub Username": "octocat"}, {"GitHub Username": "ada"}]
    assert gi.strip_export_preamble(rows) == rows


def test_exact_header_match_beats_the_substring_fallback() -> None:
    # A Qualtrics-ish long header AND an exact one: the exact one wins.
    fields = ["What is your GitHub username?", "github username"]
    assert gi._pick(fields, None, gi.USERNAME_HEADERS, gi.USERNAME_HEADER_CONTAINS) == (
        "github username"
    )


def test_partition_by_format() -> None:
    rows = [
        {"username": "octocat", "email": ""},
        {"username": "-bad", "email": "x@usc.edu"},
        {"username": "Good-One", "email": ""},
    ]
    ok, bad = gi.partition_by_format(rows)
    assert [r["username"] for r in ok] == ["octocat", "Good-One"]
    assert [r["username"] for r in bad] == ["-bad"]
