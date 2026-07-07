"""The single definition of "answered" for the offline scripts (PRD §5).

This MUST stay in sync with the app's answer gate, which lives INLINE in
web/src/lib/quiz/attempt.ts (the `hasAnswer` check in commitItem — there is
no separate answered.ts anymore):
  short_answer -> trim(answer_text).length >= 1
  mcq          -> a non-empty selected_choice is present

Used by pull_responses.py (and any future script) so the instructor-side
completion counts match the app's progress indicator and submit gate exactly.
"""

from __future__ import annotations


def is_answered(
    qtype: str,
    answer_text: str | None,
    selected_choice: str | None,
) -> bool:
    """Mirror of the commitItem answer gate in web/src/lib/quiz/attempt.ts.

    Keep the two in sync (that gate carries a matching pointer back here).
    """
    if qtype == "mcq":
        # attempt.ts: a selected_choice present (length > 0); no trim.
        return selected_choice is not None and len(selected_choice) > 0
    # short_answer: trim(answer_text).length >= 1
    return answer_text is not None and len(answer_text.strip()) >= 1
