"""Pure-function tests for enrich_mcq_explanations: the end-of-run summary
(100%-skip must exit non-zero) and the model fallback chain (mocked calls).
NO DB, NO network.

Run: uv run pytest test_enrich_mcq_explanations.py
"""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

import enrich_mcq_explanations as enrich  # noqa: E402


def test_summary_all_ok() -> None:
    msg, code = enrich.summarize_run(pending=5, done=5, failed=0)
    assert code == 0
    assert "enriched=5 skipped=0" in msg


def test_summary_partial_failure_still_exits_zero() -> None:
    msg, code = enrich.summarize_run(pending=5, done=3, failed=2)
    assert code == 0
    assert "enriched=3 skipped=2" in msg


def test_summary_all_failed_exits_nonzero_and_is_loud() -> None:
    msg, code = enrich.summarize_run(pending=5, done=0, failed=5)
    assert code == 1
    assert "ERROR" in msg and "NOTHING was enriched" in msg


def test_summary_nothing_pending_is_not_an_error() -> None:
    # done == 0 because there was nothing to do — that's a success.
    assert enrich.summarize_run(pending=0, done=0, failed=0) == (
        "Done. enriched=0 skipped=0",
        0,
    )


def test_fallback_tries_models_in_order(monkeypatch: pytest.MonkeyPatch) -> None:
    tried: list[str] = []

    def fake_call(api_key: str, model: str, user_prompt: str) -> dict:
        tried.append(model)
        if model != "m3":
            raise ValueError(f"{model} down")
        return {"a": "right"}

    monkeypatch.setattr(enrich, "call_model", fake_call)
    mapping, served = enrich.call_with_fallback("k", ["m1", "m2", "m3"], "p")
    assert tried == ["m1", "m2", "m3"]
    assert mapping == {"a": "right"} and served == "m3"


def test_fallback_raises_after_all_models_fail(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        enrich, "call_model",
        lambda *_: (_ for _ in ()).throw(ValueError("down")),
    )
    with pytest.raises(RuntimeError, match="all 2 model"):
        enrich.call_with_fallback("k", ["m1", "m2"], "p")
