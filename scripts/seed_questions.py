#!/usr/bin/env python3
"""Seed a module's quiz content from the parts-model authoring file.

One file per module, data/quiz-NN.json (the authoring format defined by
docs/QUIZ_BANK_SPEC.md + data/quiz.schema.json): envelope (slug, quiz_number,
label, description, draws, route_labels) + questions whose parts carry their
`key`/`explanation` INLINE. This seeder:

  1. validates against data/quiz.schema.json (JSON Schema 2020-12) first,
     then runs the 14 semantic checks of QUIZ_BANK_SPEC.md §10 (exact error
     text lives here — the spec quotes THESE strings);
  2. KEY-SPLITS every question: `parts` column = student-safe config only,
     `answer_key` column = keys + explanations (reveal-only). Hard-fails if
     any reserved key name survives in the split parts (check 12);
  3. upserts questions on (module_id, source) and the module row (draws,
     route_labels, required_count = Σ draws count — the PER-SAMPLE size S;
     the runtime homework target is min(S × expected_samples, pool));
  4. invalidates eval_cache for any question whose (prompt, parts,
     answer_key, rubric) changed — everything the grader's prompt ingests;
  5. re-grades committed items' auto parts, in the same transaction, when a
     question's answer_key changed (deterministic; grading semantics mirror
     web/src/lib/quiz/parts.ts via grading.py) so stored grades and the
     reveal can never disagree;
  6. warns on DB rows whose route is absent from the file's draws (check 13,
     the stale-content tripwire for the legacy-converter cutover); retired
     rows (below) are invisible to this check and to revision detection;
  7. warns when a module still on expected_samples = 1 would have its
     homework target R collapse because the incoming Σ draws is smaller than
     the DB row's current required_count (the bank-cutover time bomb — raise
     expected_samples via the /admin sample-settings card in the same
     operation);
  8. --replace-bank (requires --module; migration 202617_question_retirement
     must be applied): the sanctioned WHOLESALE bank replacement. Inside the
     seed transaction, BEFORE the upsert, every currently-active row of the
     module is RETIRED — `retired_on = today` (date-only, FERPA convention)
     and `source` archived under zz-retired-<YYYYMMDD>-<id8>/ so the
     (module_id, source) namespace is freed and colliding incoming ids insert
     as FRESH rows. Never a DELETE: retired rows keep their uuid, so
     attempt_items FKs stay valid and old attempts still render their
     original content; the app's pool reads filter `retired_on is null`.
     One deliberate run per cutover — re-running retires the fresh rows and
     re-inserts (harmless to the pool, but it accumulates archived rows).

Usage:
  uv run seed_questions.py --module quiz-01
  uv run seed_questions.py --all                       # every data file with a "questions" key
  uv run seed_questions.py --module quiz-01 --replace-bank
                                                       # retire active rows, then seed fresh
  uv run seed_questions.py --dry-run --module quiz-01  # full validation, NO DB
  uv run seed_questions.py --dry-run --module quiz-01 --data-dir <dir>
                                                       # validate a bank in place
"""

from __future__ import annotations

import argparse
import ast
import json
import re
from collections import Counter
from datetime import date
from pathlib import Path

from db import REPO
from grading import OPEN_KINDS, grade_parts

# Default bank directory; overridable per run via --data-dir (the sanctioned
# way to validate a course-contents bank in place).
DATA_DIR = REPO / "data"
# The machine contract; loaded fresh per validation run (cheap, and keeps the
# path pinned to the app repo regardless of --data-dir or DATA_DIR
# monkeypatching in tests).
SCHEMA_PATH = REPO / "data" / "quiz.schema.json"

# Check 14 / assertNoAnswerKeyPreCommit banned-key list (parts.ts
# PRE_COMMIT_BANNED_KEYS). Part/blank/option ids must not collide with these;
# check 12 hard-fails if any of them survives in the split `parts`.
RESERVED_KEY_NAMES = {
    "answer_key", "key", "correct", "model_answer", "blanks",
    "accept", "explanation", "explanations", "rubric",
}

# Check 7 spoiler heuristic — seeded from the bank's own catalog labels.
SPOILER_TITLE_WORDS = (
    "(No)", "(Yes)", "Flawed", "Wrong boundary", "vanished",
    "The answer is", "Correct as written",
)

CELL_KINDS = {"table", "blanks"}

# Exact placeholder syntax; the spaced/single-brace variants are linted.
PLACEHOLDER_RE = re.compile(r"\{\{([A-Za-z][A-Za-z0-9_]*)\}\}")
MALFORMED_SPACED_RE = re.compile(r"\{\{([^{}]*?)\}\}")
MALFORMED_SINGLE_RE = re.compile(r"(?<!\{)\{([A-Za-z][A-Za-z0-9_]*)\}(?!\})")
DECIMAL_RE = re.compile(r"-?\d+\.\d+")


# --------------------------------------------------------------------- loading

