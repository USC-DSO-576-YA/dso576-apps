#!/usr/bin/env python3
"""Invite course GitHub usernames to a per-instructor org (FERPA plan §5.4).

LOCAL-ONLY and it NEVER touches the DB. It reads the **Pre-Course Survey**
export (a CSV the student fills in — the survey's own text carries the
point-of-collection notice, plan §6), validates each username
against GitHub, invites it to the instructor's org, re-sends invitations that
have expired (org invites lapse after 7 days), and reports
accepted / pending / invalid. A single ad-hoc username can be invited directly
(late adds — collect the username at code hand-off, invite same day).

The survey is a USC Qualtrics form as of 2026-08-14 (it was on Brightspace
before). Both the column matcher and the preamble skipper handle a Qualtrics
export: headers are the QUESTION TEXT, matched as substrings, and the two
metadata rows above the responses are dropped (strip_export_preamble).
`--col-username` / `--col-email` still override if a header is ambiguous.

GitHub identity never enters the app: usernames live in the survey and org
membership, both under the student's control (a course-only / pseudonymous
GitHub account is explicitly fine).

Auth: a GitHub token with org-admin scope in the GITHUB_INVITE_TOKEN
environment variable (NOT stored, NOT the DB). --dry-run validates username
FORMAT only and makes no API calls.

Usage:
  uv run github_invites.py --survey survey.csv --org USC-DSO-576-PS
  uv run github_invites.py --survey survey.csv --org USC-DSO-576-PS --resend
  uv run github_invites.py --org USC-DSO-576-PS --username octocat   # ad-hoc late add
  uv run github_invites.py --survey survey.csv --dry-run             # format check, NO API
"""

from __future__ import annotations

import argparse
import csv
import os
import re
from pathlib import Path

API = "https://api.github.com"

# GitHub usernames: 1–39 chars, alphanumeric or single non-leading/trailing
# hyphens (GitHub's own rule; mirrors web/src/lib/core/identity.ts GH_RE).
GH_RE = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$")

USERNAME_HEADERS = [
    "github", "github username", "github_username", "githubusername",
    "username", "user name", "gh", "gh username", "handle",
]
EMAIL_HEADERS = ["email", "usc email", "email address", "e-mail"]

# Qualtrics exports the QUESTION TEXT as the column header ("What is your
# GitHub username?"), so an exact header match never fires. These are matched
# as SUBSTRINGS, only after every exact match above has missed. Kept
# deliberately narrow — short tokens like "gh" or "handle" are too collision-
# prone to substring-match ("gh" is inside "through").
USERNAME_HEADER_CONTAINS = ["github username", "github_username", "github"]
EMAIL_HEADER_CONTAINS = ["usc email", "email address", "email"]


# ---------------------------------------------------------------------------
# Pure parsing / validation (unit-tested; no network).
# ---------------------------------------------------------------------------
def normalize_github(raw: str) -> str:
    """Pull a bare username out of what students paste: trim, strip a
    github.com profile URL down to the username, drop a leading '@'. Case
    preserved; validity is GH_RE's call (an email or garbage passes through and
    fails there)."""
    s = (raw or "").strip()
    url = re.match(r"^(?:https?://)?(?:www\.)?github\.com/([^/?#\s]+)", s, re.IGNORECASE)
    if url:
        s = url.group(1)
    return s.lstrip("@")


def is_valid_username(name: str) -> bool:
    return bool(GH_RE.match(name or ""))


def _pick(fieldnames: list[str], override: str | None, candidates: list[str],
          contains: list[str] | None = None) -> str | None:
    if override:
        if override in fieldnames:
            return override
        low = {f.lower(): f for f in fieldnames}
        if override.lower() in low:
            return low[override.lower()]
        raise SystemExit(f"column {override!r} not found; headers are {fieldnames}")
    low = {f.lower().strip(): f for f in fieldnames}
    for c in candidates:
        if c in low:
            return low[c]
    # Fallback for question-text headers (Qualtrics). Exact wins first, always.
    for c in contains or []:
        for name_low, name in low.items():
            if c in name_low:
                return name
    return None


def strip_export_preamble(rows: list[dict]) -> list[dict]:
    """PURE: drop a survey tool's metadata rows above the real responses.

    A Qualtrics CSV export carries THREE header lines: the question text (which
    csv.DictReader consumes as the header), a repeat of it, and a row of
    `{"ImportId": ...}` JSON. Left in, those two extra rows parse as bogus
    students. The ImportId row is self-identifying, so we find it and drop it
    together with everything above it. A non-Qualtrics CSV has no such row and
    passes through untouched.
    """
    for i, r in enumerate(rows):
        if any(str(v).strip().startswith('{"ImportId') for v in r.values() if v):
            return rows[i + 1:]
    return rows


