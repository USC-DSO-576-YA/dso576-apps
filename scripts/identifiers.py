"""THE shared identifier spec for the offline pipeline (FERPA plan §2.1).

The account HANDLE (public pseudonym, `S-` + 6) and the ACCESS CODE (secret
12-char login credential) share one alphabet and one normalization/
classification spec. That spec — alphabet, lengths, prefix, reserved preview
handles, and the classify test vectors — lives in ONE cross-language fixture:

  web/src/lib/core/fixtures/identifier-fixtures.json

consumed by BOTH web/src/lib/core/identity.test.ts AND this module's pytest
(test_identifiers.py). The TS and Python implementations must pass EVERY
`classify_vectors` entry — change behavior in the fixture first, then both
sides. (Pattern precedent: answered.py ↔ the answered-fixtures.json shared
with parts.ts.)

Minting uses the `secrets` module and retries on the DB unique index exactly
like the web side — the unique indexes on accounts.handle / access_codes.code
are the shared backstop (provision_codes.py drives the retry loop).
"""

from __future__ import annotations

import json
import re
import secrets
from pathlib import Path

# The shared fixture — one source of truth, two runners (path-relative, like
# answered.py resolves answered-fixtures.json).
IDENTIFIER_FIXTURES = (
    Path(__file__).resolve().parent.parent
    / "web" / "src" / "lib" / "core" / "fixtures" / "identifier-fixtures.json"
)

_FIX = json.loads(IDENTIFIER_FIXTURES.read_text(encoding="utf-8"))

# 30-symbol unambiguous alphabet (no 0/O/1/I/L/U).
ALPHABET: str = _FIX["alphabet"]
CODE_LENGTH: int = _FIX["code_length"]
HANDLE_PREFIX: str = _FIX["handle_prefix"]
HANDLE_BODY_LENGTH: int = _FIX["handle_body_length"]
CODE_REGEX = re.compile(_FIX["code_regex"])
# Separators stripped before classification (shared fixture — see identifier.ts).
SEPARATORS = re.compile(_FIX["separator_regex"])
HANDLE_REGEX = re.compile(_FIX["handle_regex"])
RESERVED_HANDLES: dict[str, str] = dict(_FIX["reserved_handles"])

_ALPHABET_SET = frozenset(ALPHABET)


# ---------------------------------------------------------------------------
# Minting — `secrets` for both; callers retry on the DB unique index.
# ---------------------------------------------------------------------------
def generate_handle() -> str:
    """A fresh public handle: `S-` + 6 alphabet chars."""
    body = "".join(secrets.choice(ALPHABET) for _ in range(HANDLE_BODY_LENGTH))
    return HANDLE_PREFIX + body


def generate_code() -> str:
    """A fresh secret access code: 12 alphabet chars (30¹² ≈ 5×10¹⁷)."""
    return "".join(secrets.choice(ALPHABET) for _ in range(CODE_LENGTH))


# ---------------------------------------------------------------------------
# Display formatting.
# ---------------------------------------------------------------------------
def format_code(code: str) -> str:
    """Group a 12-char code as XXXX-XXXX-XXXX for the code pack / display.

    A value that is not exactly 12 chars is returned unchanged (defensive —
    display formatting never invents structure).
    """
    if len(code) != CODE_LENGTH:
        return code
    return "-".join(code[i:i + 4] for i in range(0, CODE_LENGTH, 4))


# ---------------------------------------------------------------------------
# Classification — the ONE normalization/rejection spec (fixture _comment).
# ---------------------------------------------------------------------------
def _dedup_bad_chars(stripped: str) -> str:
    """Offenders outside the alphabet, deduped, in input order."""
    out: list[str] = []
    seen: set[str] = set()
    for ch in stripped:
        if ch not in _ALPHABET_SET and ch not in seen:
            seen.add(ch)
            out.append(ch)
    return "".join(out)


def classify_identifier_input(raw: str) -> dict:
    """Classify a login-panel entry per the shared fixture rules.

    Returns a dict whose "kind" is one of:
      code          -> {"kind": "code", "value": <12-char stripped>}
      handle        -> {"kind": "handle", "value": "S-" + <6-char body>}
      invalid_chars -> {"kind": "invalid_chars", "bad_chars": <deduped offenders>}
      wrong_shape   -> {"kind": "wrong_shape"}

    Sign-in accepts only kind=code; kind=handle drives the that's-your-handle
    guidance. Mirrors classifyIdentifierInput in web/src/lib/core/identity.ts.
    """
    # 1. trim, uppercase, strip every separator in the shared spec (ASCII
    #    space/hyphen PLUS the dash lookalikes a mail client or PDF paste
    #    produces — see SEPARATORS).
    stripped = SEPARATORS.sub("", raw.strip().upper())

    # 2. any char outside the alphabet -> invalid_chars (BEFORE length checks).
    bad = _dedup_bad_chars(stripped)
    if bad:
        return {"kind": "invalid_chars", "bad_chars": bad}

    n = len(stripped)

    # 3. length 12 -> code.
    if n == CODE_LENGTH:
        return {"kind": "code", "value": stripped}

    # 4. handle shapes (body = 6 alphabet chars; prefix tolerance). A 6-char
    #    entry is a BODY even when it starts with S (pinned by the S23456
    #    vector); 7 starting S = prefix+body; 8 starting SS = doubled prefix.
    body: str | None = None
    if n == HANDLE_BODY_LENGTH:
        body = stripped
    elif n == HANDLE_BODY_LENGTH + 1 and stripped.startswith("S"):
        body = stripped[1:]
    elif n == HANDLE_BODY_LENGTH + 2 and stripped.startswith("SS"):
        body = stripped[2:]
    if body is not None:
        return {"kind": "handle", "value": HANDLE_PREFIX + body}

    # 5. anything else.
    return {"kind": "wrong_shape"}