def discover_data_slugs() -> list[str]:
    """Every module slug that has a data/<slug>.json in the NEW format.

    data/ also holds core-config files (instructors.json, sections.json, …)
    — a quiz file is a JSON OBJECT with a "questions" key (the new-format
    envelope).
    """
    slugs = []
    for p in sorted(DATA_DIR.glob("*.json")):
        if p.name.startswith("_"):
            continue
        try:
            doc = json.loads(p.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            continue
        if not (isinstance(doc, dict) and "questions" in doc):
            continue  # core config / legacy bank, not a quiz file
        slugs.append(p.stem)
    return slugs


def load_schema() -> dict:
    return json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))


def validate_schema(doc, fname: str) -> None:
    """JSON Schema validation (draft 2020-12) — the first gate. Standard
    jsonschema errors abort the seed before any semantic check runs."""
    import jsonschema

    validator = jsonschema.Draft202012Validator(load_schema())
    errors = sorted(validator.iter_errors(doc), key=lambda e: (list(e.absolute_path), e.message))
    if errors:
        for e in errors[:20]:
            where = "$" + "".join(
                f"[{p}]" if isinstance(p, int) else f".{p}" for p in e.absolute_path
            )
            print(f"  SCHEMA {fname} {where}: {e.message}")
        raise SystemExit(
            f"{fname}: schema validation FAILED ({len(errors)} error(s)) — "
            f"fix the file against {SCHEMA_PATH.name}."
        )


# ------------------------------------------------------------------- key-split

def split_question(q: dict) -> dict:
    """Split one authored question into the two stored structures:
    `parts` (student-safe config ONLY) + `answer_key` (reveal-only).

    The authoring format nests `key`/`explanation` inside each part; storage
    separates them so the pre-commit path structurally cannot see key
    material (plan §5). Each PartKey carries its `kind` (parts.ts PartKey).
    """
    parts: list[dict] = []
    key_parts: dict[str, dict] = {}
    for part in q["parts"]:
        cfg = {k: v for k, v in part.items() if k not in ("key", "explanation")}
        parts.append(cfg)
        key = dict(part["key"])
        key["kind"] = part["kind"]
        if "explanation" in part:
            key["explanation"] = part["explanation"]
        key_parts[part["id"]] = key
    answer_key: dict = {"parts": key_parts}
    if "explanation" in q:
        answer_key["explanation"] = q["explanation"]
    return {
        "source": q["source"],
        "route": q["route"],
        "title": q["title"],
        "prompt": q["prompt"],
        "parts": parts,
        "answer_key": answer_key,
        "rubric": q["rubric"],
    }


def residue_errors(source: str, split_parts: list[dict]) -> list[str]:
    """Check 12 — reserved-key residue in the split `parts` (post-split
    integrity; a seeder bug, or keys authored outside `key`)."""
    errors: list[str] = []
    seen: set[str] = set()

    def walk(v) -> None:
        if isinstance(v, dict):
            for k, val in v.items():
                if k in RESERVED_KEY_NAMES and k not in seen:
                    seen.add(k)
                    errors.append(
                        f'ERROR {source}: reserved key "{k}" remains in split parts '
                        f"— refusing to seed"
                    )
                walk(val)
        elif isinstance(v, list):
            for item in v:
                walk(item)

    walk(split_parts)
    return errors


# ------------------------------------------------------------- semantic checks

def _part_blank_ids(part: dict) -> list[str]:
    """Blank ids of a table/blanks part, in authored order (with duplicates)."""
    if part["kind"] == "table":
        return [cell["blank"] for row in part["rows"] for cell in row if "blank" in cell]
    return [m.group(1) for m in PLACEHOLDER_RE.finditer(part["template"])]


def _check_ids(q: dict, errors: list[str]) -> None:
    """Checks 1 + 14: id uniqueness (parts / blanks / options) and reserved
    id names."""
    src = q["source"]
    part_ids: set[str] = set()
    for part in q["parts"]:
        pid = part["id"]
        if pid in part_ids:
            errors.append(f'ERROR {src}: duplicate part id "{pid}"')
        part_ids.add(pid)
        ids_to_screen = [pid]
        if part["kind"] in ("choice", "multi_select"):
            option_ids: set[str] = set()
            for o in part["options"]:
                if o["id"] in option_ids:
                    errors.append(f'ERROR {src} part "{pid}": duplicate option id "{o["id"]}"')
                option_ids.add(o["id"])
            ids_to_screen += list(option_ids)
        if part["kind"] in CELL_KINDS:
            blank_seen: set[str] = set()
            for bid in _part_blank_ids(part):
                if bid in blank_seen:
                    errors.append(f'ERROR {src} part "{pid}": duplicate blank id "{bid}"')
                blank_seen.add(bid)
            ids_to_screen += sorted(blank_seen)
        for name in ids_to_screen:
            if name in RESERVED_KEY_NAMES:
                errors.append(
                    f'ERROR {src} part "{pid}": id "{name}" collides with a reserved '
                    f"answer-key name"
                )


