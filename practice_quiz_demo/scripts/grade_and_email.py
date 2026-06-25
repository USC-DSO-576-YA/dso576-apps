#!/usr/bin/env python3
"""RETIRED in v2 — short-answer grading and the weekly feedback email are gone.

In v1 this script LLM-graded short answers and drafted per-student feedback
emails, because answers were never revealed in the app. v2 reveals answers and
AI feedback per-question, in-app, the moment a student commits — so there is no
weekly email and no offline grading pass.

What replaced each role:
  * Short-answer AI grading -> in-app, at commit time (web/src/lib/llm.ts +
    /api/commit -> async /api/evaluation), cached in the eval_cache table.
  * MCQ explanations bank -> scripts/enrich_mcq_explanations.py.
  * Records / CSV export   -> scripts/export_grades.py (reads export_responses).
  * Per-student record copy -> scripts/pull_responses.py.

This stub stays so old references fail loudly with guidance rather than running
stale v1 logic against the v2 schema.
"""

from __future__ import annotations

import sys

MESSAGE = __doc__


def main() -> None:
    sys.stderr.write(MESSAGE + "\n")
    raise SystemExit(2)


if __name__ == "__main__":
    main()
