"""Pure self-tests for the de-identification guardrail (check_deident.py) and
the shared enforced table set (deident_tables.py), driven by a mocked FK graph
+ mocked column rows. NO DB.

Run: uv run pytest test_check_deident.py
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import check_deident as cd  # noqa: E402
import deident_tables as dt  # noqa: E402


# A realistic post-migration FK graph (child, parent).
EDGES = [
    ("accounts", "sections"),          # accounts.section_id  (OUTBOUND)
    ("accounts", "modules"),           # accounts.pinned_module_id (OUTBOUND)
    ("access_codes", "accounts"),
    ("attempts", "accounts"),
    ("attempts", "modules"),
    ("attempt_items", "attempts"),
    ("attempt_items", "questions"),
    ("icw_submissions", "accounts"),
    ("icw_submissions", "icw_sessions"),
    ("account_checkins", "accounts"),
    ("icw_sessions", "sections"),
    ("icw_questions", "sections"),
    ("questions", "modules"),
    ("sections", "instructors"),
    ("sections", "modules"),           # current_module_id
]


# --------------------------------------------------------- enforced table set

def test_enforced_set_is_inbound_closure_plus_extra() -> None:
    enforced = dt.enforced_tables(EDGES)
    assert enforced == {
        "accounts", "access_codes", "attempts", "attempt_items",
        "icw_submissions", "account_checkins", "eval_cache",
    }


def test_direction_outbound_tables_excluded() -> None:
    """The DIRECTION check: outbound parents of accounts keep their timestamps
    and must NOT be in the enforced set (plan §7)."""
    enforced = dt.enforced_tables(EDGES)
    for outbound in ("sections", "modules", "icw_sessions", "instructors", "questions"):
        assert outbound not in enforced, outbound


def test_root_included() -> None:
    assert "accounts" in dt.enforced_tables(EDGES)
    assert "eval_cache" in dt.enforced_tables(EDGES)


# ------------------------------------------------------------ identity columns

def test_identity_offenders_flag_name_email_github_usc() -> None:
    cols = [
        ("accounts", "handle", "text"),
        ("accounts", "name", "text"),
        ("accounts", "email", "text"),
        ("accounts", "github_username", "text"),
        ("accounts", "usc_id", "text"),
        ("accounts", "instructor_note", "text"),
    ]
    offenders = cd.find_identity_offenders(cols)
    assert set(offenders) == {
        ("accounts", "name"), ("accounts", "email"),
        ("accounts", "github_username"), ("accounts", "usc_id"),
    }


def test_identity_allowlist_exempts_instructors_and_cron_health() -> None:
    cols = [
        ("instructors", "name", "text"),
        ("instructors", "email", "text"),
        ("instructors", "github_org", "text"),
        ("cron_health", "name", "text"),
    ]
    assert cd.find_identity_offenders(cols) == []


def test_identity_clean_schema_has_no_offenders() -> None:
    cols = [
        ("accounts", "handle", "text"),
        ("accounts", "instructor_note", "text"),
        ("account_checkins", "message", "text"),
    ]
    assert cd.find_identity_offenders(cols) == []


# --------------------------------------------------------------- time-of-day

def test_time_offenders_only_on_enforced_set() -> None:
    enforced = dt.enforced_tables(EDGES)
    cols = [
        ("accounts", "created_on", "date"),               # date OK
        ("accounts", "first_login_on", "date"),           # date OK
        ("attempt_items", "committed_on", "date"),        # date OK
        ("icw_sessions", "opened_at", "timestamp with time zone"),   # NOT enforced
        ("icw_sessions", "closes_at", "timestamp with time zone"),   # NOT enforced
        ("attempts", "started_at", "timestamp with time zone"),      # enforced -> offender
        ("account_checkins", "created_at", "timestamp without time zone"),  # offender
    ]
    offenders = cd.find_time_offenders(cols, enforced)
    assert set(offenders) == {
        ("attempts", "started_at"), ("account_checkins", "created_at"),
    }


def test_time_offenders_none_when_dates_only() -> None:
    enforced = dt.enforced_tables(EDGES)
    cols = [
        ("accounts", "created_on", "date"),
        ("attempt_items", "committed_on", "date"),
        ("account_checkins", "created_on", "date"),
    ]
    assert cd.find_time_offenders(cols, enforced) == []


# ----------------------------------------------------- export_responses view

def test_view_columns_exact_match_passes() -> None:
    assert cd.find_view_column_mismatch(list(cd.EXPORT_RESPONSES_COLS)) is None


def test_view_columns_missing_and_unexpected_reported() -> None:
    actual = [c for c in cd.EXPORT_RESPONSES_COLS if c != "handle"] + ["email"]
    mismatch = cd.find_view_column_mismatch(actual)
    assert mismatch is not None
    missing, unexpected = mismatch
    assert "handle" in missing and "email" in unexpected
