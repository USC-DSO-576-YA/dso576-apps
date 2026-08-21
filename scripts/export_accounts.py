#!/usr/bin/env python3
"""Export the weekly account GLEAN / at-risk twin (FERPA plan §2.4, §5.2).

One row per real-section pseudonymous account — the durable weekly OneDrive
record AND the at-risk outreach list. Handle-keyed, date-only, no names:

  handle, section, chips (Never signed in / Low participation / Struggling),
  latest check-in status + date, participation ×2 (in-class rate + quiz
  committed total), and a note-set flag (so weekly outreach doesn't
  double-nudge someone who already has an instructor note).

Chips mirror the admin Accounts tab:
  - "Never signed in"    -> accounts.first_login_on IS NULL (the delivery-
                            failure detector).
  - "Low participation"  -> in-class rate below the threshold, SUPPRESSED for
                            accounts younger than ~2 weeks (created_on): a
                            late add must not carry a false "behind" signal
                            (plan §2.4 late-enrollee fairness).
  - "Struggling"         -> latest check-in status is 'struggling'.

WARM-UP sessions are excluded from the participation math (shared with
pull_responses). Join a handle to a person offline against whatever record the
instructor keeps OUTSIDE this repo (this app stores no names), then do the
outreach from USC email. Non-real sections and the two
instructor PREVIEW accounts are excluded.

Writes to `scripts/out/accounts.csv` (gitignored). LOCAL-ONLY, read-only DB.

--out DIR moves the OUTPUT ROOT (default: scripts/out/) so the weekly record
can land directly in an instructor-selected protected folder instead of the
repository. Same meaning as pull_responses.py --out and export_grades.py --out.

Usage:
  uv run export_accounts.py                 # -> scripts/out/accounts.csv
  uv run export_accounts.py --out /protected/2026-08-21
  uv run export_accounts.py --dry-run       # print the plan; NO DB
"""

from __future__ import annotations

import argparse
import csv
from datetime import date
from pathlib import Path

from pull_responses import (
    load_inclass_counts,
    participation_rate,
    resolve_out_root,
)

COLS = [
    "handle", "section", "chips",
    "checkin_status", "checkin_date",
    "inclass_submitted", "inclass_sessions_held", "inclass_rate",
    "quiz_committed_total", "note_set",
]

LOW_PARTICIPATION_THRESHOLD = 0.5
YOUNG_DAYS = 14  # late-enrollee grace: ~2 weeks


def account_chips(
    first_login_on,
    checkin_status: str | None,
    inclass_rate: float | None,
    age_days: int | None,
) -> list[str]:
    """PURE: the at-risk chips for one account (plan §2.4 order + suppression)."""
    chips: list[str] = []
    if first_login_on is None:
        chips.append("Never signed in")
    young = age_days is not None and age_days < YOUNG_DAYS
    if inclass_rate is not None and inclass_rate < LOW_PARTICIPATION_THRESHOLD and not young:
        chips.append("Low participation")
    if checkin_status == "struggling":
        chips.append("Struggling")
    return chips


def _age_days(created_on, today: date) -> int | None:
    if created_on is None:
        return None
    return (today - created_on).days


def build_rows(conn, today: date | None = None) -> list[dict]:
    from sqlalchemy import text

    today = today or date.today()

    accounts = conn.execute(
        text(
            """
            select st.id, st.handle, st.section_id, st.first_login_on,
                   st.created_on,
                   (st.instructor_note is not null and st.instructor_note <> '')
                     as note_set
            from accounts st
            join sections sec on sec.id = st.section_id
            where sec.is_real
              and st.preview_owner is null
            order by st.section_id, st.handle
            """
        )
    ).mappings().all()

    held_by_section, submitted = load_inclass_counts(conn)

    # Latest check-in per account (id desc = most recent; the feed's ordering).
    latest_checkin: dict[str, dict] = {}
    for r in conn.execute(
        text(
            """
            select distinct on (account_id) account_id, status, created_on
            from account_checkins
            order by account_id, id desc
            """
        )
    ).mappings():
        latest_checkin[str(r["account_id"])] = {
            "status": r["status"],
            "date": r["created_on"],
        }

    quiz_total: dict[str, int] = {}
    for r in conn.execute(
        text(
            """
            select a.account_id, count(*)
            from attempt_items ai
            join attempts a on a.id = ai.attempt_id
            where ai.is_committed
            group by a.account_id
            """
        )
    ):
        quiz_total[str(r[0])] = int(r[1])

    rows: list[dict] = []
    for st in accounts:
        aid = str(st["id"])
        section = str(st["section_id"])
        held = held_by_section.get(section, 0)
        subs = submitted.get((aid, section), 0)
        rate = subs / held if held > 0 else None
        checkin = latest_checkin.get(aid, {})
        chips = account_chips(
            st["first_login_on"],
            checkin.get("status"),
            rate,
            _age_days(st["created_on"], today),
        )
        rows.append(
            {
                "handle": st["handle"],
                "section": section,
                "chips": "; ".join(chips),
                "checkin_status": checkin.get("status") or "",
                "checkin_date": checkin.get("date").isoformat() if checkin.get("date") else "",
                "inclass_submitted": subs,
                "inclass_sessions_held": held,
                "inclass_rate": participation_rate(subs, held),
                "quiz_committed_total": quiz_total.get(aid, 0),
                "note_set": "yes" if st["note_set"] else "",
            }
        )
    return rows


def main() -> None:
    ap = argparse.ArgumentParser(
        description="Export the weekly account glean / at-risk list (handle-keyed)."
    )
    ap.add_argument(
        "--out",
        type=Path,
        help=(
            "Output ROOT directory (default: scripts/out/) — e.g. an "
            "instructor-selected protected folder. Writes <root>/accounts.csv. "
            "Same meaning as pull_responses.py --out."
        ),
    )
    ap.add_argument(
        "--dry-run",
        "--dry",
        dest="dry_run",
        action="store_true",
        help="Compile/import only; do not connect to the DB.",
    )
    args = ap.parse_args()
    out_root = resolve_out_root(args.out)

    if args.dry_run:
        print(
            f"export_accounts: dry run — would write {out_root / 'accounts.csv'}. "
            "No DB connection."
        )
        return

    from db import get_engine

    out_root.mkdir(parents=True, exist_ok=True)
    out_path = out_root / "accounts.csv"

    engine = get_engine()
    with engine.connect() as conn:
        rows = build_rows(conn)

    with out_path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=COLS)
        w.writeheader()
        w.writerows(rows)

    print(f"exported {len(rows)} account(s) -> {out_path}")


if __name__ == "__main__":
    main()
