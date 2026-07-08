#!/usr/bin/env python3
"""Pull a quiz's COMMITTED responses for instructor records (v2).

v2 is records/export only — the in-app AI already grades short answers and the
reveal is shown in the app. This writes one Markdown grading copy per student to
out/<slug>/<student>.md from the `export_responses` view: the committed questions,
the student's answers, the stored AI evaluation, AND the instructor-only ideal
answers / rubrics / MCQ keys. Never shown to students.

--participation writes out/participation.csv instead: one row per student with
whole-term participation COUNTS (plan §5c — this replaces the separately-planned
export_participation.py). Per student: in-class submissions vs sessions held for
THEIR section (rate blank when the section has held no sessions yet — never a
division by zero), plus committed quiz items per module and in total. Counts and
timestamps only; response content never appears. Read-only. The formulas match
the admin Roster tab's two participation columns (no composite score).

Non-real sections (is_real=false) and the instructor PREVIEW students
(students.preview_owner is not null) are excluded from every output.

Usage:
  uv run pull_responses.py --module quiz-01
  uv run pull_responses.py --all
  uv run pull_responses.py --participation
  uv run pull_responses.py --module quiz-01 --dry-run   # print the plan, NO DB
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
    AI evaluation (feedback markdown + model).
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
                   er.answer_text, er.selected_choice, er.is_correct,
                   er.ai_evaluation, er.ai_model, er.committed_at,
                   ac.code
            from export_responses er
            join students st on st.id = er.student_id
            join sections sec on sec.id = st.section_id
            left join access_codes ac on ac.student_id = er.student_id
            where er.module_slug = :s and er.is_committed and sec.is_real
              and st.preview_owner is null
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
    out.append(
        "> Contains instructor-only ideal answers, rubrics, MCQ keys, "
        "and the stored AI evaluation."
    )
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
            graded = "correct" if it.get("is_correct") else "incorrect"
            out.append(f"**Correct:** {it['correct_choice']}  ({graded})")
            if it.get("explanation"):
                out.append("")
                out.append(f"**Explanation:** {it['explanation']}")
        else:
            out.append("**Student answer:**")
            out.append("")
            out.append((it.get("answer_text") or "_(blank)_").strip())
            out.append("")
            ev = _as_obj(it.get("ai_evaluation"))
            if ev and ev.get("feedback_markdown"):
                out.append(f"**AI feedback** [{it.get('ai_model') or '—'}]:")
                out.append("")
                out.append(ev["feedback_markdown"])
            else:
                out.append("**AI feedback:** (not evaluated)")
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


def participation_rate(submitted: int, held: int) -> str:
    """In-class rate as a CSV cell. ZERO-SESSIONS GUARD: no sessions held for
    the section yet -> blank (there is nothing to divide by), never 0%."""
    if held <= 0:
        return ""
    return f"{submitted / held:.3f}"


def pull_participation(conn, out_path: Path | None = None) -> int:
    """Write one CSV row per real-section student with participation counts.

    In-class: the student's icw_submissions whose SESSION belongs to their
    CURRENT section, over all sessions ever held for that section (whole
    term). Quiz: committed attempt_items per module (columns ordered by quiz
    number) + a total. Counts only — no response content.
    """
    students = conn.execute(
        text(
            """
            select st.id, st.name, st.email, st.section_id
            from students st
            join sections sec on sec.id = st.section_id
            where sec.is_real
              and st.preview_owner is null
            order by st.section_id, st.name
            """
        )
    ).mappings().all()

    held_by_section = {
        str(r[0]): int(r[1])
        for r in conn.execute(
            text("select section_id, count(*) from icw_sessions group by section_id")
        )
    }

    submitted: dict[tuple[str, str], int] = {}
    for r in conn.execute(
        text(
            """
            select sub.student_id, ses.section_id, count(*)
            from icw_submissions sub
            join icw_sessions ses on ses.id = sub.session_id
            group by sub.student_id, ses.section_id
            """
        )
    ):
        submitted[(str(r[0]), str(r[1]))] = int(r[2])

    modules = conn.execute(
        text("select id, slug, quiz_number from modules order by quiz_number")
    ).all()

    committed: dict[tuple[str, str], int] = {}
    for r in conn.execute(
        text(
            """
            select a.student_id, a.module_id, count(*)
            from attempt_items ai
            join attempts a on a.id = ai.attempt_id
            where ai.is_committed
            group by a.student_id, a.module_id
            """
        )
    ):
        committed[(str(r[0]), str(r[1]))] = int(r[2])

    out_path = out_path or (ROOT / "out" / "participation.csv")
    out_path.parent.mkdir(parents=True, exist_ok=True)

    import csv

    with out_path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(
            [
                "student_id",
                "name",
                "email",
                "section_id",
                "inclass_submitted",
                "inclass_sessions_held",
                "inclass_rate",
            ]
            + [f"{slug}_committed" for _mid, slug, _qn in modules]
            + ["quiz_committed_total"]
        )
        for st in students:
            sid = str(st["id"])
            section = str(st["section_id"])
            held = held_by_section.get(section, 0)
            subs = submitted.get((sid, section), 0)
            per_module = [committed.get((sid, str(mid)), 0) for mid, _slug, _qn in modules]
            writer.writerow(
                [
                    sid,
                    st["name"],
                    st["email"] or "",
                    section,
                    subs,
                    held,
                    participation_rate(subs, held),
                ]
                + per_module
                + [sum(per_module)]
            )

    print(f"[participation] wrote {len(students)} student row(s) to {out_path}")
    return len(students)


def main() -> None:
    ap = argparse.ArgumentParser(
        description=(
            "Write one Markdown grading copy per student for a quiz, or (with "
            "--participation) a whole-term participation-counts CSV."
        )
    )
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--module", help="Slug of the quiz to pull (e.g. quiz-01).")
    g.add_argument("--all", action="store_true", help="Pull every quiz.")
    g.add_argument(
        "--participation",
        action="store_true",
        help=(
            "Write out/participation.csv: per-student in-class submissions vs "
            "sessions held for their section + committed quiz items per module."
        ),
    )
    ap.add_argument(
        "--dry-run",
        "--dry",
        dest="dry_run",
        action="store_true",
        help="Print the resolved plan only; do not connect to the DB.",
    )
    args = ap.parse_args()

    if args.dry_run:
        if args.participation:
            plan = f"would write {ROOT / 'out' / 'participation.csv'}"
        elif args.all:
            plan = (
                "would write grading copies for every seeded module (slugs "
                f"resolved from the DB at run time) to {ROOT / 'out'}/<slug>/"
            )
        else:
            plan = f"would write grading copies to {ROOT / 'out' / args.module}/"
        print(f"pull_responses: dry run — {plan}. No DB connection.")
        return

    engine = get_engine()
    with engine.connect() as conn:
        if args.participation:
            pull_participation(conn)
            return
        slugs = all_slugs(conn) if args.all else [args.module]
        for slug in slugs:
            pull_module(conn, slug)


if __name__ == "__main__":
    main()
