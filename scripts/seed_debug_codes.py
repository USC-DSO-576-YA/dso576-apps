#!/usr/bin/env python3
"""Seed 13 debug students with pinned-quiz personal access codes.

Creates a synthetic `debug` section plus one student per quiz (1..13), each
pinned to that quiz's module and reachable via a stable, memorable access code
`DEBUG-NN` (zero-padded, e.g. DEBUG-01 .. DEBUG-13). This lets a developer open
any quiz directly without minting roster codes.

Idempotent: re-running upserts the section, the students (keyed by name within
the debug section), and the access codes (keyed by the unique `code`). Modules
must already be seeded (run seed_questions.py first) so that
`modules.quiz_number` is populated.

Usage:
  uv run seed_debug_codes.py
"""

from __future__ import annotations

import argparse

from sqlalchemy import text

from db import get_engine

DEBUG_SECTION_ID = "debug"
DEBUG_SECTION_LABEL = "Debug / Development"
NUM_QUIZZES = 13


def ensure_section(conn) -> None:
    conn.execute(
        text(
            """
            insert into sections (id, label, is_real)
            values (:id, :label, false)
            on conflict (id) do update set
              label = excluded.label,
              is_real = excluded.is_real
            """
        ),
        {"id": DEBUG_SECTION_ID, "label": DEBUG_SECTION_LABEL},
    )


def module_id_for_quiz(conn, quiz_number: int) -> str | None:
    row = conn.execute(
        text("select id from modules where quiz_number = :q"),
        {"q": quiz_number},
    ).first()
    return str(row[0]) if row else None


def upsert_debug_student(conn, name: str, module_id: str | None) -> str:
    """Upsert a debug student by (name, section_id) and pin them to a module."""
    existing = conn.execute(
        text(
            "select id from students where section_id = :sec and name = :n"
        ),
        {"sec": DEBUG_SECTION_ID, "n": name},
    ).first()
    if existing:
        conn.execute(
            text(
                """
                update students
                   set email = null,
                       pinned_module_id = :m
                 where id = :id
                """
            ),
            {"m": module_id, "id": existing[0]},
        )
        return str(existing[0])

    row = conn.execute(
        text(
            """
            insert into students (name, email, section_id, pinned_module_id)
            values (:n, null, :sec, :m)
            returning id
            """
        ),
        {"n": name, "sec": DEBUG_SECTION_ID, "m": module_id},
    ).first()
    return str(row[0])


def upsert_code(conn, student_id: str, code: str) -> None:
    conn.execute(
        text(
            """
            insert into access_codes (student_id, code)
            values (:s, :c)
            on conflict (code) do update set
              student_id = excluded.student_id
            """
        ),
        {"s": student_id, "c": code},
    )


def main() -> None:
    ap = argparse.ArgumentParser(
        description="Seed 13 debug students with pinned-quiz DEBUG-NN access codes."
    )
    ap.parse_args()

    engine = get_engine()
    missing: list[int] = []
    with engine.begin() as conn:
        ensure_section(conn)
        for n in range(1, NUM_QUIZZES + 1):
            name = f"Debug Quiz {n}"
            code = f"DEBUG-{n:02d}"
            module_id = module_id_for_quiz(conn, n)
            if module_id is None:
                missing.append(n)
            sid = upsert_debug_student(conn, name, module_id)
            upsert_code(conn, sid, code)
            pin = module_id if module_id else "(unpinned — module not seeded)"
            print(f"  {code:<10} {name:<16} -> {pin}")

    print(f"Seeded {NUM_QUIZZES} debug students in section '{DEBUG_SECTION_ID}'.")
    if missing:
        print(
            "WARNING: no module found for quiz_number(s) "
            f"{missing} — seed those quizzes first, then re-run to pin them."
        )


if __name__ == "__main__":
    main()
