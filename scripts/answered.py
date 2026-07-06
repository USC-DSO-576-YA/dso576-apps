"""The single definition of "answered" for the offline scripts (PRD §5).

This MUST stay in sync with the quiz app's answered.ts (currently
practice_quiz_demo/web/src/lib/answered.ts; web/src/lib/answered.ts once the
consolidated app lands):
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
    """Mirror of isAnswered() in answered.ts. Keep the two in sync."""
    if qtype == "mcq":
        # answered.ts: a selected_choice present (length > 0); no trim.
        return selected_choice is not None and len(selected_choice) > 0
    # short_answer: trim(answer_text).length >= 1
    return answer_text is not None and len(answer_text.strip()) >= 1
