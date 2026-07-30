---
name: ui-qa-screenshots-not-text
description: Browser-QA agents must judge RENDERING from screenshots/zoom, never from text extraction — two false FAILs came from text dumps
metadata:
  type: feedback
---

During the 2026-07-30 quiz UI QA, a re-test agent reported two fixes as still broken (raw backticks, missing missed-option marker) that direct screenshot inspection proved were live and correct — it had judged rendering from get_page_text / accessibility-tree dumps, where <code> elements and styling are invisible or misleading.

**Why:** text extraction flattens markup; only pixels prove rendering.

**How to apply:** when instructing browser-QA agents about visual/formatting checks, require screenshot (or zoom) evidence for every rendering verdict, and treat text-dump-based FAILs as unverified; the orchestrator should spot-check surprising FAILs with its own screenshot before dispatching fixes. Also: Linux Chrome flakiness recovers in fresh tabs; if it wedges, switch to the Mac browser ([[linux-chrome-injection-broken]]).
