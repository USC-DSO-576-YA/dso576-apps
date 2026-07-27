"""Pure dry-run coverage for purge_term.py (FERPA plan §10): the truncate set
(root excluded), and the change plan (non-preview deletion incl. cascaded
codes, note-NULLing, preview preservation with re-minted codes). NO DB.

Run: uv run pytest test_purge_term.py
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import purge_term as pt  # noqa: E402

ENFORCED = {
    "accounts", "access_codes", "attempts", "attempt_items",
    "icw_submissions", "account_checkins", "eval_cache",
}


def test_truncate_set_excludes_root_accounts() -> None:
    truncate = pt.tables_to_truncate(ENFORCED)
    assert "accounts" not in truncate  # root gets row-level treatment, not truncate
    assert set(truncate) == {
        "access_codes", "attempts", "attempt_items",
        "icw_submissions", "account_checkins", "eval_cache",
    }


def test_plan_describes_all_three_steps() -> None:
    lines = pt.format_plan(
        pt.tables_to_truncate(ENFORCED),
        nonpreview_count=350,
        preview_handles=["S-PREVWP", "S-PREVWY"],
    )
    text = "\n".join(lines)
    assert "TRUNCATE" in text and "access_codes" in text
    assert "DELETE 350 non-preview account(s)" in text
    assert "cascade" in text
    assert "NULL their instructor_note" in text
    assert "RE-MINT" in text
    assert "S-PREVWP" in text and "S-PREVWY" in text


def test_confirm_phrase_is_exact() -> None:
    assert pt.CONFIRM_PHRASE == "purge the term"