def _check_blanks_keys(q: dict, errors: list[str]) -> None:
    """Check 2: key <-> blank matching both directions + placeholder lint."""
    src = q["source"]
    for part in q["parts"]:
        pid = part["id"]
        if part["kind"] not in CELL_KINDS:
            continue
        if part["kind"] == "blanks":
            template = part["template"]
            for m in MALFORMED_SPACED_RE.finditer(template):
                inner = m.group(1)
                if inner != inner.strip() and inner.strip():
                    errors.append(
                        f'ERROR {src} part "{pid}": malformed placeholder "{m.group(0)}" '
                        f'— write "{{{{{inner.strip()}}}}}" (double braces, no spaces)'
                    )
            stripped = MALFORMED_SPACED_RE.sub("", template)
            for m in MALFORMED_SINGLE_RE.finditer(stripped):
                errors.append(
                    f'ERROR {src} part "{pid}": malformed placeholder "{m.group(0)}" '
                    f'— write "{{{{{m.group(1)}}}}}" (double braces, no spaces)'
                )
        blanks = set(_part_blank_ids(part))
        keyed = set(part["key"]["blanks"].keys())
        for k in sorted(keyed - blanks):
            errors.append(f'ERROR {src} part "{pid}": key entry "{k}" matches no blank')
        for b in sorted(blanks - keyed):
            if part["kind"] == "blanks":
                errors.append(
                    f'ERROR {src} part "{pid}": placeholder "{{{{{b}}}}}" has no key entry'
                )
            else:
                errors.append(f'ERROR {src} part "{pid}": blank "{b}" has no key entry')


def _check_table_geometry(q: dict, errors: list[str]) -> None:
    """Check 3: every row has exactly columns.length cells."""
    src = q["source"]
    for part in q["parts"]:
        if part["kind"] != "table":
            continue
        want = len(part["columns"])
        for i, row in enumerate(part["rows"], start=1):
            if len(row) != want:
                errors.append(
                    f'ERROR {src} part "{part["id"]}": row {i} has {len(row)} cells, '
                    f"expected {want}"
                )


def _check_option_keys(q: dict, errors: list[str]) -> None:
    """Check 4: choice/multi_select keys — correct in options, full-coverage
    explanations, select_count pairing."""
    src = q["source"]
    for part in q["parts"]:
        pid = part["id"]
        if part["kind"] not in ("choice", "multi_select"):
            continue
        option_ids = [o["id"] for o in part["options"]]
        correct = part["key"]["correct"]
        correct_list = [correct] if isinstance(correct, str) else list(correct)
        for c in correct_list:
            if c not in option_ids:
                errors.append(
                    f'ERROR {src} part "{pid}": key.correct "{c}" is not an option id'
                )
        explanations = part["key"]["explanations"]
        missing = [o for o in option_ids if o not in explanations]
        if missing:
            errors.append(
                f'ERROR {src} part "{pid}": explanations missing for option(s): '
                + ", ".join(missing)
            )
        if part["kind"] == "multi_select":
            sc = part["select_count"]
            if sc is not None and sc != len(correct_list):
                errors.append(
                    f'ERROR {src} part "{pid}": select_count {sc} != '
                    f"len(key.correct) {len(correct_list)}"
                )


def _check_pool(q: dict, errors: list[str], warnings: list[str]) -> None:
    """Check 5: pool discipline — single exact pool string per blank; warn on
    no distractors."""
    src = q["source"]
    for part in q["parts"]:
        pid = part["id"]
        if part["kind"] != "table" or "pool" not in part:
            continue
        pool = part["pool"]
        for bid, accept in part["key"]["blanks"].items():
            if not isinstance(accept, str):
                got = "a list" if isinstance(accept, list) else "an object"
                errors.append(
                    f'ERROR {src} part "{pid}": blank "{bid}" is pool-matched — accept '
                    f"must be a single string equal to one pool entry (got {got})"
                )
            elif accept not in pool:
                errors.append(
                    f'ERROR {src} part "{pid}": accept "{accept}" for blank "{bid}" '
                    f"is not a pool entry"
                )
        n_blanks = len(set(_part_blank_ids(part)))
        if len(pool) == n_blanks:
            warnings.append(
                f'WARN {src} part "{pid}": pool size equals blank count — no distractors'
            )


def _check_accepts(q: dict, errors: list[str], warnings: list[str]) -> None:
    """Check 6: accept hygiene — no empty accepts; numeric trailing-zero lint
    (pool-matched parts are exempt — pool accepts are single exact strings)."""
    src = q["source"]
    for part in q["parts"]:
        pid = part["id"]
        if part["kind"] not in CELL_KINDS:
            continue
        has_pool = part["kind"] == "table" and "pool" in part
        for bid, accept in part["key"]["blanks"].items():
            if isinstance(accept, str):
                equals = [accept]
            elif isinstance(accept, list):
                equals = accept
            else:
                equals = accept["equals"]
            if any(not str(a).strip() for a in equals):
                errors.append(f'ERROR {src} part "{pid}": empty accept for blank "{bid}"')
            if has_pool:
                continue
            for a in equals:
                if DECIMAL_RE.fullmatch(a) and not a.endswith("0") and (a + "0") not in equals:
                    warnings.append(
                        f'WARN {src} part "{pid}": accept "{a}" parses as a number but '
                        f'the trailing-zero variant "{a}0" is not listed'
                    )


