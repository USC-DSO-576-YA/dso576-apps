#!/usr/bin/env python3
"""Pull a quiz's COMMITTED responses for instructor records (v2).

v2 is records/export only — the in-app AI already grades short answers and the
reveal is shown in the app. This writes one Markdown grading copy per student to
out/<slug>/<student>.md from the `export_responses` view: the committed questions,
the student's answers, the stored AI evaluation, AND the instructor-only ideal
answers / rubrics / MCQ keys. Never shown to students.

Debug students (section 'debug', is_real=false) are excluded.

Usage:
  uv run pull_responses.py --module quiz-01
  uv run pull_responses.py --all
"""

from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

from sqlalchemy import text

from db import get_engine, ROOT, all_slugs


def slugify(name: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return s or "student"


def _as_obj(value):
    """jsonb columns may arrive as str or already-parsed; normalize to obj."""
    if value is None:
        return None
    if isinstance(value, (dict, list)):
        return value
    try:
        return json.loads(value)
    except Exception:
        return None


def iter_student_grading(conn, slug: str):
    """Yield (meta, items) per real student with a committed item for the quiz.

    Shared by pull_responses (grading copies) and export_grades (CSVs). `items`
    include instructor-only ideal_answer / rubric / correct_choice and the stored
    AI evaluation (verdict + feedback).
    """
    md = conn.execute(
        text("select id, label, quiz_number, required_count from modules where slug = :s"),
        {"s": slug},
    ).first()
    if not md:
        raise SystemExit(f"module '{slug}' not found")
    label, quiz_number, required = str(md[1]), int(md[2]), int(md[3])

    rows = conn.execute(
        text(
            """
            select er.student_id, er.student_name, er.student_email, er.section_id,
                   er.order_index, er.is_homework, er.type, er.prompt, er.choices,
                   er.topic_group, er.difficulty,
                   er.correct_choice, er.explanation, er.ideal_answer, er.rubric,
                   er.answer_text, er.selected_choice, er.is_correct, er.verdict,
                   er.ai_evaluation, er.ai_model, er.committed_at,
                   ac.code
            from export_responses er
            join students st on st.id = er.student_id
            join sections sec on sec.id = st.section_id
            left join access_codes ac on ac.student_id = er.student_id
            where er.module_slug = :s and er.is_committed and sec.is_real
            order by er.student_name, er.order_index
            """
        ),
        {"s": slug},
    ).mappings().all()

    # Group by student (rows are ordered by name then order_index).
    by_student: dict[str, list[dict]] = {}
    student_meta: dict[str, dict] = {}
    for r in rows:
        sid = str(r["student_id"])
        by_student.setdefault(sid, []).append(dict(r))
        student_meta.setdefault(
            sid,
            {
                "name": r["student_name"],
                "email": r["student_email"],
                "code": r["code"],
                "section": r["section_id"],
            },
        )

    for sid, items in by_student.items():
        committed_homework = sum(1 for it in items if it["is_homework"])
        meta = {
            **student_meta[sid],
            "slug": slug,
            "label": label,
            "quiz_number": quiz_number,
            "committed": len(items),
            "committed_homework": committed_homework,
            "required": required,
        }
        yield meta, items


def render_student(meta: dict, items: list[dict]) -> str:
    out: list[str] = []
    out.append(f"# {meta['name']} — {meta['label']} (RECORDS COPY)")
    out.append("")
    out.append(f"- Email: {meta.get('email') or '—'}")
    out.append(f"- Code: {meta.get('code') or '—'}")
    out.append(f"- Section: {meta.get('section') or '—'}")
    out.append(f"- Homework committed: {meta['committed_homework']} / {meta['required']}")
    out.append(f"- Total committed: {meta['committed']}")
    out.append("")
    out.append("> Contains instructor-only ideal answers, rubrics, MCQ keys, and the stored AI evaluation.")
    out.append("")
    out.append("---")
    out.append("")

    for i, it in enumerate(items, start=1):
        tag = "homework" if it["is_homework"] else "practice"
        out.append(f"## {i}. {it['type']} ({tag})")
        out.append("")
        out.append(it["prompt"])
        out.append("")
        if it["type"] == "mcq":
            for c in _as_obj(it["choices"]) or []:
                marker = " ✅" if c["id"] == it["correct_choice"] else ""
                out.append(f"- ({c['id']}) {c['text']}{marker}")
            out.append("")
            out.append(f"**Student choice:** {it.get('selected_choice') or '(none)'}")
            out.append(f"**Correct:** {it['correct_choice']}  ({'correct' if it.get('is_correct') else 'incorrect'})")
            if it.get("explanation"):
                out.append("")
                out.append(f"**Explanation:** {it['explanation']}")
        else:
            out.append("**Student answer:**")
            out.append("")
            out.append((it.get("answer_text") or "_(blank)_").strip())
            out.append("")
            ev = _as_obj(it.get("ai_evaluation"))
            verdict = it.get("verdict") or (ev.get("verdict") if ev else None)
            out.append(f"**AI verdict:** {verdict or '(not evaluated)'}  [{it.get('ai_model') or '—'}]")
            if ev and ev.get("feedback_markdown"):
                out.append(f"**AI feedback:** {ev['feedback_markdown']}")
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


def pull_module(conn, slug: str) -> int:
    out_dir = ROOT / "out" / slug
    out_dir.mkdir(parents=True, exist_ok=True)
    written = 0
    for meta, items in iter_student_grading(conn, slug):
        path = out_dir / f"{slugify(meta['name'])}.md"
        path.write_text(render_student(meta, items), encoding="utf-8")
        written += 1
    print(f"[{slug}] wrote {written} records file(s) to {out_dir}")
    return written


def main() -> None:
    ap = argparse.ArgumentParser(
        description="Write one Markdown grading copy per student for a quiz."
    )
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--module", help="Slug of the quiz to pull (e.g. quiz-01).")
    g.add_argument("--all", action="store_true", help="Pull every quiz.")
    args = ap.parse_args()

    engine = get_engine()
    with engine.connect() as conn:
        slugs = all_slugs(conn) if args.all else [args.module]
        for slug in slugs:
            pull_module(conn, slug)


if __name__ == "__main__":
    main()
