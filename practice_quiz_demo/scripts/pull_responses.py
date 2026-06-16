#!/usr/bin/env python3
"""Pull the week's graded responses for instructor-side grading (PRD §13).

Writes one Markdown file per student to out/week<N>/<student>.md containing the
questions, the student's answers, AND the instructor-only ideal answers / rubrics
/ MCQ keys. This file is instructor-side context for batch grading — it is NEVER
shown to students.

Usage:
  uv run pull_responses.py --week 1
"""

from __future__ import annotations

import argparse
import re
from pathlib import Path

from sqlalchemy import text

from db import get_engine, ROOT


def slugify(name: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return s or "student"


def render_student(meta: dict, items: list[dict]) -> str:
    out: list[str] = []
    out.append(f"# {meta['name']} — Week {meta['week']} (GRADING COPY)")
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


def iter_student_grading(conn, week: int):
    """Yield (meta, items) per student who has an attempt for the week.

    Shared by pull_responses (grading copies) and grade_and_email (bundles).
    `items` include instructor-only ideal_answer / rubric / correct_choice.
    """
    wk = conn.execute(
        text("select id, required_count from weeks where week_number = :w"),
        {"w": week},
    ).first()
    if not wk:
        raise SystemExit(f"week {week} not found")
    week_id, required = str(wk[0]), int(wk[1])

    students = conn.execute(
        text(
            """
            select ac.id as code_id, ac.code, s.name, s.email,
                   a.id as attempt_id, a.is_submitted
            from access_codes ac
            join students s on s.id = ac.student_id
            left join attempts a on a.access_code_id = ac.id
            where ac.week_id = :w
            order by s.name
            """
        ),
        {"w": week_id},
    ).mappings().all()

    for st in students:
        if not st["attempt_id"]:
            continue
        rows = conn.execute(
            text(
                """
                select aq.order_index, q.source, q.type, q.prompt, q.choices,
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
            if (it["type"] == "mcq" and it["selected_choice"])
            or (it["type"] == "short_answer" and (it["answer_text"] or "").strip())
        )
        meta = {
            "name": st["name"],
            "email": st["email"],
            "code": st["code"],
            "week": week,
            "is_submitted": st["is_submitted"],
            "answered": answered,
            "required": required,
        }
        yield meta, items


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--week", type=int, required=True)
    args = ap.parse_args()

    engine = get_engine()
    out_dir = ROOT / "out" / f"week{args.week}"
    out_dir.mkdir(parents=True, exist_ok=True)

    written = 0
    with engine.connect() as conn:
        for meta, items in iter_student_grading(conn, args.week):
            path = out_dir / f"{slugify(meta['name'])}.md"
            path.write_text(render_student(meta, items), encoding="utf-8")
            written += 1

    print(f"Wrote {written} grading file(s) to {out_dir}")


if __name__ == "__main__":
    main()