def _check_rubric_title(q: dict, errors: list[str], warnings: list[str]) -> None:
    """Check 7: rubric <-> open parts; title present; spoiler heuristic."""
    src = q["source"]
    has_open = any(p["kind"] in OPEN_KINDS for p in q["parts"])
    rubric = q["rubric"]
    if has_open and (rubric is None or not str(rubric).strip()):
        errors.append(f"ERROR {src}: question has text/code parts but rubric is null")
    if not has_open and rubric is not None:
        errors.append(
            f"ERROR {src}: question has no text/code parts but rubric is set — "
            f"rubric must be null"
        )
    title = q["title"]
    if not title.strip():
        errors.append(f"ERROR {src}: title missing or empty")
    else:
        for word in SPOILER_TITLE_WORDS:
            if word.lower() in title.lower():
                warnings.append(
                    f'WARN {src}: title "{title}" looks like a spoiler (matched: "{word}")'
                )
                break


def _check_routes(doc: dict, fname: str, errors: list[str], warnings: list[str]) -> None:
    """Check 8: draw satisfiability; route_labels coverage; variety warning."""
    questions = doc["questions"]
    by_route = Counter(q["route"] for q in questions)
    labels = doc["route_labels"]
    for draw in doc["draws"]:
        r, count = draw["route"], draw["count"]
        have = by_route.get(r, 0)
        if have < count:
            errors.append(
                f'ERROR {fname}: route "{r}" draws {count} but only {have} questions '
                f'carry route "{r}"'
            )
    for r in sorted(by_route):
        if r not in labels:
            errors.append(
                f'ERROR {fname}: route "{r}" appears on questions but is missing from '
                f"route_labels"
            )
    for draw in doc["draws"]:
        if draw["route"] not in labels and draw["route"] not in by_route:
            errors.append(
                f'ERROR {fname}: route "{draw["route"]}" appears in draws but is missing '
                f"from route_labels"
            )
    for r, n in sorted(by_route.items()):
        if n == 1:
            warnings.append(
                f'WARN {fname}: route "{r}" has only 1 question — practice needs >= 2'
            )


def _check_code_snippets(q: dict, errors: list[str]) -> None:
    """Check 9: ast.parse every code part's starter and inputs."""
    src = q["source"]
    for part in q["parts"]:
        if part["kind"] != "code":
            continue
        for field in ("starter", "inputs"):
            snippet = part.get(field)
            if snippet is None:
                continue
            try:
                ast.parse(snippet)
            except SyntaxError as e:
                errors.append(
                    f'ERROR {src} part "{part["id"]}": {field} is not valid Python: '
                    f"{type(e).__name__}: {e.msg}"
                )


def _check_fences(q: dict, errors: list[str]) -> None:
    """Check 10: balanced ``` count in the prompt and every part prompt."""
    src = q["source"]
    if q["prompt"].count("```") % 2:
        errors.append(
            f"ERROR {src}: prompt has an odd number of code fences — a fence is unclosed"
        )
    for part in q["parts"]:
        if part.get("prompt", "").count("```") % 2:
            errors.append(
                f'ERROR {src} part "{part["id"]}": prompt has an odd number of code '
                f"fences — a fence is unclosed"
            )


DEFAULT_CONTENT_OWNER = "ps"  # mirrors web/src/lib/core/instructors.ts


def module_owner(doc: dict) -> str | None:
    """The envelope's owning instructor (modules.instructor_id). PURE.

    REQUIRED since 202620 — every bank is owned and prefixed — but this returns
    None for a missing/blank value rather than raising, so check 15 can report it
    as a normal validation error alongside the others instead of blowing up
    mid-validation.
    """
    return doc.get("instructor_id") or None


def _check_sources(doc: dict, fname: str, errors: list[str]) -> None:
    """Check 11 (+ envelope consistency): unique sources; NN-QNN prefix matches
    quiz_number; slug agrees with quiz_number AND instructor_id (check 15)."""
    qn = doc["quiz_number"]
    owner = module_owner(doc)
    slug = doc["slug"]
    # Split the slug into its optional owner prefix and its quiz number, so the
    # NN check and the OWNER check report independently. The NN message is
    # quoted verbatim by QUIZ_BANK_SPEC.md §10 and must not drift.
    m = re.fullmatch(r"(?:(ps|ya)-)?quiz-(\d{2})", slug)
    prefix = m.group(1) if m else None
    if not m or int(m.group(2)) != qn:
        errors.append(f'ERROR {fname}: slug "{slug}" does not match quiz_number {qn}')
    # Check 15 (202618 per-instructor variants): the slug encodes the owner, so
    # prefix and instructor_id must agree. This is the one authoring slip that
    # could aim content at the WRONG TIER — a prefix-less slug declaring
    # instructor_id 'ya' would try to overwrite the SHARED bank that every other
    # section falls back to. Caught here, before any DB write; RLS is the second
    # line of defence (the authoring role cannot write a row it does not own).
    if prefix != owner:
        expected = f"quiz-{qn:02d}" if owner is None else f"{owner}-quiz-{qn:02d}"
        errors.append(
            f'ERROR {fname}: slug "{slug}" does not match instructor_id '
            f'{owner!r} (expected slug "{expected}")'
        )
    seen: set[str] = set()
    for q in doc["questions"]:
        s = q["source"]
        if s in seen:
            errors.append(f'ERROR {fname}: duplicate source "{s}"')
        seen.add(s)
        m = re.fullmatch(r"(\d{2})-Q\d{2}", s)
        if m and int(m.group(1)) != qn:
            errors.append(f'ERROR {fname}: source "{s}" does not match quiz_number {qn}')


