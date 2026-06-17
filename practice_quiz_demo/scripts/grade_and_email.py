#!/usr/bin/env python3
"""Draft personalized feedback emails (PRD §13).

For each student, assembles a prompt bundle (their questions + answers + keys +
rubric) together with the feedback-email template, and produces a per-student
feedback-email DRAFT under out/<slug>/emails/<student>.md.

The email is the ONLY place correct answers are revealed (missed MCQs / weak
short-answers get the key + explanation).

If the module config declares a `next` module, each email also embeds that
module's access code + link for the student — so run `seed_roster.py --module
<next>` first to mint those codes (and seed the next module so it has an
app_link). If they're missing the draft shows a clear TODO.

Two modes:
  (a) default — emit a bundle for an AGENT (Claude Code, Codex CLI, any
      assistant) to fill interactively. No API key needed: open the draft in
      your agent and ask it to fill the {PLACEHOLDERS}. Use this with a ChatGPT/
      Codex or Claude subscription.
  (b) --mode api — call an LLM API directly to produce a filled draft. The
      provider is configurable (Anthropic, OpenAI, OpenRouter, or any
      OpenAI-compatible gateway) — see _complete() / scripts/README.md.

Sending is manual / via the Gmail MCP — this script only drafts.

Usage:
  uv run grade_and_email.py --module week1                 # mode (a), the default
  uv run grade_and_email.py --module week1 --mode api      # mode (b)
  uv run grade_and_email.py --all
"""

from __future__ import annotations

import argparse
import os

from sqlalchemy import text

from db import get_engine, ROOT, all_slugs
from pull_responses import iter_student_grading, render_student, slugify

FILL_INSTRUCTION = (
    "You are drafting a warm, specific feedback email for a student. Below is a "
    "draft scaffold with {PLACEHOLDERS} and a GRADING CONTEXT section "
    "(instructor-only). Fill in every placeholder using the context. Reveal "
    "correct answers ONLY for missed MCQs and weak short answers. Output ONLY the "
    "final email body — drop the HTML comments and the GRADING CONTEXT section "
    "entirely.\n\n"
)


def module_next_slug(conn, slug: str) -> str | None:
    row = conn.execute(
        text("select next_slug from modules where slug = :s"), {"s": slug}
    ).first()
    return row[0] if row else None


def next_module_access(conn, email: str, next_slug: str) -> tuple[str | None, str | None]:
    """Return (code, link) for the student's NEXT module, or (None, None)."""
    row = conn.execute(
        text(
            """
            select ac.code, m.app_link
            from access_codes ac
            join students s on s.id = ac.student_id
            join modules m on m.id = ac.module_id
            where s.email = :e and m.slug = :ns
            """
        ),
        {"e": email, "ns": next_slug},
    ).first()
    if not row:
        return None, None
    code, app_link = row[0], row[1]
    link = app_link or f"(set {next_slug} app_link) ?module={next_slug}"
    return str(code), str(link)


def build_bundle(meta: dict, items: list[dict], template: str,
                 next_slug: str | None, next_code, next_link) -> str:
    grading = render_student(meta, items)

    filled_template = (
        template.replace("{MODULE}", meta["label"])
        .replace("{NEXT_MODULE}", next_slug or "—")
        .replace("{NAME}", meta["name"])
        .replace("{NEXT_CODE}", next_code or (
            "TODO: run seed_roster.py --module %s" % next_slug if next_slug
            else "(no next module)"))
        .replace("{NEXT_LINK}", next_link or (
            "TODO: seed module %s" % next_slug if next_slug else "(no next module)"))
    )

    out: list[str] = []
    out.append(f"<!-- DRAFT feedback email for {meta['name']} ({meta['label']}) -->")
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


