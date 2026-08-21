"""Pure tests for the account glean / at-risk chips (export_accounts.py). NO DB.

Run: uv run pytest test_export_accounts.py
"""

from __future__ import annotations

import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import export_accounts as ea  # noqa: E402


def test_never_signed_in_chip() -> None:
    chips = ea.account_chips(first_login_on=None, checkin_status=None,
                             inclass_rate=1.0, age_days=30)
    assert chips == ["Never signed in"]


def test_low_participation_chip() -> None:
    chips = ea.account_chips(first_login_on=date(2026, 8, 24), checkin_status="going_well",
                             inclass_rate=0.2, age_days=30)
    assert chips == ["Low participation"]


def test_low_participation_suppressed_for_young_account() -> None:
    """Late-enrollee fairness (plan §2.4): younger than ~2 weeks -> no chip."""
    chips = ea.account_chips(first_login_on=date(2026, 9, 20), checkin_status=None,
                             inclass_rate=0.0, age_days=5)
    assert "Low participation" not in chips


def test_struggling_chip() -> None:
    chips = ea.account_chips(first_login_on=date(2026, 8, 24), checkin_status="struggling",
                             inclass_rate=0.9, age_days=30)
    assert chips == ["Struggling"]


def test_multiple_chips_in_order() -> None:
    chips = ea.account_chips(first_login_on=None, checkin_status="struggling",
                             inclass_rate=0.1, age_days=30)
    assert chips == ["Never signed in", "Low participation", "Struggling"]


def test_no_rate_no_low_chip() -> None:
    """Zero-sessions guard: no rate (None) -> never a Low-participation chip."""
    chips = ea.account_chips(first_login_on=date(2026, 8, 24), checkin_status=None,
                             inclass_rate=None, age_days=30)
    assert chips == []


def test_age_days_helper() -> None:
    assert ea._age_days(date(2026, 8, 24), date(2026, 9, 7)) == 14
    assert ea._age_days(None, date(2026, 9, 7)) is None


# ------------------------------------------------------- --out (output root)

def test_out_root_redirects_accounts_csv(monkeypatch, capsys, tmp_path) -> None:
    """--out is the same output ROOT as the other exporters (shared resolver):
    the weekly record lands in <root>/accounts.csv, never in the repository."""
    import pull_responses as pr

    out = tmp_path / "protected"
    monkeypatch.setattr(
        sys, "argv", ["export_accounts.py", "--out", str(out), "--dry-run"]
    )
    ea.main()
    printed = capsys.readouterr().out
    assert str(out / "accounts.csv") in printed
    assert not out.exists()  # dry run creates nothing

    monkeypatch.setattr(sys, "argv", ["export_accounts.py", "--dry-run"])
    ea.main()
    assert str(pr.DEFAULT_OUT / "accounts.csv") in capsys.readouterr().out