def semantic_checks(doc: dict, fname: str) -> tuple[list[str], list[str]]:
    """Run checks 1–12 + 14 (check 13 is DB-backed — stale_route_warnings).

    Returns (errors, warnings) as the EXACT message strings documented in
    QUIZ_BANK_SPEC.md §10 — the spec quotes these, so wording changes here are
    spec changes.
    """
    errors: list[str] = []
    warnings: list[str] = []
    for q in doc["questions"]:
        _check_ids(q, errors)                       # 1 + 14
        _check_blanks_keys(q, errors)               # 2
        _check_table_geometry(q, errors)            # 3
        _check_option_keys(q, errors)               # 4
        _check_pool(q, errors, warnings)            # 5
        _check_accepts(q, errors, warnings)         # 6
        _check_rubric_title(q, errors, warnings)    # 7
        _check_code_snippets(q, errors)             # 9
        _check_fences(q, errors)                    # 10
        errors.extend(residue_errors(q["source"], split_question(q)["parts"]))  # 12
    _check_routes(doc, fname, errors, warnings)     # 8
    _check_sources(doc, fname, errors)              # 11
    return errors, warnings


def stale_route_warnings(db_routes, doc: dict, fname: str) -> list[str]:
    """Check 13 — stale-content tripwire (warning only): DB rows exist for the
    module whose route is absent from the file's draws (a count-0 draw counts
    as declared). PURE — the caller supplies the module's current DB routes."""
    declared = {d["route"] for d in doc["draws"]}
    return [
        f'WARN {fname}: DB has questions with route "{r}" not present in this '
        f"file's draws — stale content?"
        for r in sorted(set(db_routes) - declared)
    ]


def sample_collapse_warning(
    db_required_count: int, db_expected_samples: int, incoming_sum: int, fname: str
) -> str | None:
    """Sample-collapse tripwire (warning only, the bank-cutover time bomb):
    required_count is the per-sample size S and the runtime homework target is
    R = min(S × expected_samples, pool). A module still on expected_samples = 1
    (the migration-202616 grandfather default) keeps R = required_count, so
    seeding a file whose Σ draws is SMALLER than the DB row's current
    required_count silently collapses R (e.g. 10 → 2) unless expected_samples
    is raised in the same operation. PURE — the caller supplies the module's
    current DB row (pre-upsert)."""
    if db_expected_samples == 1 and incoming_sum < db_required_count:
        return (
            f"WARN {fname}: Σ draws = {incoming_sum} is SMALLER than the module's "
            f"current required_count = {db_required_count} while expected_samples = 1 "
            f"— the homework target R will COLLAPSE {db_required_count} → "
            f"{incoming_sum} on this seed unless expected_samples is raised via the "
            f"/admin sample-settings card in the same operation."
        )
    return None


# --------------------------------------------------------------- validate/load

def required_count(doc: dict) -> int:
    """Seeder-computed modules.required_count = Σ draws count."""
    return sum(d["count"] for d in doc["draws"])


def load_and_validate(slug: str) -> tuple[dict, list[dict]]:
    """Load + fully validate one module file. NO DB — this is the --dry-run
    path. Returns (envelope doc, split question rows)."""
    path = DATA_DIR / f"{slug}.json"
    if not path.exists():
        raise SystemExit(f"{path} not found — create it to add module '{slug}'.")
    try:
        doc = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as e:
        raise SystemExit(f"{path.name}: not valid JSON — {e}") from e
    validate_schema(doc, path.name)
    if doc["slug"] != slug:
        raise SystemExit(f"{path.name} has slug={doc['slug']!r} (expected {slug!r})")
    errors, warnings = semantic_checks(doc, path.name)
    for w in warnings:
        print(f"  {w}")
    if errors:
        for e in errors:
            print(f"  {e}")
        raise SystemExit(f"{path.name}: validation FAILED — {len(errors)} error(s).")
    rows = [split_question(q) for q in doc["questions"]]
    print(
        f"[{slug}] validation OK: {len(rows)} questions, "
        f"{len({r['route'] for r in rows})} route(s), required_count={required_count(doc)}."
    )
    return doc, rows


# ------------------------------------------------------------------ DB helpers

def _as_obj(value):
    """jsonb columns may arrive as str or already-parsed; normalize to obj."""
    if value is None or isinstance(value, (dict, list)):
        return value
    return json.loads(value)


