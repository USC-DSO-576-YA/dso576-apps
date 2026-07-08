#!/usr/bin/env python3
"""Export a quiz's COMMITTED responses to spreadsheet-ready CSVs (v2, records-only).

v2: short answers are graded in-app by the AI; this just exports the stored
feedback. Writes two CSVs from the `export_responses` view:

  out/<slug>/responses.csv  — ONE ROW PER (student, committed question): prompt,
      student answer, MCQ key + auto `mcq_correct`, and the stored AI feedback /
      model for short answers, plus the instructor-only ideal/rubric.

  out/<slug>/summary.csv    — ONE ROW PER student: committed_homework/required,
      total committed, and the auto MCQ score.

Non-real sections (is_real=false) and the instructor PREVIEW students
(students.preview_owner is not null) are excluded (via pull_responses.
iter_student_grading — the shared reader).

Usage:
  uv run export_grades.py --module quiz-01
  uv run export_grades.py --all
  uv run export_grades.py --module quiz-01 --dry-run   # print the plan, NO DB
"""

from __future__ import annotations

import argparse
import csv

from db import get_engine, ROOT, all_slugs
from pull_responses import _as_obj, iter_student_grading

RESP_COLS = [
    "module", "student_name", "email", "section", "order", "is_homework", "type",
    "topic_group", "difficulty", "prompt", "student_answer", "selected_choice",
    "correct_choice", "mcq_correct", "ai_feedback", "ai_model",
    "ideal_answer", "rubric",
]
SUMMARY_COLS = [
    "module", "student_name", "email", "section", "committed_homework", "required",
    "total_committed", "mcq_correct", "mcq_total", "mcq_pct",
]


def mcq_is_correct(item: dict) -> bool | None:
    """True/False for MCQs (uses the stored is_correct); None for short-answers."""
    if item["type"] != "mcq":
        return None
    val = item.get("is_correct")
    if val is None:  # fall back to comparing the key if is_correct wasn't set
        return item.get("selected_choice") == item.get("correct_choice")
    return bool(val)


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
            ev = _as_obj(it.get("ai_evaluation"))
            resp_rows.append(
                {
                    "module": slug,
                    "student_name": meta["name"],
                    "email": meta.get("email") or "",
                    "section": meta.get("section") or "",
                    "order": it["order_index"],
                    "is_homework": it["is_homework"],
                    "type": it["type"],
                    "topic_group": it.get("topic_group"),
                    "difficulty": it.get("difficulty"),
                    "prompt": it["prompt"],
                    "student_answer": (it.get("answer_text") or "").strip(),
                    "selected_choice": it.get("selected_choice") or "",
                    "correct_choice": it.get("correct_choice") or "",
                    "mcq_correct": "" if ok is None else ok,
                    "ai_feedback": (ev.get("feedback_markdown") if ev else "") or "",
                    "ai_model": it.get("ai_model") or "",
                    "ideal_answer": (it.get("ideal_answer") or "").strip(),
                    "rubric": (it.get("rubric") or "").strip(),
                }
            )
        summary_rows.append(
            {
                "module": slug,
                "student_name": meta["name"],
                "email": meta.get("email") or "",
                "section": meta.get("section") or "",
                "committed_homework": meta["committed_homework"],
                "required": meta["required"],
                "total_committed": meta["committed"],
                "mcq_correct": mcq_correct,
                "mcq_total": mcq_total,
                "mcq_pct": round(100 * mcq_correct / mcq_total) if mcq_total else "",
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
    ap = argparse.ArgumentParser(
        description="Export a quiz's committed responses to spreadsheet-ready CSVs."
    )
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--module", help="Slug of the module to export.")
    g.add_argument("--all", action="store_true", help="Export every seeded module.")
    ap.add_argument(
        "--dry-run",
        "--dry",
        dest="dry_run",
        action="store_true",
        help="Print the resolved export plan only; do not connect to the DB.",
    )
    args = ap.parse_args()

    if args.dry_run:
        scope = (
            "every seeded module (slugs resolved from the DB at run time)"
            if args.all
            else f"module '{args.module}'"
        )
        print(
            f"export_grades: dry run — would export {scope} to "
            f"{ROOT / 'out'}/<slug>/responses.csv + summary.csv. No DB connection."
        )
        return

    engine = get_engine()
    with engine.connect() as conn:
        # --all walks every SEEDED module (DB), not data files
        slugs = all_slugs(conn) if args.all else [args.module]
        for slug in slugs:
            export_module(conn, slug)


if __name__ == "__main__":
    main()
