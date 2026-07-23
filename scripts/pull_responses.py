#!/usr/bin/env python3
"""Pull a quiz's COMMITTED responses for instructor records (parts model).

Writes one Markdown grading copy per student to out/<slug>/<student>.md from
the `export_responses` view: the committed questions (title, prompt, every
part rendered per its kind), the student's per-part answers, the stored
auto-part grades (part_correct — never re-graded here), the stored AI
evaluation, AND the instructor-only answer keys / model answers / rubrics.
Never shown to students.

Per-part rendering follows the part semantics in docs/QUIZ_BANK_SPEC.md §3:
  choice/multi_select -> options with the student's pick + the correct id(s)
  table/blanks        -> per-cell student value vs expected, ✓/✗ from the
                         STORED part_correct cells
  text/code           -> the student's answer + the model answer

--participation writes out/participation.csv instead: one row per student
with whole-term participation COUNTS (unchanged from v2 — counts only, no
response content). Non-real sections and instructor PREVIEW students are
excluded from every output.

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
from grading import canonical_accept, item_part_stats, matches_accept

PART_LABELS = {
    "choice": "Multiple choice",
    "multi_select": "Select all that apply",
    "table": "Table",
    "blanks": "Fill in the blanks",
    "text": "Short answer",
    "code": "Coding",
}

PLACEHOLDER_RE = re.compile(r"\{\{([A-Za-z][A-Za-z0-9_]*)\}\}")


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

    Shared by pull_responses (grading copies) and export_grades (CSVs). Items
    carry the new columns (route, title, parts, answers, part_correct) plus
    the instructor-only answer_key / rubric and the stored AI evaluation.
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
                   er.order_index, er.is_homework, er.route, er.title, er.prompt,
                   er.parts, er.answers, er.part_correct, er.is_correct,
                   er.ai_evaluation, er.ai_model, er.committed_at,
                   er.answer_key, er.rubric,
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


# ------------------------------------------------------------ part rendering

def _md_cell(s: str) -> str:
    return s.replace("|", "\\|").replace("\n", " ")


def _fence(body: str, language: str = "") -> str:
    return f"```{language}\n{body}\n```"


def _verdict(grade: dict | None) -> str:
    if grade is None:
        return "ungraded"
    return "correct" if grade.get("correct") else "incorrect"


def _cell_ok(grade: dict | None, blank_id: str, got: str, accept) -> bool:
    """Prefer the STORED per-cell grade; fall back to re-checking only when
    the stored grade has no entry (should not happen for committed items)."""
    cells = (grade or {}).get("cells") or {}
    if blank_id in cells:
        return bool(cells[blank_id])
    return matches_accept(got, accept)


def _render_options(part: dict, key: dict, answer, grade: dict | None) -> list[str]:
    lines: list[str] = []
    if part["kind"] == "multi_select" and part.get("select_count") is not None:
        lines.append(f"_Choose {part['select_count']}._")
        lines.append("")
    if part["kind"] == "choice":
        picked = {answer} if isinstance(answer, str) else set()
        correct_ids = {key["correct"]}
    else:
        picked = set(answer) if isinstance(answer, list) else set()
        correct_ids = set(key["correct"])
    for o in part["options"]:
        marks = []
        if o["id"] in picked:
            marks.append("student")
        if o["id"] in correct_ids:
            marks.append("correct")
        suffix = f"  ← {', '.join(marks)}" if marks else ""
        lines.append(f"- ({o['id']}) {o['text']}{suffix}")
    lines.append("")
    lines.append(f"**Result:** {_verdict(grade)}")
    return lines


def _render_table(part: dict, key: dict, answer, grade: dict | None) -> list[str]:
    lines: list[str] = []
    if part.get("pool"):
        lines.append(f"_Options: {', '.join(part['pool'])}_")
        lines.append("")
    headers = [c["header"] for c in part["columns"]]
    lines.append("| " + " | ".join(_md_cell(h) for h in headers) + " |")
    lines.append("| " + " | ".join("---" for _ in headers) + " |")
    ans = answer if isinstance(answer, dict) else {}
    for row in part["rows"]:
        cells = []
        for cell in row:
            if "text" in cell:
                cells.append(_md_cell(cell["text"]))
                continue
            bid = cell["blank"]
            accept = key["blanks"][bid]
            got = ans.get(bid) or ""
            shown = got.strip() or "(blank)"
            if _cell_ok(grade, bid, got, accept):
                cells.append(_md_cell(f"{shown} ✓"))
            else:
                cells.append(_md_cell(f"{shown} ✗ (expected: {canonical_accept(accept)})"))
        lines.append("| " + " | ".join(cells) + " |")
    lines.append("")
    lines.append(f"**Result:** {_verdict(grade)}")
    return lines


def _render_blanks(part: dict, key: dict, answer, grade: dict | None) -> list[str]:
    ans = answer if isinstance(answer, dict) else {}
    filled = PLACEHOLDER_RE.sub(
        lambda m: (ans.get(m.group(1)) or "____"), part["template"]
    )
    language = part.get("language")
    lines: list[str] = []
    if language is not None and language != "text":
        lines.append(_fence(filled, language))
    else:
        lines.append(filled)
    lines.append("")
    for bid, accept in key["blanks"].items():
        got = ans.get(bid) or ""
        shown = got.strip() or "(blank)"
        if _cell_ok(grade, bid, got, accept):
            lines.append(f"- `{bid}`: {shown} ✓")
        else:
            lines.append(f"- `{bid}`: {shown} ✗ (expected: {canonical_accept(accept)})")
    lines.append("")
    lines.append(f"**Result:** {_verdict(grade)}")
    return lines


def _render_open(part: dict, key: dict, answer) -> list[str]:
    lines: list[str] = ["**Student answer:**", ""]
    if part["kind"] == "code":
        if part.get("inputs"):
            lines = ["**Inputs:**", "", _fence(part["inputs"], "python"), ""] + lines
        lines.append(_fence(answer, "python") if isinstance(answer, str) and answer.strip()
                     else "_(blank)_")
        lines.append("")
        lines.append("**Model answer:**")
        lines.append("")
        lines.append(_fence(key["model_answer"], "python"))
    else:
        lines.append(answer.strip() if isinstance(answer, str) and answer.strip()
                     else "_(blank)_")
        lines.append("")
        lines.append("**Model answer:**")
        lines.append("")
        lines.append(key["model_answer"])
    return lines


def render_part_md(part: dict, key: dict, answer, grade: dict | None) -> str:
    """Instructor-records markdown for ONE part (per-kind, spec §3 semantics)."""
    lines: list[str] = []
    if part.get("prompt"):
        lines.append(part["prompt"])
        lines.append("")
    kind = part["kind"]
    if kind in ("choice", "multi_select"):
        lines += _render_options(part, key, answer, grade)
    elif kind == "table":
        lines += _render_table(part, key, answer, grade)
    elif kind == "blanks":
        lines += _render_blanks(part, key, answer, grade)
    else:
        lines += _render_open(part, key, answer)
    if key.get("explanation"):
        lines.append("")
        lines.append(f"**Explanation:** {key['explanation']}")
    return "\n".join(lines)


def render_item_md(index: int, item: dict) -> list[str]:
    """One committed question in the records copy."""
    parts = _as_obj(item["parts"]) or []
    answers = _as_obj(item.get("answers")) or {}
    part_correct = _as_obj(item.get("part_correct")) or {}
    answer_key = _as_obj(item.get("answer_key")) or {"parts": {}}
    key_parts = answer_key.get("parts", {})

    tag = "homework" if item["is_homework"] else "practice"
    out: list[str] = [f"## {index}. {item['title']} ({item['route']} · {tag})", ""]
    out.append(item["prompt"])
    out.append("")

    stats = item_part_stats(parts, answers, part_correct)
    for part in parts:
        pid = part["id"]
        out.append(f"### Part {pid} — {PART_LABELS[part['kind']]}")
        out.append("")
        out.append(
            render_part_md(part, key_parts.get(pid, {}), answers.get(pid), part_correct.get(pid))
        )
        out.append("")

    if stats["auto_parts_total"]:
        out.append(
            f"**Auto parts:** {stats['auto_parts_correct']} / "
            f"{stats['auto_parts_total']} correct"
        )
        out.append("")
    if stats["open_parts_total"]:
        ev = _as_obj(item.get("ai_evaluation"))
        if ev and ev.get("feedback_markdown"):
            out.append(f"**AI feedback** [{item.get('ai_model') or '—'}]:")
            out.append("")
            out.append(ev["feedback_markdown"])
        else:
            out.append("**AI feedback:** (not evaluated)")
        out.append("")
    if answer_key.get("explanation"):
        out.append(f"**Walkthrough:** {answer_key['explanation']}")
        out.append("")
    if item.get("rubric"):
        out.append("**Rubric:**")
        out.append("")
        out.append(str(item["rubric"]).strip())
        out.append("")
    out.append("---")
    out.append("")
    return out


def render_student(meta: dict, items: list[dict]) -> str:
    totals = {"auto_parts_correct": 0, "auto_parts_total": 0,
              "open_parts_answered": 0, "open_parts_total": 0}
    for it in items:
        s = item_part_stats(
            _as_obj(it["parts"]) or [],
            _as_obj(it.get("answers")) or {},
            _as_obj(it.get("part_correct")) or {},
        )
        for k in totals:
            totals[k] += s[k]

    out: list[str] = []
    out.append(f"# {meta['name']} — {meta['label']} (RECORDS COPY)")
    out.append("")
    out.append(f"- Email: {meta.get('email') or '—'}")
    out.append(f"- Code: {meta.get('code') or '—'}")
    out.append(f"- Section: {meta.get('section') or '—'}")
    out.append(f"- Homework committed: {meta['committed_homework']} / {meta['required']}")
    out.append(f"- Total committed: {meta['committed']}")
    out.append(
        f"- Auto parts: {totals['auto_parts_correct']} / {totals['auto_parts_total']} correct"
        f" · open parts answered: {totals['open_parts_answered']} / {totals['open_parts_total']}"
    )
    out.append("")
    out.append(
        "> Contains instructor-only answer keys, model answers, rubrics, "
        "and the stored AI evaluation."
    )
    out.append("")
    out.append("---")
    out.append("")

    for i, it in enumerate(items, start=1):
        out.extend(render_item_md(i, it))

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


# --------------------------------------------------------------- participation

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