def upsert_module(conn, slug: str, doc: dict) -> str:
    """Upsert the module row, including its OWNER (202618).

    Conflict target stays `slug`, which is still GLOBALLY unique: owners are
    encoded in the slug (quiz-05 shared, ya-quiz-05 override), so one slug still
    names exactly one row. instructor_id is deliberately in the UPDATE list —
    re-seeding must not silently strand a row in the wrong tier — but a run that
    tries to move an EXISTING row to a different owner collides with
    modules_owner_quiz_uniq (or, for the authoring role, is refused by RLS)
    rather than quietly re-homing a live bank.
    """
    from sqlalchemy import text

    row = conn.execute(
        text(
            """
            insert into modules
              (slug, label, draws, required_count, quiz_number, description,
               route_labels, instructor_id)
            values
              (:slug, :label, cast(:draws as jsonb), :rc, :qn, :description,
               cast(:rl as jsonb), :owner)
            on conflict (slug) do update set
              label = excluded.label,
              draws = excluded.draws,
              required_count = excluded.required_count,
              quiz_number = excluded.quiz_number,
              description = excluded.description,
              route_labels = excluded.route_labels,
              instructor_id = excluded.instructor_id
            returning id
            """
        ),
        {
            "slug": slug,
            "label": doc["label"],
            "draws": json.dumps(doc["draws"]),
            "rc": required_count(doc),
            "qn": doc["quiz_number"],
            "description": doc["description"],
            "rl": json.dumps(doc["route_labels"]),
            "owner": module_owner(doc),
        },
    ).first()
    return str(row[0])


def _existing_rows(conn, module_id: str, *, active_only: bool = False) -> dict[str, dict]:
    """source -> {prompt, parts, answer_key, rubric, route} for the module's
    current DB rows (the pre-upsert snapshot for invalidation/re-grade).

    With active_only (migration 202617 applied) RETIRED rows are excluded, so
    the stale-route check (13) and revision detection see only the live pool —
    an archived zz-retired-*/ source never matches an incoming id anyway."""
    from sqlalchemy import text

    where = "module_id = :m"
    if active_only:
        where += " and retired_on is null"
    return {
        r.source: {
            "prompt": r.prompt,
            "parts": _as_obj(r.parts),
            "answer_key": _as_obj(r.answer_key),
            "rubric": r.rubric,
            "route": r.route,
        }
        for r in conn.execute(
            text(
                "select source, prompt, parts, answer_key, rubric, route "
                f"from questions where {where}"
            ),
            {"m": module_id},
        )
    }


# ---------------------------------------------------------------- retirement

# The one retirement sweep (--replace-bank step 1). Date-only stamp (the
# repo's FERPA convention — no clock time); the source prefix frees the
# (module_id, source) namespace so colliding incoming ids insert as FRESH
# rows, and the first 8 uuid chars keep repeat same-day runs collision-free
# under questions_module_source_uniq. `source` is text (no length limit); the
# prefix adds a fixed 29 chars.
RETIREMENT_UPDATE = """
    update questions
       set retired_on = :today,
           source = 'zz-retired-' || :stamp || '-' || left(id::text, 8) || '/' || source
     where module_id = :m
       and retired_on is null
"""


def retirement_stamp(today: date) -> str:
    """The <YYYYMMDD> piece of the archived-source prefix. PURE."""
    return today.strftime("%Y%m%d")


def retirement_applied(conn) -> bool:
    """True once migration 202617_question_retirement (questions.retired_on)
    is live in the connected DB."""
    from sqlalchemy import text

    row = conn.execute(
        text(
            "select 1 from information_schema.columns "
            "where table_schema = 'public' and table_name = 'questions' "
            "and column_name = 'retired_on'"
        )
    ).first()
    return row is not None


def ensure_retirement_applied(conn) -> None:
    """--replace-bank hard-requires the retirement column — fail CLEARLY
    before any write rather than mid-transaction."""
    if not retirement_applied(conn):
        raise SystemExit(
            "--replace-bank requires migration 202617_question_retirement "
            "(questions.retired_on) — apply "
            "db/migrations/202617_question_retirement.sql first."
        )


def retire_active_questions(conn, module_id: str, today: date) -> int:
    """Retire every currently-ACTIVE question of the module (RETIREMENT_UPDATE,
    one statement): stamp retired_on = today and archive the source under
    zz-retired-<YYYYMMDD>-<id8>/. Returns how many rows were retired. Never
    deletes — attempt_items keep their FK targets and old attempts still
    render; already-retired rows are skipped (retired_on is null guard)."""
    from sqlalchemy import text

    result = conn.execute(
        text(RETIREMENT_UPDATE),
        {"m": module_id, "today": today, "stamp": retirement_stamp(today)},
    )
    return result.rowcount or 0


def upsert_questions(conn, module_id: str, rows: list[dict]) -> None:
    from sqlalchemy import text

    stmt = text(
        """
        insert into questions
          (module_id, source, route, title, prompt, parts, answer_key, rubric)
        values
          (:module_id, :source, :route, :title, :prompt,
           cast(:parts as jsonb), cast(:answer_key as jsonb), :rubric)
        on conflict (module_id, source) do update set
          route = excluded.route,
          title = excluded.title,
          prompt = excluded.prompt,
          parts = excluded.parts,
          answer_key = excluded.answer_key,
          rubric = excluded.rubric
        """
    )
    for r in rows:
        conn.execute(
            stmt,
            {
                "module_id": module_id,
                "source": r["source"],
                "route": r["route"],
                "title": r["title"],
                "prompt": r["prompt"],
                "parts": json.dumps(r["parts"]),
                "answer_key": json.dumps(r["answer_key"]),
                "rubric": r["rubric"],
            },
        )


