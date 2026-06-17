#!/usr/bin/env python3
"""Export student entries to spreadsheet-ready CSVs for grading (PRD §13).

Pulls every student's graded answers for a module and writes two CSVs you can
open in Excel / Google Sheets / pandas:

  out/<slug>/responses.csv  — long form: ONE ROW PER (student, question).
      Includes the prompt, the student's answer, the key (instructor-only),
      auto-computed `mcq_correct` for MCQs, and BLANK `score` / `comment`
      columns for you (or an LLM) to fill for short-answers.

  out/<slug>/summary.csv    — ONE ROW PER student: submitted?, answered/required,
      auto MCQ score (mcq_correct / mcq_total / mcq_pct), plus BLANK
      `sa_score` / `total` columns to fill.

MCQs are graded automatically (we hold the key). Short-answers are left blank —
grade them by hand, or generate feedback with grade_and_email.py.

Usage:
  uv run export_grades.py --module week1
  uv run export_grades.py --all
"""

from __future__ import annotations

import argparse
import csv

from sqlalchemy import text

from db import get_engine, ROOT, all_slugs
from pull_responses import iter_student_grading, slugify

RESP_COLS = [
    "module", "student_name", "email", "submitted", "order", "source", "type",
    "topic_group", "difficulty", "prompt", "student_answer", "selected_choice",
    "correct_choice", "mcq_correct", "ideal_answer", "rubric", "score", "comment",
]
SUMMARY_COLS = [
    "module", "student_name", "email", "submitted", "answered", "required",
    "mcq_correct", "mcq_total", "mcq_pct", "sa_score", "total",
]


def mcq_is_correct(item: dict) -> bool | None:
    """True/False for MCQs (auto-graded); None for short-answers."""
    if item["type"] != "mcq":
        return None
    return item.get("selected_choice") == item.get("correct_choice")


def export_module(conn, slug: str) -> int:
    out_dir = ROOT / "out" / slug
    out_dir.mkdir(parents=True, exist_ok=True)

    resp_rows: list[dict] = []
    summary_rows: list[dict] = []

    for meta, items in iter_student_grading(conn, slug):
        mcq_total = mcq_correct = 0
        for it in items:
            ok = mcq_is_correct(it)
            if it["type"] == "mcq":
                mcq_total += 1
                mcq_correct += 1 if ok else 0
            resp_rows.append(
                {
                    "module": slug,
                    "student_name": meta["name"],
                    "email": meta["email"],
                    "submitted": meta["is_submitted"],
                    "order": it["order_index"],
                    "source": it["source"],
                    "type": it["type"],
                    "topic_group": it.get("topic_group"),
                    "difficulty": it.get("difficulty"),
                    "prompt": it["prompt"],
                    "student_answer": (it.get("answer_text") or "").strip(),
                    "selected_choice": it.get("selected_choice") or "",
                    "correct_choice": it.get("correct_choice") or "",
                    "mcq_correct": "" if ok is None else ok,
                    "ideal_answer": (it.get("ideal_answer") or "").strip(),
                    "rubric": (it.get("rubric") or "").strip(),
                    "score": "",     # fill for short-answers
                    "comment": "",   # fill for short-answers
                }
            )
        summary_rows.append(
            {
                "module": slug,
                "student_name": meta["name"],
                "email": meta["email"],
                "submitted": meta["is_submitted"],
                "answered": meta["answered"],
                "required": meta["required"],
                "mcq_correct": mcq_correct,
                "mcq_total": mcq_total,
                "mcq_pct": round(100 * mcq_correct / mcq_total) if mcq_total else "",
                "sa_score": "",  # fill (short-answer points)
                "total": "",     # fill (mcq + short-answer)
            }
        )

    _write_csv(out_dir / "responses.csv", RESP_COLS, resp_rows)
    _write_csv(out_dir / "summary.csv", SUMMARY_COLS, summary_rows)
    print(
        f"[{slug}] wrote {len(summary_rows)} student(s): "
        f"{out_dir/'responses.csv'} ({len(resp_rows)} rows) + {out_dir/'summary.csv'}"
    )
    return len(summary_rows)


def _write_csv(path, cols: list[str], rows: list[dict]) -> None:
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=cols)
        w.writeheader()
        w.writerows(rows)


def main() -> None:
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--module", help="Slug of the module to export.")
    g.add_argument("--all", action="store_true", help="Export every seeded module.")
    args = ap.parse_args()

    engine = get_engine()
    with engine.connect() as conn:
        # --all walks every SEEDED module (DB), not data files
        slugs = all_slugs(conn) if args.all else [args.module]
        for slug in slugs:
            export_module(conn, slug)


if __name__ == "__main__":
    main()