def read_survey(path: Path, col_username: str | None = None,
                col_email: str | None = None) -> list[dict]:
    """Parse the survey to [{username, email}] — username normalized, deduped
    (first occurrence wins); blank-username rows skipped. Tolerates a Qualtrics
    export's metadata preamble (see strip_export_preamble)."""
    if not path.exists():
        raise SystemExit(f"survey file not found: {path}")
    with path.open(newline="", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        fieldnames = [fn for fn in (reader.fieldnames or []) if fn is not None]
        user_c = _pick(fieldnames, col_username, USERNAME_HEADERS, USERNAME_HEADER_CONTAINS)
        email_c = _pick(fieldnames, col_email, EMAIL_HEADERS, EMAIL_HEADER_CONTAINS)
        if not user_c:
            raise SystemExit(f"could not find a username column; headers are {fieldnames}")
        out: list[dict] = []
        seen: set[str] = set()
        for r in strip_export_preamble(list(reader)):
            username = normalize_github(r.get(user_c, ""))
            if not username:
                continue
            key = username.lower()
            if key in seen:
                continue
            seen.add(key)
            out.append({"username": username, "email": (r.get(email_c) or "").strip()
                        if email_c else ""})
    return out


def partition_by_format(rows: list[dict]) -> tuple[list[dict], list[dict]]:
    """PURE: split survey rows into (well-formed, malformed) by username shape."""
    ok: list[dict] = []
    bad: list[dict] = []
    for r in rows:
        (ok if is_valid_username(r["username"]) else bad).append(r)
    return ok, bad


# ---------------------------------------------------------------------------
# GitHub API (thin; not unit-tested — needs a token + network).
# ---------------------------------------------------------------------------
def _session(token: str):
    import requests

    s = requests.Session()
    s.headers.update(
        {
            "Authorization": f"Bearer {token}",
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
        }
    )
    return s


def user_exists(session, username: str) -> bool:
    return session.get(f"{API}/users/{username}", timeout=20).status_code == 200


def membership_state(session, org: str, username: str) -> str | None:
    """'active' | 'pending' | None (no membership/invite)."""
    r = session.get(f"{API}/orgs/{org}/memberships/{username}", timeout=20)
    if r.status_code == 200:
        return r.json().get("state")
    return None


def invite(session, org: str, username: str) -> str:
    """PUT membership = create the invite (or no-op if already a member).
    Returns the resulting state ('pending' | 'active')."""
    r = session.put(
        f"{API}/orgs/{org}/memberships/{username}",
        json={"role": "member"},
        timeout=20,
    )
    r.raise_for_status()
    return r.json().get("state", "pending")


def process(session, org: str, usernames: list[str], resend: bool) -> dict[str, list[str]]:
    """Invite each username; return {accepted, pending, invited, invalid}."""
    result = {"accepted": [], "pending": [], "invited": [], "invalid": []}
    for username in usernames:
        if not user_exists(session, username):
            result["invalid"].append(username)
            continue
        state = membership_state(session, org, username)
        if state == "active":
            result["accepted"].append(username)
        elif state == "pending" and not resend:
            result["pending"].append(username)
        else:
            # No membership, or a (possibly expired) pending one we re-send.
            result["invited"].append(f"{username} -> {invite(session, org, username)}")
    return result


# ---------------------------------------------------------------------------
def main() -> None:
    ap = argparse.ArgumentParser(
        description="Validate + invite GitHub usernames to the course org (local-only, no DB)."
    )
    ap.add_argument("--survey", help="Pre-Course Survey CSV export (Qualtrics).")
    ap.add_argument("--username", help="Invite a single ad-hoc username (late add).")
    ap.add_argument("--org", help="The per-instructor GitHub org (e.g. USC-DSO-576-PS).")
    ap.add_argument("--col-username")
    ap.add_argument("--col-email")
    ap.add_argument("--resend", action="store_true",
                    help="Re-send invitations for pending/expired usernames.")
    ap.add_argument(
        "--dry-run",
        "--dry",
        dest="dry_run",
        action="store_true",
        help="Validate username FORMAT only; make NO GitHub API calls.",
    )
    args = ap.parse_args()

    rows: list[dict] = []
    if args.survey:
        rows = read_survey(Path(args.survey), args.col_username, args.col_email)
    if args.username:
        rows.append({"username": normalize_github(args.username), "email": ""})
    if not rows:
        raise SystemExit("nothing to do — pass --survey and/or --username.")

    ok, bad = partition_by_format(rows)
    if bad:
        print(f"{len(bad)} malformed username(s) (skipped):")
        for r in bad:
            print(f"  ? {r['username']!r} {('('+r['email']+')') if r['email'] else ''}")

    if args.dry_run:
        print(f"dry run — {len(ok)} well-formed username(s); no API calls made.")
        return

    if not args.org:
        raise SystemExit("--org is required to invite.")
    token = os.environ.get("GITHUB_INVITE_TOKEN")
    if not token:
        raise SystemExit("GITHUB_INVITE_TOKEN is not set (see --help).")

    session = _session(token)
    result = process(session, args.org, [r["username"] for r in ok], args.resend)
    print(
        f"org {args.org}: {len(result['accepted'])} accepted, "
        f"{len(result['pending'])} pending, {len(result['invited'])} invited/re-sent, "
        f"{len(result['invalid'])} invalid (no such GitHub user)."
    )
    for label in ("invited", "invalid"):
        for u in result[label]:
            print(f"  {label}: {u}")


if __name__ == "__main__":
    main()