def revised_sources(before: dict[str, dict], rows: list[dict]) -> list[str]:
    """Sources whose eval-relevant content changed vs the DB snapshot. PURE.

    Compares (prompt, parts, answer_key, rubric) — everything the grader's
    prompt ingests (plan §6: code-part starter/inputs live inside `parts`, so
    the whole-jsonb compare covers the old `inputs` column too). Any change
    deletes the question's eval_cache rows; over-invalidation is cheap.
    """
    changed = []
    for r in rows:
        b = before.get(r["source"])
        if b is None:
            continue  # new question: nothing cached, nothing stored
        if (b["prompt"], b["parts"], b["answer_key"], b["rubric"]) != (
            r["prompt"], r["parts"], r["answer_key"], r["rubric"]
        ):
            changed.append(r["source"])
    return sorted(changed)


def key_changed_sources(before: dict[str, dict], rows: list[dict]) -> list[str]:
    """Sources whose answer_key changed — these additionally re-grade
    committed items' auto parts (plan §4). PURE."""
    return sorted(
        r["source"]
        for r in rows
        if r["source"] in before and before[r["source"]]["answer_key"] != r["answer_key"]
    )


def invalidate_eval_cache(conn, module_id: str, changed: list[str]) -> int:
    from sqlalchemy import text

    result = conn.execute(
        text(
            "delete from eval_cache where question_id in ("
            "  select id from questions"
            "  where module_id = :m and source = any(:sources))"
        ),
        {"m": module_id, "sources": changed},
    )
    return result.rowcount or 0


def regrade_committed(conn, module_id: str, changed: list[str], rows: list[dict]) -> int:
    """Deterministically re-grade committed items' AUTO parts for questions
    whose answer_key changed — same transaction as the upsert, so stored
    grades and the reveal can never disagree (plan §4, review M4)."""
    from sqlalchemy import text

    by_source = {r["source"]: r for r in rows}
    items = conn.execute(
        text(
            """
            select ai.id, ai.answers, q.source
            from attempt_items ai
            join questions q on q.id = ai.question_id
            where q.module_id = :m and q.source = any(:sources) and ai.is_committed
            """
        ),
        {"m": module_id, "sources": changed},
    ).all()
    update = text(
        "update attempt_items set part_correct = cast(:pc as jsonb), "
        "is_correct = :ic where id = :id"
    )
    for item in items:
        r = by_source[item.source]
        part_correct, is_correct = grade_parts(
            r["parts"], r["answer_key"], _as_obj(item.answers)
        )
        conn.execute(
            update,
            {
                "pc": json.dumps(part_correct) if part_correct else None,
                "ic": is_correct,
                "id": item.id,
            },
        )
    return len(items)


def _sample_collapse_check(conn, slug: str, doc: dict, fname: str) -> None:
    """DB side of the sample-collapse tripwire — reads the module's CURRENT
    row BEFORE the upsert rewrites required_count. Degrades gracefully when
    migration 202616_sample_settings is not applied yet (expected_samples
    column missing): the probe runs in a SAVEPOINT so the failed statement
    cannot poison the seed transaction, and the check is skipped with a note."""
    from sqlalchemy import text
    from sqlalchemy.exc import ProgrammingError

    try:
        with conn.begin_nested():
            row = conn.execute(
                text(
                    "select required_count, expected_samples from modules "
                    "where slug = :slug"
                ),
                {"slug": slug},
            ).first()
    except ProgrammingError:
        print(
            f"  note: {fname}: modules.expected_samples not found (migration "
            f"202616_sample_settings not applied) — skipping the sample-collapse check."
        )
        return
    if row is None:
        return  # new module: nothing to collapse
    warning = sample_collapse_warning(
        row.required_count, row.expected_samples, required_count(doc), fname
    )
    if warning:
        print(f"  {warning}")


def describe_target(conn, doc: dict, slug: str) -> str:
    """One human line naming WHICH TIER this seed writes and which sections will
    serve it — printed before the upsert.

    Exists because "did I just overwrite my co-instructor's bank?" must be
    answerable at a glance. It cannot actually happen (RLS confines an authoring
    role to its own tier, and check 15 rejects a mismatched envelope), but the
    absence of a disaster is not the same as positive confirmation.

    Best-effort: an authoring role cannot see the instructors/sections rows of
    anyone else, and a --dry-run has no connection at all, so every lookup here
    degrades to the bare id rather than failing the seed.
    """
    from sqlalchemy import text

    owner = module_owner(doc)
    if owner is None:
        return f"[{slug}] target: UNOWNED — this bank declares no instructor_id"

    name = owner
    sections: list[str] = []
    try:
        r = conn.execute(
            text("select name from instructors where id = :i"), {"i": owner}
        ).first()
        if r:
            name = f"{owner} — {r[0]}"
        sections = [
            row[0]
            for row in conn.execute(
                text("select id from sections where instructor_id = :i order by id"),
                {"i": owner},
            )
        ]
    except Exception:  # noqa: BLE001 — informational only, never fails a seed
        pass

    where = f"sections {', '.join(sections)}" if sections else "that instructor's sections"
    line = f"[{slug}] target: {name}'s OWN bank — served to {where}"
    if owner == DEFAULT_CONTENT_OWNER:
        # The default owner's banks are also the fallback every OTHER
        # instructor's sections serve for a quiz number they have not authored —
        # so editing one of these reaches further than editing a variant.
        line += "\n  NOTE: this is the COURSE DEFAULT bank — also served to any"
        line += "\n        other instructor's sections that have no own variant"
        line += f" for quiz {doc['quiz_number']}."
    return line


