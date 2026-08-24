#!/usr/bin/env python3
"""Export a quiz's COMMITTED responses to spreadsheet-ready CSVs (parts model).

Writes two CSVs from the `export_responses` view:

  out/<slug>/responses.csv  — ONE ROW PER (student, committed question):
      route/title/prompt, the per-part answers + stored auto-part grades
      (answers / part_correct as JSON cells), the per-item
      auto_parts_correct/auto_parts_total + open-part answered counts, the
      stored AI feedback/model, and the instructor-only answer_key / rubric.

  out/<slug>/summary.csv    — ONE ROW PER student: committed_homework /
      required, total committed, and the auto-part score
      (auto_parts_correct / auto_parts_total + open parts answered) —
      the plan-§9 replacement for the old mcq_pct.

Auto-part counts read the STORED part_correct (written at commit / re-graded
by the seeder) — this script never re-grades. Non-real sections and the
instructor PREVIEW students are excluded (via pull_responses.
iter_student_grading — the shared reader).

Sample-quiz semantics (202616): is_homework and the `required` column come
from the shared reader under the CURRENT module settings (expected_samples /
sample_size_override) — re-exporting after an admin changes those settings
can differ from an earlier, historical export.

--out DIR moves the OUTPUT ROOT (default: scripts/out/) so a weekly pull can
land directly in an instructor-selected protected folder instead of the
repository; the <root>/<slug>/ layout is unchanged. Same meaning as
pull_responses.py --out and export_accounts.py --out.

Usage:
  uv run export_grades.py --module quiz-01
  uv run export_grades.py --all
  uv run export_grades.py --module quiz-01 --out /protected/2026-08-21
  uv run export_grades.py --module quiz-01 --dry-run   # print the plan, NO DB
"""

from __future__ import annotations

import argparse
import csv
import json
from pathlib import Path

from db import get_engine, all_slugs
from grading import item_part_stats
from pull_responses import _as_obj, iter_student_grading, resolve_out_root

RESP_COLS = [
    "module", "handle", "section", "order", "is_homework",
    "route", "title", "prompt", "answers", "part_correct",
    "auto_parts_correct", "auto_parts_total",
    "open_parts_answered", "open_parts_total",
    "is_correct", "ai_feedback", "ai_model", "answer_key", "rubric",
]
SUMMARY_COLS = [
    "module", "handle", "section", "committed_homework", "required",
    "total_committed", "auto_parts_correct", "auto_parts_total",
    "open_parts_answered", "open_parts_total",
]


def _json_cell(value) -> str:
    obj = _as_obj(value)
    return json.dumps(obj, ensure_ascii=False) if obj is not None else ""


def build_rows(slug: str, meta: dict, items: list[dict]) -> tuple[list[dict], dict]:
    """PURE: one student's (response rows, summary row)."""
    resp_rows: list[dict] = []
    totals = {"auto_parts_correct": 0, "auto_parts_total": 0,
              "open_parts_answered": 0, "open_parts_total": 0}

    for it in items:
        parts = _as_obj(it["parts"]) or []
        answers = _as_obj(it.get("answers")) or {}
        part_correct = _as_obj(it.get("part_correct")) or {}
        stats = item_part_stats(parts, answers, part_correct)
        for k in totals:
            totals[k] += stats[k]
        ev = _as_obj(it.get("ai_evaluation"))
        resp_rows.append(
            {
                "module": slug,
                "handle": meta["handle"],
                "section": meta.get("section") or "",
                "order": it["order_index"],
                "is_homework": it["is_homework"],
                "route": it["route"],
                "title": it["title"],
                "prompt": it["prompt"],
                "answers": _json_cell(it.get("answers")),
                "part_correct": _json_cell(it.get("part_correct")),
                "auto_parts_correct": stats["auto_parts_correct"],
                "auto_parts_total": stats["auto_parts_total"],
                "open_parts_answered": stats["open_parts_answered"],
                "open_parts_total": stats["open_parts_total"],
                "is_correct": "" if it.get("is_correct") is None else bool(it["is_correct"]),
                "ai_feedback": (ev.get("feedback_markdown") if ev else "") or "",
                "ai_model": it.get("ai_model") or "",
                "answer_key": _json_cell(it.get("answer_key")),
                "rubric": (it.get("rubric") or "").strip(),
            }
        )

    summary_row = {
        "module": slug,
        "handle": meta["handle"],
        "section": meta.get("section") or "",
        "committed_homework": meta["committed_homework"],
        "required": meta["required"],
        "total_committed": meta["committed"],
        **totals,
    }
    return resp_rows, summary_row


def module_has_committed(conn, slug: str) -> bool:
    """Cheap EXISTS probe: does this module have ANY committed real-section
    response? Lets --skip-empty pass over seeded-but-unused modules without
    the full per-student export work (and without writing empty CSVs)."""
    from sqlalchemy import text

    return bool(
        conn.execute(
            text(
                """
                select exists(
                  select 1
                  from export_responses er
                  join accounts st on st.id = er.account_id
                  join sections sec on sec.id = st.section_id
                  where er.module_slug = :s and er.is_committed and sec.is_real
                )
                """
            ),
            {"s": slug},
        ).scalar()
    )


def export_module(conn, slug: str, out_root=None, skip_empty: bool = False) -> int:
    if skip_empty and not module_has_committed(conn, slug):
        print(f"[{slug}] skipped: no committed responses")
        return 0
    out_dir = resolve_out_root(out_root) / slug
    out_dir.mkdir(parents=True, exist_ok=True)

    resp_rows: list[dict] = []
    summary_rows: list[dict] = []
    for meta, items in iter_student_grading(conn, slug):
        rows, summary = build_rows(slug, meta, items)
        resp_rows.extend(rows)
        summary_rows.append(summary)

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
        "--out",
        type=Path,
        help=(
            "Output ROOT directory (default: scripts/out/) — e.g. an "
            "instructor-selected protected folder. The <root>/<slug>/ layout "
            "is unchanged. Same meaning as pull_responses.py --out."
        ),
    )
    ap.add_argument(
        "--include-empty",
        action="store_true",
        help=(
            "Also export modules with no committed real-section responses. "
            "By DEFAULT they are skipped (cheap EXISTS probe; no empty "
            "<slug>/ directory is written), which saves time with --all once "
            "many future modules are seeded."
        ),
    )
    ap.add_argument(
        "--dry-run",
        "--dry",
        dest="dry_run",
        action="store_true",
        help="Print the resolved export plan only; do not connect to the DB.",
    )
    args = ap.parse_args()
    out_root = resolve_out_root(args.out)

    if args.dry_run:
        scope = (
            "every seeded module (slugs resolved from the DB at run time)"
            if args.all
            else f"module '{args.module}'"
        )
        print(
            f"export_grades: dry run — would export {scope} to "
            f"{out_root}/<slug>/responses.csv + summary.csv. No DB connection."
        )
        return

    engine = get_engine()
    with engine.connect() as conn:
        # --all walks every SEEDED module (DB), not data files
        slugs = all_slugs(conn) if args.all else [args.module]
        for slug in slugs:
            export_module(conn, slug, out_root=out_root,
                          skip_empty=not args.include_empty)


if __name__ == "__main__":
    main()
