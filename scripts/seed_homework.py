#!/usr/bin/env python3
"""Seed one homework WEEK into hw_weeks from an authoring file.

One file per week per instructor: <owner>-hw-NN.json (schema:
data/homework.schema.json). A homework week IS a quiz number — /hw serves the
week matching the section's current quiz — so this writes one hw_weeks row per
listed section.

hw_weeks is otherwise UI-OWNED (the admin Homework tab edits the same columns),
so seeding and the console are two doors onto one row and the last write wins.
That is deliberate: an instructor can author weeks in files and still fix a typo
in the console. To keep that honest, an OMITTED field is left ALONE rather than
blanked — only fields present in the file are written. `due_items: []` is how you
explicitly clear a list.

Ownership: every section listed must belong to `instructor_id`. Checked here
before any write (a clear error) and enforced again by RLS for an authoring role
(202619) — so a co-instructor cannot post homework to someone else's section
even if this check were bypassed.

Usage:
  uv run seed_homework.py --week ya-hw-03 --data-dir ~/dso576-ya-content/homework
  uv run seed_homework.py --all --data-dir ~/dso576-ya-content/homework
  uv run seed_homework.py --dry-run --week ya-hw-03 --data-dir <dir>   # NO DB
"""

from __future__ import annotations

import argparse
import json
import re
from pathlib import Path
from urllib.parse import urlparse

from db import REPO

DATA_DIR = REPO / "data"
SCHEMA_PATH = REPO / "data" / "homework.schema.json"

# <owner>-hw-NN
WEEK_FILE_RE = re.compile(r"^(ps|ya)-hw-(\d{2})$")


def load_schema() -> dict:
    return json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))


def validate_schema(doc, fname: str) -> None:
    """Structural validation against data/homework.schema.json."""
    from jsonschema import Draft202012Validator

    errors = sorted(
        Draft202012Validator(load_schema()).iter_errors(doc),
        key=lambda e: list(e.path),
    )
    if errors:
        lines = [f"{fname}: schema validation FAILED ({len(errors)} problem(s)):"]
        for e in errors:
            where = "/".join(str(p) for p in e.path) or "(root)"
            lines.append(f"  - {where}: {e.message}")
        raise SystemExit("\n".join(lines))


def semantic_checks(doc: dict, slug: str, fname: str) -> list[str]:
    """The file-level rules the JSON Schema cannot express. PURE.

    1. the filename slug must agree with instructor_id + quiz_number;
    2. clone_repo, when set, must look like "owner/repo";
    3. gradescope_url, when set, must be an HTTPS Gradescope assignment URL.
    """
    errors: list[str] = []
    m = WEEK_FILE_RE.match(slug)
    if not m:
        errors.append(
            f'ERROR {fname}: "{slug}" is not a <owner>-hw-NN name (e.g. ya-hw-03)'
        )
    else:
        owner, nn = m.group(1), int(m.group(2))
        if owner != doc["instructor_id"]:
            errors.append(
                f'ERROR {fname}: filename owner "{owner}" does not match '
                f'instructor_id "{doc["instructor_id"]}"'
            )
        if nn != doc["quiz_number"]:
            errors.append(
                f'ERROR {fname}: filename week {nn} does not match '
                f'quiz_number {doc["quiz_number"]}'
            )
    repo = doc.get("clone_repo")
    if repo:
        cleaned = repo.strip()
        if not re.fullmatch(r"[^/\s]+/[^/\s]+", cleaned):
            errors.append(
                f'ERROR {fname}: clone_repo "{repo}" must be "owner/repo" '
                f"(no URL, no .git suffix)"
            )
    gradescope = doc.get("gradescope_url")
    if gradescope and not normalize_gradescope_url(gradescope):
        errors.append(
            f'ERROR {fname}: gradescope_url must be an HTTPS Gradescope '
            f'assignment URL (courses/.../assignments/...)'
        )
    return errors


def normalize_gradescope_url(raw: str | None) -> str | None:
    """Canonical student assignment URL; accepts a copied instructor deep URL."""
    if not raw or not raw.strip():
        return None
    try:
        parsed = urlparse(raw.strip())
    except ValueError:
        return None
    if parsed.scheme != "https" or parsed.hostname not in {
        "gradescope.com",
        "www.gradescope.com",
    }:
        return None
    match = re.fullmatch(r"/courses/(\d+)/assignments/(\d+)(?:/.*)?", parsed.path)
    if not match:
        return None
    return (
        "https://www.gradescope.com/courses/"
        f"{match.group(1)}/assignments/{match.group(2)}"
    )


def discover_week_slugs(data_dir: Path) -> list[str]:
    """Every <owner>-hw-NN.json in the directory, ordered."""
    return sorted(p.stem for p in data_dir.glob("*.json") if WEEK_FILE_RE.match(p.stem))


def load_and_validate(slug: str, data_dir: Path) -> dict:
    path = data_dir / f"{slug}.json"
    if not path.exists():
        raise SystemExit(f"{path} not found — create it to add week '{slug}'.")
    fname = path.name
    doc = json.loads(path.read_text(encoding="utf-8"))
    validate_schema(doc, fname)
    errors = semantic_checks(doc, slug, fname)
    if errors:
        raise SystemExit("\n".join(errors))
    print(
        f"[{slug}] validation OK: week {doc['quiz_number']}, "
        f"{len(doc['sections'])} section(s), "
        f"repo={doc.get('clone_repo') or '(none)'}"
    )
    return doc