def seed_one(conn, slug: str, *, replace_bank: bool = False) -> None:
    doc, rows = load_and_validate(slug)
    fname = f"{slug}.json"

    # Say whose tier this writes BEFORE touching it (see describe_target).
    print(describe_target(conn, doc, slug))

    # Sample-collapse tripwire — must run against the row BEFORE the upsert
    # rewrites required_count.
    _sample_collapse_check(conn, slug, doc, fname)

    module_id = upsert_module(conn, slug, doc)

    # Retirement-aware reads: with 202617 applied, every "current pool" look
    # (stale routes, revision detection) counts ACTIVE rows only.
    has_retirement = retirement_applied(conn)

    n_retired = 0
    if replace_bank:
        ensure_retirement_applied(conn)
        # Retire BEFORE the snapshot/upsert: the archived sources free the
        # (module_id, source) namespace, so the whole incoming bank inserts
        # as fresh rows (nothing upsert-collides with legacy content).
        n_retired = retire_active_questions(conn, module_id, date.today())
        print(
            f"[{slug}] --replace-bank: retired {n_retired} active question(s) "
            f"(retired_on stamped, source archived under "
            f"zz-retired-{retirement_stamp(date.today())}-<id8>/)."
        )

    # Snapshot BEFORE the upsert: check 13 (stale routes) + revision detection.
    # After a replace-bank retirement this is empty — the incoming bank is new.
    before = _existing_rows(conn, module_id, active_only=has_retirement)
    for w in stale_route_warnings({b["route"] for b in before.values()}, doc, fname):
        print(f"  {w}")

    upsert_questions(conn, module_id, rows)

    changed = revised_sources(before, rows)
    if changed:
        n = invalidate_eval_cache(conn, module_id, changed)
        print(
            f"[{slug}] revised prompt/parts/answer_key/rubric on {len(changed)} "
            f"question(s) {changed} — deleted {n} stale eval_cache row(s)."
        )
    key_changed = key_changed_sources(before, rows)
    if key_changed:
        n = regrade_committed(conn, module_id, key_changed, rows)
        print(
            f"[{slug}] answer_key changed on {len(key_changed)} question(s) "
            f"{key_changed} — re-graded auto parts on {n} committed item(s)."
        )

    print(f"[{slug}] seeded (id={module_id}) with {len(rows)} questions.")
    if replace_bank:
        print(f"[{slug}] replace-bank summary: {n_retired} retired, {len(rows)} inserted.")


def main() -> None:
    global DATA_DIR

    ap = argparse.ArgumentParser(
        description="Seed a module's quiz content from data/<slug>.json (parts model)."
    )
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--module", help="Slug of the module to seed (= data/<slug>.json).")
    g.add_argument(
        "--all", action="store_true",
        help='Seed every data/*.json whose envelope has a "questions" key.',
    )
    ap.add_argument(
        "--dry-run",
        action="store_true",
        help="Schema + semantic validation only; NO DB (stops before any "
        "connection — DATABASE_URL not needed).",
    )
    ap.add_argument(
        "--replace-bank",
        action="store_true",
        help="WHOLESALE bank replacement (requires --module; migration "
        "202617_question_retirement applied): first RETIRE every currently-"
        "active question of the module (retired_on stamped, source archived "
        "under zz-retired-<YYYYMMDD>-<id8>/ — never a delete, attempt history "
        "survives), then seed the incoming bank as fresh rows. One deliberate "
        "run per cutover (docs/OPERATIONS.md §20). Ignored under --dry-run "
        "(which stops before any DB work).",
    )
    ap.add_argument(
        "--data-dir",
        type=Path,
        default=DATA_DIR,
        help="Directory holding the <slug>.json bank files (default: the app "
        "repo's data/). The sanctioned way to validate a course-contents bank "
        "in place; the schema stays pinned to the app repo's "
        "data/quiz.schema.json.",
    )
    args = ap.parse_args()

    if args.replace_bank and not args.module:
        ap.error(
            "--replace-bank requires --module "
            "(one deliberate module per cutover — never --all)"
        )

    DATA_DIR = args.data_dir

    slugs = discover_data_slugs() if args.all else [args.module]
    if args.all:
        if not slugs:
            raise SystemExit('no new-format quiz files (with a "questions" key) found in data/.')
        print(f"{'Validating' if args.dry_run else 'Seeding'} modules: {slugs}")

    if args.dry_run:
        for slug in slugs:
            load_and_validate(slug)
        print("dry-run: validation OK — no DB writes.")
        return

    from db import get_engine

    engine = get_engine()
    with engine.begin() as conn:
        for slug in slugs:
            seed_one(conn, slug, replace_bank=args.replace_bank)


if __name__ == "__main__":
    main()