# --------------------------------------------------------------------------- LLM
def _complete(prompt: str) -> str:
    """Provider-agnostic single-shot completion for mode (b).

    Select the provider with LLM_PROVIDER (default "anthropic"):
      * anthropic — needs ANTHROPIC_API_KEY; model from ANTHROPIC_MODEL.
      * openai    — OpenAI-compatible; covers OpenAI, OpenRouter, Vercel AI
                    Gateway, LiteLLM, etc. Reads LLM_API_KEY (or OPENAI_API_KEY),
                    optional LLM_BASE_URL (e.g. https://openrouter.ai/api/v1),
                    and LLM_MODEL (e.g. openai/gpt-4o or anthropic/claude-3.5-sonnet).
    """
    provider = os.environ.get("LLM_PROVIDER", "anthropic").lower()
    if provider == "anthropic":
        return _complete_anthropic(prompt)
    if provider in ("openai", "openrouter", "gateway", "openai-compatible"):
        return _complete_openai(prompt)
    raise SystemExit(f"unknown LLM_PROVIDER={provider!r} (use 'anthropic' or 'openai')")


def _complete_anthropic(prompt: str) -> str:
    try:
        import anthropic  # type: ignore
    except ImportError:
        raise SystemExit("anthropic provider needs: uv sync --extra api")
    api_key = os.environ.get("ANTHROPIC_API_KEY")
    if not api_key:
        raise SystemExit("ANTHROPIC_API_KEY is not set")
    model = os.environ.get("ANTHROPIC_MODEL", "claude-opus-4-8")
    client = anthropic.Anthropic(api_key=api_key)
    msg = client.messages.create(
        model=model,
        max_tokens=2000,
        messages=[{"role": "user", "content": prompt}],
    )
    return "".join(b.text for b in msg.content if b.type == "text").strip() + "\n"


def _complete_openai(prompt: str) -> str:
    try:
        from openai import OpenAI  # type: ignore
    except ImportError:
        raise SystemExit("openai provider needs: uv sync --extra openai")
    api_key = os.environ.get("LLM_API_KEY") or os.environ.get("OPENAI_API_KEY")
    if not api_key:
        raise SystemExit("LLM_API_KEY (or OPENAI_API_KEY) is not set")
    base_url = os.environ.get("LLM_BASE_URL") or os.environ.get("OPENAI_BASE_URL")
    model = os.environ.get("LLM_MODEL") or os.environ.get("OPENAI_MODEL")
    if not model:
        raise SystemExit("LLM_MODEL is not set (e.g. openai/gpt-4o)")
    client = OpenAI(api_key=api_key, base_url=base_url) if base_url else OpenAI(api_key=api_key)
    resp = client.chat.completions.create(
        model=model,
        max_tokens=2000,
        messages=[{"role": "user", "content": prompt}],
    )
    return (resp.choices[0].message.content or "").strip() + "\n"


# -------------------------------------------------------------------------- main
def email_module(conn, slug: str, template: str, mode: str) -> None:
    next_slug = module_next_slug(conn, slug)
    out_dir = ROOT / "out" / slug / "emails"
    out_dir.mkdir(parents=True, exist_ok=True)

    written = missing_next = 0
    for meta, items in iter_student_grading(conn, slug):
        code, link = (None, None)
        if next_slug:
            code, link = next_module_access(conn, meta["email"], next_slug)
            if not code:
                missing_next += 1
        bundle = build_bundle(meta, items, template, next_slug, code, link)
        content = _complete(FILL_INSTRUCTION + bundle) if mode == "api" else bundle
        (out_dir / f"{slugify(meta['name'])}.md").write_text(content, encoding="utf-8")
        written += 1

    print(f"[{slug}] wrote {written} email draft(s) to {out_dir} (mode {mode})")
    if next_slug and missing_next:
        print(
            f"  NOTE: {missing_next} student(s) have no '{next_slug}' code yet — "
            f"run `uv run seed_roster.py --module {next_slug}`."
        )


def main() -> None:
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--module", help="Slug of the module to draft emails for.")
    g.add_argument("--all", action="store_true", help="Draft for every module.")
    ap.add_argument("--mode", choices=["a", "api"], default="a")
    args = ap.parse_args()

    template = (ROOT / "email_template.md").read_text(encoding="utf-8")
    engine = get_engine()
    with engine.connect() as conn:
        # --all walks every SEEDED module (DB), not data files
        slugs = all_slugs(conn) if args.all else [args.module]
        for slug in slugs:
            email_module(conn, slug, template, args.mode)

    if args.mode == "a":
        print(
            "  Mode (a): open the drafts in your agent (Claude Code, Codex CLI, …) "
            "and ask it to fill the {PLACEHOLDERS} from the embedded GRADING CONTEXT."
        )


if __name__ == "__main__":
    main()