def owned_sections(conn, owner: str) -> set[str]:
    """The section ids belonging to `owner`, as the connection can see them."""
    from sqlalchemy import text

    return {
        r[0]
        for r in conn.execute(
            text("select id from sections where instructor_id = :i"), {"i": owner}
        )
    }


def check_section_ownership(conn, doc: dict, fname: str) -> None:
    """Refuse the file if it names a section the instructor does not own.

    An authoring role cannot even SEE another instructor's sections, so a
    mis-typed id and a foreign id look the same from here — say both.
    """
    owner = doc["instructor_id"]
    mine = owned_sections(conn, owner)
    foreign = [s for s in doc["sections"] if s not in mine]
    if foreign:
        raise SystemExit(
            f"ERROR {fname}: section(s) {foreign} are not owned by "
            f"'{owner}' (or do not exist). Its sections are: "
            f"{sorted(mine) or '(none visible)'}"
        )


def upsert_week(conn, doc: dict, section_id: str) -> str:
    """Write one hw_weeks row. Only fields PRESENT in the file are written, so a
    seed never blanks something the admin console owns. Returns what it did."""
    from sqlalchemy import text

    # Build the column list from what the file actually declares.
    sets: list[str] = []
    params: dict[str, object] = {"s": section_id, "n": doc["quiz_number"]}
    if "clone_repo" in doc:
        sets.append("clone_repo = :repo")
        params["repo"] = (doc.get("clone_repo") or None) and doc["clone_repo"].strip()
    if "gradescope_url" in doc:
        sets.append("gradescope_url = :gradescope")
        params["gradescope"] = normalize_gradescope_url(doc.get("gradescope_url"))
    if "instructions_md" in doc:
        sets.append("instructions_md = :md")
        params["md"] = doc["instructions_md"]
    if "due_items" in doc:
        sets.append("due_items = cast(:due as jsonb)")
        params["due"] = json.dumps([str(d).strip() for d in doc["due_items"] if str(d).strip()])

    if not sets:
        return "nothing to write (file declares no editable field)"

    # INSERT … ON CONFLICT so a week the app has not lazily created yet works.
    insert_cols = ["section_id", "quiz_number"]
    insert_vals = [":s", ":n"]
    if "clone_repo" in doc:
        insert_cols.append("clone_repo")
        insert_vals.append(":repo")
    if "gradescope_url" in doc:
        insert_cols.append("gradescope_url")
        insert_vals.append(":gradescope")
    if "instructions_md" in doc:
        insert_cols.append("instructions_md")
        insert_vals.append(":md")
    if "due_items" in doc:
        insert_cols.append("due_items")
        insert_vals.append("cast(:due as jsonb)")

    conn.execute(
        text(
            f"""
            insert into hw_weeks ({", ".join(insert_cols)})
            values ({", ".join(insert_vals)})
            on conflict (section_id, quiz_number) do update set
              {", ".join(sets)},
              updated_at = now()
            """
        ),
        params,
    )
    return ", ".join(s.split(" =")[0] for s in sets)


def seed_one(conn, slug: str, data_dir: Path) -> None:
    doc = load_and_validate(slug, data_dir)
    check_section_ownership(conn, doc, f"{slug}.json")
    print(
        f"[{slug}] target: {doc['instructor_id']}'s week {doc['quiz_number']} "
        f"— sections {', '.join(doc['sections'])}"
    )
    for section_id in doc["sections"]:
        wrote = upsert_week(conn, doc, section_id)
        print(f"  {section_id}: wrote {wrote}")
    print(f"[{slug}] seeded {len(doc['sections'])} section(s).")


def main() -> None:
    global DATA_DIR

    ap = argparse.ArgumentParser(
        description="Seed a homework week into hw_weeks from <owner>-hw-NN.json."
    )
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--week", help="Slug of the week to seed (= <owner>-hw-NN).")
    g.add_argument("--all", action="store_true", help="Seed every <owner>-hw-NN.json found.")
    ap.add_argument(
        "--dry-run",
        action="store_true",
        help="Schema + semantic validation only; NO DB (DATABASE_URL not needed). "
        "Section ownership is NOT checked (it needs a connection).",
    )
    ap.add_argument(
        "--data-dir",
        type=Path,
        default=DATA_DIR,
        help="Directory holding the week files (default: the app repo's data/).",
    )
    args = ap.parse_args()
    data_dir = args.data_dir

    slugs = discover_week_slugs(data_dir) if args.all else [args.week]
    if args.all:
        print(f"Validating weeks: {slugs}")
    if not slugs:
        raise SystemExit(f"no <owner>-hw-NN.json files found in {data_dir}")

    if args.dry_run:
        for slug in slugs:
            load_and_validate(slug, data_dir)
        print("dry-run: validation OK — no DB writes.")
        return

    from db import get_engine

    with get_engine().begin() as conn:
        for slug in slugs:
            seed_one(conn, slug, data_dir)


if __name__ == "__main__":
    main()
