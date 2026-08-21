#!/usr/bin/env python3
"""Pull a quiz's COMMITTED responses for instructor records (parts model).

Writes one Markdown grading copy per account to out/<slug>/<handle>.md from
the `export_responses` view: the committed questions (title, prompt, every
part rendered per its kind), the account's per-part answers, the stored
auto-part grades (part_correct — never re-graded here), the stored AI
evaluation, AND the instructor-only answer keys / model answers / rubrics.
Never shown to students.

Accounts are pseudonymous (FERPA plan §2.6): rows are keyed by the public
HANDLE, never a name or email. Join the handle to a person offline via the
record the instructor keeps outside this repo.

Sample-quiz semantics (202616): `is_homework` and the required target are
computed under the CURRENT module settings (modules.expected_samples /
sample_size_override) at pull time — re-pulling after an admin changes those
settings can label/count items differently from an earlier, historical pull.

Per-part rendering follows the part semantics in docs/QUIZ_BANK_SPEC.md §3:
  choice/multi_select -> options with the account's pick + the correct id(s)
  table/blanks        -> per-cell value vs expected, ✓/✗ from the STORED
                         part_correct cells
  text/code           -> the account's answer + the model answer

--participation writes out/participation.csv instead: one row per account with
whole-term participation COUNTS (counts only, no response content), handle-
keyed and date-only. WARM-UP sessions (icw_sessions.is_warmup) are excluded
from BOTH the held count and the submission count (plan §2.2.3). Non-real
sections and instructor PREVIEW accounts are excluded from every output.

--inclass-sessions writes the SESSION-LEVEL in-class evidence instead (issue
#4): out/inclass/sessions.csv (one row per session — session-time section_id,
Pacific date, is_warmup, closed, the question snapshot) + responses.csv (one
row per EXISTING submission/draft — handle, stored submitted, derived
effective_submitted, stored responses JSON). No account-by-session
cross-product (a missing submission stays an absent row), warm-ups RETAINED
and flagged so downstream audits can see the exclusions, preview accounts and
non-real sections excluded. EVIDENCE ONLY: roll call, excusals, partial-effort
review, and the participation grade live in the private workflow outside this
repo.

--out DIR moves the OUTPUT ROOT for every mode (default: scripts/out/), so a
weekly pull can land directly in an instructor-selected protected folder
instead of the repository. The layout under the root is the same either way
(<root>/<slug>/, <root>/participation.csv, <root>/inclass/) and matches
export_accounts.py --out and export_grades.py --out.

Usage:
  uv run pull_responses.py --module quiz-01
  uv run pull_responses.py --all
  uv run pull_responses.py --participation
  uv run pull_responses.py --inclass-sessions [--force]
  uv run pull_responses.py --participation --out /protected/2026-08-21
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

# The repo-local default OUTPUT ROOT. Every mode writes UNDER a root — the
# same relative layout wherever the root points — so --out can redirect a
# whole weekly pull to a protected folder without per-mode special cases.
DEFAULT_OUT = ROOT / "out"


def resolve_out_root(out: Path | str | None) -> Path:
    """The output root for this run: --out if given, else scripts/out/.

    Shared with export_grades.py so the two CLIs cannot drift apart.
    """
    return Path(out) if out else DEFAULT_OUT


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
    return s or "account"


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


def effective_required(
    required_count: int,
    sample_size_override: int | None,
    expected_samples: int,
    question_count: int,
) -> int:
    """Homework target R under the sample-quiz model (202616; mirrors
    web/src/lib/quiz/samples.ts): S = coalesce(sample_size_override,
    required_count) is the per-sample size, R = min(S × expected_samples,
    pool). Legacy rows (expected_samples=1, no override) keep
    R = required_count."""
    s = sample_size_override if sample_size_override is not None else required_count
    return min(s * expected_samples, question_count)


def iter_student_grading(conn, slug: str):
    """Yield (meta, items) per real account with a committed item for the quiz.

    Shared by pull_responses (grading copies) and export_grades (CSVs). Accounts
    are handle-keyed (no name/email); the view already excludes preview accounts
    at the source. Items carry route/title/parts/answers/part_correct plus the
    instructor-only answer_key / rubric, the stored AI evaluation, and the
    date-only committed_on. meta['required'] is the EFFECTIVE homework target
    R (effective_required), matching the view's is_homework flag.
    """
    md = conn.execute(
        text(
            """
            select m.id, m.label, m.quiz_number, m.required_count,
                   m.sample_size_override, m.expected_samples,
                   -- ACTIVE pool only (202617 question retirement): retired
                   -- rows are undealt, so they must not inflate R.
                   (select count(*) from questions q
                     where q.module_id = m.id and q.retired_on is null)
            from modules m
            where m.slug = :s
            """
        ),
        {"s": slug},
    ).first()
    if not md:
        raise SystemExit(f"module '{slug}' not found")
    label, quiz_number = str(md[1]), int(md[2])
    required = effective_required(
        int(md[3]),
        int(md[4]) if md[4] is not None else None,
        int(md[5]),
        int(md[6]),
    )

    rows = conn.execute(
        text(
            """
            select er.account_id, er.handle, er.section_id,
                   er.order_index, er.is_homework, er.route, er.title, er.prompt,
                   er.parts, er.answers, er.part_correct, er.is_correct,
                   er.ai_evaluation, er.ai_model, er.committed_on,
                   er.answer_key, er.rubric
            -- No access_codes join: the secret login CODE is not grading input.
            -- It was selected into meta["code"] and never read by any consumer
            -- (export_grades emits no code column), so it only widened what this
            -- reader touched. Dropping it means an instructor-scoped authoring
            -- role (202619) needs NO grant on access_codes at all, and the
            -- handle — the account's public name — remains the join key.
            from export_responses er
            join accounts st on st.id = er.account_id
            join sections sec on sec.id = st.section_id
            where er.module_slug = :s and er.is_committed and sec.is_real
            order by er.handle, er.order_index
            """
        ),
        {"s": slug},
    ).mappings().all()

    by_account: dict[str, list[dict]] = {}
    account_meta: dict[str, dict] = {}
    for r in rows:
        aid = str(r["account_id"])
        by_account.setdefault(aid, []).append(dict(r))
        account_meta.setdefault(
            aid,
            {
                "handle": r["handle"],
                "section": r["section_id"],
            },
        )

    for aid, items in by_account.items():
        committed_homework = sum(1 for it in items if it["is_homework"])
        meta = {
            **account_meta[aid],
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
    out.append(f"# {meta['handle']} — {meta['label']} (RECORDS COPY)")
    out.append("")
    out.append(f"- Handle: {meta.get('handle') or '—'}")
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


def pull_module(conn, slug: str, out_root: Path | None = None) -> int:
    out_dir = resolve_out_root(out_root) / slug
    out_dir.mkdir(parents=True, exist_ok=True)
    written = 0
    for meta, items in iter_student_grading(conn, slug):
        path = out_dir / f"{slugify(meta['handle'])}.md"
        path.write_text(render_student(meta, items), encoding="utf-8")
        written += 1
    print(f"[{slug}] wrote {written} records file(s) to {out_dir}")
    return written


# --------------------------------------------------------------- participation

def is_effective_submission(submitted: bool, session_closed: bool) -> bool:
    """THE effective-submission rule (mirrors `effectiveSubmitted` in
    web/src/lib/class/live.ts): an explicit final submit wins; otherwise a
    draft counts once its session has ended (closed_at set OR closes_at
    passed — the session-closed auto-finalize). A still-live draft is not
    yet a submission. Shared by --participation and --inclass-sessions so
    the two exports can never disagree."""
    return bool(submitted) or bool(session_closed)


def participation_rate(submitted: int, held: int) -> str:
    """In-class rate as a CSV cell. ZERO-SESSIONS GUARD: no sessions held for
    the section yet -> blank (there is nothing to divide by), never 0%."""
    if held <= 0:
        return ""
    return f"{submitted / held:.3f}"


def compute_inclass_counts(
    sessions: list[dict], submissions: list[dict]
) -> tuple[dict[str, int], dict[tuple[str, str], int]]:
    """PURE (plan §2.2.3): whole-term in-class held + submission counts.

    `sessions`   : [{id, section_id, is_warmup, closed}] (closed = the session
                   has ended: closed_at set OR closes_at passed).
    `submissions`: [{account_id, session_id, submitted}].

    WARM-UP sessions are excluded from BOTH sides. A submission counts once its
    session is effectively submitted — `submitted` OR the session closed (the
    effectiveSubmittedAt rule; a draft counts once its session ended). Returns
    (held_by_section, submitted_by[(account_id, section_id)]).
    """
    sess_by_id = {s["id"]: s for s in sessions}
    held: dict[str, int] = {}
    for s in sessions:
        if s["is_warmup"]:
            continue
        held[s["section_id"]] = held.get(s["section_id"], 0) + 1

    subs: dict[tuple[str, str], int] = {}
    for sub in submissions:
        ses = sess_by_id.get(sub["session_id"])
        if ses is None or ses["is_warmup"]:
            continue
        if not is_effective_submission(sub["submitted"], ses["closed"]):
            continue  # live draft — not yet an effective submission
        key = (sub["account_id"], ses["section_id"])
        subs[key] = subs.get(key, 0) + 1
    return held, subs


def load_inclass_counts(conn) -> tuple[dict[str, int], dict[tuple[str, str], int]]:
    """DB fetch + compute_inclass_counts — shared by pull_participation and
    export_accounts. Sessions carry a computed `closed` flag (closed_at set OR
    closes_at passed) so the effectiveSubmittedAt rule stays server-side."""
    sessions = [
        {
            "id": str(r["id"]),
            "section_id": str(r["section_id"]),
            "is_warmup": bool(r["is_warmup"]),
            "closed": bool(r["closed"]),
        }
        for r in conn.execute(
            text(
                """
                select id, section_id, is_warmup,
                       (closed_at is not null or closes_at < now()) as closed
                from icw_sessions
                """
            )
        ).mappings()
    ]
    submissions = [
        {
            "account_id": str(r["account_id"]),
            "session_id": str(r["session_id"]),
            "submitted": bool(r["submitted"]),
        }
        for r in conn.execute(
            text("select account_id, session_id, submitted from icw_submissions")
        ).mappings()
    ]
    return compute_inclass_counts(sessions, submissions)


def pull_participation(conn, out_root: Path | None = None) -> int:
    """Write one CSV row per real-section account with participation counts.

    In-class: the account's effective icw_submissions whose SESSION belongs to
    their CURRENT section, over all NON-WARM-UP sessions ever held for that
    section (whole term). Quiz: committed attempt_items per module (columns
    ordered by quiz number) + a total. Counts only, handle-keyed — no content.
    """
    accounts = conn.execute(
        text(
            """
            select st.id, st.handle, st.section_id
            from accounts st
            join sections sec on sec.id = st.section_id
            where sec.is_real
              and st.preview_owner is null
            order by st.section_id, st.handle
            """
        )
    ).mappings().all()

    held_by_section, submitted = load_inclass_counts(conn)

    modules = conn.execute(
        text("select id, slug, quiz_number from modules order by quiz_number")
    ).all()

    committed: dict[tuple[str, str], int] = {}
    for r in conn.execute(
        text(
            """
            select a.account_id, a.module_id, count(*)
            from attempt_items ai
            join attempts a on a.id = ai.attempt_id
            where ai.is_committed
            group by a.account_id, a.module_id
            """
        )
    ):
        committed[(str(r[0]), str(r[1]))] = int(r[2])

    out_path = resolve_out_root(out_root) / "participation.csv"
    out_path.parent.mkdir(parents=True, exist_ok=True)

    import csv

    with out_path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(
            [
                "handle",
                "section_id",
                "inclass_submitted",
                "inclass_sessions_held",
                "inclass_rate",
            ]
            + [f"{slug}_committed" for _mid, slug, _qn in modules]
            + ["quiz_committed_total"]
        )
        for st in accounts:
            aid = str(st["id"])
            section = str(st["section_id"])
            held = held_by_section.get(section, 0)
            subs = submitted.get((aid, section), 0)
            per_module = [committed.get((aid, str(mid)), 0) for mid, _slug, _qn in modules]
            writer.writerow(
                [
                    st["handle"],
                    section,
                    subs,
                    held,
                    participation_rate(subs, held),
                ]
                + per_module
                + [sum(per_module)]
            )

    print(f"[participation] wrote {len(accounts)} account row(s) to {out_path}")
    return len(accounts)


# ------------------------------------------------- in-class session evidence

SESSIONS_HEADER = [
    "session_id",
    "section_id",
    "session_date",
    "is_warmup",
    "closed",
    "question_slug",
    "question_title",
    "question_prompt",
    "fields",
]

RESPONSES_HEADER = [
    "session_id",
    "handle",
    "submitted",
    "effective_submitted",
    "responses",
]


def _json_cell(value) -> str:
    """A jsonb column as a deterministic UTF-8 CSV cell (sorted keys — jsonb
    does not preserve key order, so sorting is what makes re-runs identical)."""
    obj = _as_obj(value)
    if obj is None:
        return ""
    return json.dumps(obj, ensure_ascii=False, sort_keys=True)


def _bool_cell(value: bool) -> str:
    return "true" if value else "false"


def build_inclass_export(
    sessions: list[dict], submissions: list[dict]
) -> tuple[list[list[str]], list[list[str]]]:
    """PURE (issue #4): CSV rows for sessions.csv + responses.csv.

    `sessions`   : [{id, section_id, is_real, session_date, is_warmup, closed,
                     question_slug, question_title, question_prompt, fields}]
                   — `closed` is the effective-submission input (closed_at set
                   OR closes_at passed), `section_id` is the SESSION-TIME
                   section (kept verbatim: a later account move must not
                   rewrite the historical session record).
    `submissions`: [{session_id, handle, submitted, responses, preview}].

    Rules: non-real-section sessions are dropped; WARM-UP sessions are KEPT and
    flagged (downstream audits the exclusion; the cumulative --participation
    export still excludes them from both sides); preview-account submissions
    are dropped; a submission row is emitted ONLY where one exists — no
    account-by-session cross-product; `effective_submitted` derives via
    is_effective_submission (submitted OR session closed). Ordering is
    deterministic: sessions by (session_date, section_id, session_id);
    responses in session order, then by handle.
    """
    kept = sorted(
        (s for s in sessions if s["is_real"]),
        key=lambda s: (str(s["session_date"]), s["section_id"], s["id"]),
    )
    session_rows = [
        [
            s["id"],
            s["section_id"],
            str(s["session_date"]),
            _bool_cell(s["is_warmup"]),
            _bool_cell(s["closed"]),
            s["question_slug"] or "",
            s["question_title"],
            s["question_prompt"],
            _json_cell(s["fields"]),
        ]
        for s in kept
    ]

    order = {s["id"]: i for i, s in enumerate(kept)}
    by_id = {s["id"]: s for s in kept}
    response_rows = [
        [
            sub["session_id"],
            sub["handle"],
            _bool_cell(sub["submitted"]),
            _bool_cell(
                is_effective_submission(
                    sub["submitted"], by_id[sub["session_id"]]["closed"]
                )
            ),
            _json_cell(sub["responses"]),
        ]
        for sub in sorted(
            (
                s
                for s in submissions
                if not s["preview"] and s["session_id"] in order
            ),
            key=lambda s: (order[s["session_id"]], s["handle"]),
        )
    ]
    return session_rows, response_rows


def load_inclass_export(conn) -> tuple[list[dict], list[dict]]:
    """DB fetch for build_inclass_export. `closed` is computed server-side
    exactly as in load_inclass_counts (closed_at set OR closes_at passed);
    `session_date` is the Pacific DATE of opened_at (matching the app's
    date-only policy). Read-only."""
    sessions = [
        {
            "id": str(r["id"]),
            "section_id": str(r["section_id"]),
            "is_real": bool(r["is_real"]),
            "session_date": str(r["session_date"]),
            "is_warmup": bool(r["is_warmup"]),
            "closed": bool(r["closed"]),
            "question_slug": r["question_slug"],
            "question_title": r["question_title"],
            "question_prompt": r["question_prompt"],
            "fields": r["fields"],
        }
        for r in conn.execute(
            text(
                """
                select s.id, s.section_id, sec.is_real,
                       (s.opened_at at time zone 'America/Los_Angeles')::date
                         as session_date,
                       s.is_warmup,
                       (s.closed_at is not null or s.closes_at < now()) as closed,
                       s.question_slug, s.question_title, s.question_prompt,
                       s.fields
                from icw_sessions s
                join sections sec on sec.id = s.section_id
                """
            )
        ).mappings()
    ]
    submissions = [
        {
            "session_id": str(r["session_id"]),
            "handle": str(r["handle"]),
            "submitted": bool(r["submitted"]),
            "responses": r["responses"],
            "preview": r["preview_owner"] is not None,
        }
        for r in conn.execute(
            text(
                """
                select sub.session_id, st.handle, sub.submitted,
                       sub.responses, st.preview_owner
                from icw_submissions sub
                join accounts st on st.id = sub.account_id
                """
            )
        ).mappings()
    ]
    return sessions, submissions


def write_inclass_export(
    session_rows: list[list[str]],
    response_rows: list[list[str]],
    out_dir: Path,
    force: bool = False,
) -> tuple[Path, Path]:
    """Write sessions.csv + responses.csv under out_dir (UTF-8). REFUSES to
    overwrite existing files unless `force` — the out dir may be an
    instructor-selected protected folder holding an earlier pull."""
    sessions_path = out_dir / "sessions.csv"
    responses_path = out_dir / "responses.csv"
    if not force:
        clashes = [p for p in (sessions_path, responses_path) if p.exists()]
        if clashes:
            names = ", ".join(str(p) for p in clashes)
            raise SystemExit(
                f"{names} already exist(s) — refusing to overwrite. "
                "Pass --force to replace, or --out to write elsewhere."
            )
    out_dir.mkdir(parents=True, exist_ok=True)

    import csv

    for path, header, rows in (
        (sessions_path, SESSIONS_HEADER, session_rows),
        (responses_path, RESPONSES_HEADER, response_rows),
    ):
        with path.open("w", newline="", encoding="utf-8") as f:
            writer = csv.writer(f)
            writer.writerow(header)
            writer.writerows(rows)
    return sessions_path, responses_path


def pull_inclass_sessions(
    conn, out_root: Path | None = None, force: bool = False
) -> tuple[int, int]:
    """--inclass-sessions: session-level in-class EVIDENCE for the private
    grading workflow (issue #4). Handle-keyed and pseudonymous — no names, no
    codes, no identity crosswalk; roll call / excusals / partial credit / the
    participation grade are computed OUTSIDE this repo."""
    out_dir = resolve_out_root(out_root) / "inclass"
    sessions, submissions = load_inclass_export(conn)
    session_rows, response_rows = build_inclass_export(sessions, submissions)
    sessions_path, responses_path = write_inclass_export(
        session_rows, response_rows, out_dir, force=force
    )
    print(
        f"[inclass] wrote {len(session_rows)} session row(s) to {sessions_path} "
        f"and {len(response_rows)} response row(s) to {responses_path}"
    )
    return len(session_rows), len(response_rows)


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
    g.add_argument(
        "--inclass-sessions",
        action="store_true",
        help=(
            "Write out/inclass/sessions.csv + responses.csv: session-level "
            "in-class evidence (session-time section, question snapshot, "
            "stored responses, effective_submitted) for the private grading "
            "workflow. Handle-keyed; no cross-product; warm-ups flagged."
        ),
    )
    ap.add_argument(
        "--out",
        type=Path,
        help=(
            "Output ROOT directory for every mode (default: scripts/out/) — "
            "e.g. an instructor-selected protected folder. The layout under "
            "it is unchanged: <root>/<slug>/, <root>/participation.csv, "
            "<root>/inclass/. Same meaning as export_grades.py --out and "
            "export_accounts.py --out."
        ),
    )
    ap.add_argument(
        "--force",
        action="store_true",
        help=(
            "With --inclass-sessions: overwrite existing sessions.csv / "
            "responses.csv in the output directory (refused by default)."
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

    if args.force and not args.inclass_sessions:
        ap.error("--force applies to --inclass-sessions only")

    out_root = resolve_out_root(args.out)

    if args.dry_run:
        if args.inclass_sessions:
            out_dir = out_root / "inclass"
            plan = (
                f"would write {out_dir / 'sessions.csv'} and "
                f"{out_dir / 'responses.csv'}"
                + (" (overwriting existing files)" if args.force else
                   " (refusing to overwrite existing files without --force)")
            )
        elif args.participation:
            plan = f"would write {out_root / 'participation.csv'}"
        elif args.all:
            plan = (
                "would write grading copies for every seeded module (slugs "
                f"resolved from the DB at run time) to {out_root}/<slug>/"
            )
        else:
            plan = f"would write grading copies to {out_root / args.module}/"
        print(f"pull_responses: dry run — {plan}. No DB connection.")
        return

    engine = get_engine()
    with engine.connect() as conn:
        if args.inclass_sessions:
            pull_inclass_sessions(conn, out_root=out_root, force=args.force)
            return
        if args.participation:
            pull_participation(conn, out_root=out_root)
            return
        slugs = all_slugs(conn) if args.all else [args.module]
        for slug in slugs:
            pull_module(conn, slug, out_root=out_root)


if __name__ == "__main__":
    main()
