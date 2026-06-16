#!/usr/bin/env python3
"""Draft personalized feedback emails (PRD §13).

For each student, assembles a prompt bundle (their questions + answers + keys +
rubric) together with the feedback-email template, and produces a per-student
feedback-email DRAFT under out/week<N>/emails/<student>.md.

The email is the ONLY place correct answers are revealed (missed MCQs / weak
short-answers get the key + explanation).

Each email also embeds NEXT week's access code and app link — so you must run
`seed_roster.py --week N+1` first to mint those codes (and set the Week N+1
app_link). If they are missing the draft shows a clear TODO.

Two modes (PRD §13):
  (a) default — emit a bundle that Claude in Claude Code fills interactively.
      The draft contains the email template (with placeholders), the grading
      context, and instructions for the assistant.
  (b) --mode api — call the Anthropic API directly (needs ANTHROPIC_API_KEY and
      the optional `anthropic` dependency) to produce a filled draft.

Sending is manual / via the Gmail MCP — this script only drafts.

Usage:
  uv run grade_and_email.py --week 1                 # mode (a), the default
  uv run grade_and_email.py --week 1 --mode api      # mode (b)
"""

from __future__ import annotations

import argparse
import os
from pathlib import Path

from sqlalchemy import text

from db import get_engine, ROOT
from pull_responses import iter_student_grading, render_student, slugify

MODEL = os.environ.get("ANTHROPIC_MODEL", "claude-opus-4-8")  # current Claude model for mode (b)


def next_week_access(conn, email: str, next_week: int) -> tuple[str | None, str | None]:
    """Return (code, link) for the student's NEXT week, or (None, None)."""
    row = conn.execute(
        text(
            """
            select ac.code, w.app_link
            from access_codes ac
            join students s on s.id = ac.student_id
            join weeks w on w.id = ac.week_id
            where s.email = :e and w.week_number = :nw
            """
        ),
        {"e": email, "nw": next_week},
    ).first()
    if not row:
        return None, None
    code, app_link = row[0], row[1]
    link = app_link or f"(set Week {next_week} app_link) ?week={next_week}"
    return str(code), str(link)


def build_bundle(meta: dict, items: dict, template: str, next_code, next_link) -> str:
    next_week = meta["week"] + 1
    grading = render_student(meta, items)

    filled_template = (
        template.replace("{WEEK}", str(meta["week"]))
        .replace("{NEXT_WEEK}", str(next_week))
        .replace("{NAME}", meta["name"])
        .replace("{NEXT_CODE}", next_code or "TODO: run seed_roster.py --week %d" % next_week)
        .replace("{NEXT_LINK}", next_link or "TODO: set Week %d app_link" % next_week)
    )

    out: list[str] = []
    out.append(f"<!-- DRAFT feedback email for {meta['name']} (Week {meta['week']}) -->")
    out.append("<!-- MODE A: assistant, replace each {PLACEHOLDER} below using the")
    out.append("     GRADING CONTEXT at the bottom. Reveal correct answers ONLY for")
    out.append("     missed MCQs and weak short-answers. Then delete this comment and")
    out.append("     the GRADING CONTEXT section before sending. -->")
    out.append("")
    out.append(filled_template)
    out.append("")
    out.append("---")
    out.append("")
    out.append("<!-- ===== GRADING CONTEXT (instructor-only; delete before sending) ===== -->")
    out.append("")
    out.append(grading)
    return "\n".join(out).rstrip() + "\n"


def fill_with_api(bundle: str) -> str:
    try:
        import anthropic  # type: ignore
    except ImportError:
        raise SystemExit(
            "mode api needs the anthropic package: `uv pip install anthropic` "
            "or install the [api] extra."
        )
    api_key = os.environ.get("ANTHROPIC_API_KEY")
    if not api_key:
        raise SystemExit("ANTHROPIC_API_KEY is not set (needed for --mode api)")

    client = anthropic.Anthropic(api_key=api_key)
    msg = client.messages.create(
        model=MODEL,
        max_tokens=2000,
        messages=[
            {
                "role": "user",
                "content": (
                    "You are drafting a warm, specific feedback email for a student. "
                    "Below is a draft scaffold with {PLACEHOLDERS} and a GRADING "
                    "CONTEXT section (instructor-only). Fill in every placeholder "
                    "using the context. Reveal correct answers ONLY for missed MCQs "
                    "and weak short answers. Output ONLY the final email body — drop "
                    "the HTML comments and the GRADING CONTEXT section entirely.\n\n"
                    + bundle
                ),
            }
        ],
    )
    return "".join(block.text for block in msg.content if block.type == "text").strip() + "\n"


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--week", type=int, required=True)
    ap.add_argument("--mode", choices=["a", "api"], default="a")
    args = ap.parse_args()

    template = (ROOT / "email_template.md").read_text(encoding="utf-8")
    next_week = args.week + 1

    engine = get_engine()
    out_dir = ROOT / "out" / f"week{args.week}" / "emails"
    out_dir.mkdir(parents=True, exist_ok=True)

    written = 0
    missing_next = 0
    with engine.connect() as conn:
        for meta, items in iter_student_grading(conn, args.week):
            code, link = next_week_access(conn, meta["email"], next_week)
            if not code:
                missing_next += 1
            bundle = build_bundle(meta, items, template, code, link)
            content = fill_with_api(bundle) if args.mode == "api" else bundle
            path = out_dir / f"{slugify(meta['name'])}.md"
            path.write_text(content, encoding="utf-8")
            written += 1

    print(f"Wrote {written} email draft(s) to {out_dir} (mode {args.mode})")
    if missing_next:
        print(
            f"  NOTE: {missing_next} student(s) have no Week {next_week} code yet — "
            f"run `uv run seed_roster.py --week {next_week}` to mint them."
        )
    if args.mode == "a":
        print(
            "  Mode (a): open the drafts in Claude Code and ask the assistant to fill "
            "the {PLACEHOLDERS} from the embedded GRADING CONTEXT."
        )


if __name__ == "__main__":
    main()
