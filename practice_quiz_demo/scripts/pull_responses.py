#!/usr/bin/env python3
"""Pull a module's graded responses for instructor-side grading (PRD §13).

Writes one Markdown file per student to out/<slug>/<student>.md containing the
questions, the student's answers, AND the instructor-only ideal answers / rubrics
/ MCQ keys. This file is instructor-side context for batch grading — it is NEVER
shown to students.

Usage:
  uv run pull_responses.py --module week1
  uv run pull_responses.py --all
"""

from __future__ import annotations

import argparse
import re
from pathlib import Path

from sqlalchemy import text

from db import get_engine, ROOT, all_slugs
from answered import is_answered


def slugify(name: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return s or "student"


def render_student(meta: dict, items: list[dict]) -> str:
    out: list[str] = []
    out.append(f"# {meta['name']} — {meta['label']} (GRADING COPY)")
    out.append("")
    out.append(f"- Email: {meta['email']}")
    out.append(f"- Code: {meta['code']}")
    status = "submitted" if meta["is_submitted"] else "NOT submitted"
    out.append(f"- Status: {status}")
    out.append(f"- Answered: {meta['answered']} / {meta['required']}")
    out.append("")
    out.append("> Contains instructor-only ideal answers, rubrics, and MCQ keys.")
    out.append("")
    out.append("---")
    out.append("")

    for i, it in enumerate(items, start=1):
        out.append(f"## {i}. [{it['source']}] {it['type']}")
        out.append("")
        out.append(it["prompt"])
        out.append("")
        if it["type"] == "mcq":
            for c in it["choices"] or []:
                marker = " ✅" if c["id"] == it["correct_choice"] else ""
                out.append(f"- ({c['id']}) {c['text']}{marker}")
            out.append("")
            picked = it.get("selected_choice")
            out.append(f"**Student choice:** {picked if picked else '(none)'}")
            out.append("")
            out.append(f"**Correct:** {it['correct_choice']}")
            if it.get("explanation"):
                out.append("")
                out.append(f"**Explanation:** {it['explanation']}")
        else:
            out.append("**Student answer:**")
            out.append("")
            out.append((it.get("answer_text") or "_(blank)_").strip())
            out.append("")
            out.append("**Ideal answer:**")
            out.append("")
            out.append((it.get("ideal_answer") or "").strip())
            out.append("")
            out.append("**Rubric:**")
            out.append("")
            out.append((it.get("rubric") or "").strip())
        out.append("")
        out.append("---")
        out.append("")

    return "\n".join(out).rstrip() + "\n"


def iter_student_grading(conn, slug: str):
    """Yield (meta, items) per student who has an attempt for the module.

    Shared by pull_responses (grading copies), export_grades (CSVs), and
    grade_and_email (bundles). `items` include instructor-only ideal_answer /
    rubric / correct_choice.
    """
    md = conn.execute(
        text("select id, label, required_count from modules where slug = :s"),
        {"s": slug},
    ).first()
    if not md:
        raise SystemExit(f"module '{slug}' not found")
    module_id, label, required = str(md[0]), str(md[1]), int(md[2])

    students = conn.execute(
        text(
            """
            select ac.id as code_id, ac.code, s.name, s.email,
                   a.id as attempt_id, a.is_submitted
            from access_codes ac
            join students s on s.id = ac.student_id
            left join attempts a on a.access_code_id = ac.id
            where ac.module_id = :m
            order by s.name
            """
        ),
        {"m": module_id},
    ).mappings().all()

    for st in students:
        if not st["attempt_id"]:
            continue
        rows = conn.execute(
            text(
                """
                select aq.order_index, q.source, q.type, q.prompt, q.choices,
                       q.topic_group, q.difficulty,
                       q.correct_choice, q.explanation, q.ideal_answer, q.rubric,
                       r.answer_text, r.selected_choice
                from attempt_questions aq
                join questions q on q.id = aq.question_id
                left join responses r
                  on r.attempt_id = aq.attempt_id and r.question_id = q.id
                where aq.attempt_id = :a and aq.is_practice = false
                order by aq.order_index
                """
            ),
            {"a": st["attempt_id"]},
        ).mappings().all()

        items = [dict(r) for r in rows]
        answered = sum(
            1
            for it in items
            if is_answered(it["type"], it.get("answer_text"), it.get("selected_choice"))
        )
        meta = {
            "name": st["name"],
            "email": st["email"],
            "code": st["code"],
            "slug": slug,
            "label": label,
            "is_submitted": st["is_submitted"],
            "answered": answered,
            "required": required,
        }
        yield meta, items


def pull_module(conn, slug: str) -> int:
    out_dir = ROOT / "out" / slug
    out_dir.mkdir(parents=True, exist_ok=True)
    written = 0
    for meta, items in iter_student_grading(conn, slug):
        path = out_dir / f"{slugify(meta['name'])}.md"
        path.write_text(render_student(meta, items), encoding="utf-8")
        written += 1
    print(f"[{slug}] wrote {written} grading file(s) to {out_dir}")
    return written


def main() -> None:
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--module", help="Slug of the module to pull.")
    g.add_argument("--all", action="store_true", help="Pull every module.")
    args = ap.parse_args()

    engine = get_engine()
    with engine.connect() as conn:
        # --all walks every SEEDED module (DB), not data files
        slugs = all_slugs(conn) if args.all else [args.module]
        for slug in slugs:
            pull_module(conn, slug)


if __name__ == "__main__":
    main()
