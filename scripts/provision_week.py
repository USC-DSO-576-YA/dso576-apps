#!/usr/bin/env python3
"""Provision one homework week's repos for a whole section (plan §6a, power path).

The offline twin of the admin console's "Provision week NN" button — meant for
the complex cases that stay outside the app by design (randomized per-student
datasets, bespoke repos). It writes the SAME `cw_repos` rows the app writes
(kind = the week's repo prefix, unique per (student_id, kind)), so /hw and /me
link the repos identically regardless of which path created them.

Per student in the section:
  - repo name  = `<prefix>-<usc id>`  (usc id = email local part, repo-safe)
  - prefix     = hw_weeks.repo_prefix for (section, week); falls back to the
                 default (the module slug: "01-onboard" for week 1, "02-trace"
                 for week 2, …) when the week has no hw_weeks row yet
  - creates the repo from --template (GitHub "generate"), invites the student
    as a push collaborator, best-effort org membership invite, records the
    result in cw_repos (status invited | error)

IDEMPOTENT: students whose (student_id, kind) row is already `invited` are
skipped without touching GitHub; error rows are retried on re-run. The
instructor preview students (students.preview_owner IS NOT NULL) are excluded
from the sweep entirely; students with no email or no GitHub username are
reported and skipped. Sections with no instructor (-> no org) are refused
outright.

Auth: Postgres via DATABASE_URL (db.py); GitHub REST via GITHUB_PROVISION_TOKEN
(GITHUB_PAT accepted as a fallback). --dry-run needs NEITHER GitHub nor a
token: it only reads the DB and prints the per-student plan.

Usage:
  uv run provision_week.py --section mon_wed --week 3 --template USC-DSO-576-PS/03-template
  uv run provision_week.py --section ya_a --week 2 --template USC-DSO-576-YA/02-template --dry-run
"""

from __future__ import annotations

import argparse
import os
import re
import sys

API = "https://api.github.com"


# ---------------------------------------------------------------------------
# Naming (mirrors web/src/lib/core/identity.uscId + github.studentRepoName).
# ---------------------------------------------------------------------------
def usc_id(email: str) -> str:
    """Email local part, lowercased, non-alphanumeric runs -> single hyphen."""
    local = email.split("@")[0]
    return re.sub(r"-+$", "", re.sub(r"^-+", "", re.sub(r"[^a-z0-9]+", "-", local.lower())))


# Canonical per-module repo-name prefixes (= course_contents/modules/NN-slug).
# KEEP IN SYNC with web/src/lib/core/github.ts (MODULE_SLUGS) and
# course_contents/modules/README.md.
MODULE_SLUGS = {
    1: "01-onboard", 2: "02-trace", 3: "03-frame", 4: "04-explain",
    5: "05-encode", 6: "06-analyze", 7: "07-connect", 8: "08-architect",
    9: "09-audit", 10: "10-test", 11: "11-prove", 12: "12-refactor",
    13: "13-iterate",
}


def default_prefix(week: int) -> str:
    return MODULE_SLUGS.get(week, f"{week:02d}")


# ---------------------------------------------------------------------------
# GitHub REST (requests; token only needed for a REAL run).
# ---------------------------------------------------------------------------
def gh_headers(token: str) -> dict:
    return {
        "Authorization": f"Bearer {token}",
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
    }


def repo_exists(session, token: str, owner: str, repo: str) -> bool:
    r = session.get(f"{API}/repos/{owner}/{repo}", headers=gh_headers(token))
    if r.status_code == 200:
        return True
    if r.status_code == 404:
        return False
    raise RuntimeError(f"repo_exists {r.status_code}: {r.text[:200]}")


def create_from_template(
    session, token: str, tpl_owner: str, tpl_repo: str, owner: str, repo: str, desc: str
) -> None:
    r = session.post(
        f"{API}/repos/{tpl_owner}/{tpl_repo}/generate",
        headers=gh_headers(token),
        json={
            "owner": owner,
            "name": repo,
            "private": True,
            "description": desc,
            "include_all_branches": False,
        },
    )
    if r.status_code == 201:
        return
    # 422 can mean "name already exists" (a race) — fine if the repo is there.
    if r.status_code == 422 and repo_exists(session, token, owner, repo):
        return
    raise RuntimeError(f"create_from_template {r.status_code}: {r.text[:200]}")


def invite_collaborator(session, token: str, owner: str, repo: str, username: str) -> None:
    r = session.put(
        f"{API}/repos/{owner}/{repo}/collaborators/{username}",
        headers=gh_headers(token),
        json={"permission": "push"},
    )
    if r.status_code not in (201, 204):  # 201 invited, 204 already a collaborator
        raise RuntimeError(f"invite_collaborator {r.status_code}: {r.text[:200]}")


def invite_to_org(session, token: str, org: str, username: str) -> None:
    r = session.put(
        f"{API}/orgs/{org}/memberships/{username}",
        headers=gh_headers(token),
        json={"role": "member"},
    )
    if r.status_code not in (200, 201):
        raise RuntimeError(f"invite_to_org {r.status_code}: {r.text[:200]}")


# ---------------------------------------------------------------------------
# DB reads/writes.
# ---------------------------------------------------------------------------
def fetch_section(conn, section_id: str) -> dict | None:
    from sqlalchemy import text

    row = conn.execute(
        text(
            "select s.id, s.instructor_id, i.github_org "
            "from sections s left join instructors i on i.id = s.instructor_id "
            "where s.id = :id"
        ),
        {"id": section_id},
    ).first()
    if row is None:
        return None
    return {"id": row.id, "instructor_id": row.instructor_id, "github_org": row.github_org}


def fetch_prefix(conn, section_id: str, week: int) -> str | None:
    """hw_weeks.repo_prefix, or None when the week has no row yet."""
    from sqlalchemy import text

    row = conn.execute(
        text(
            "select repo_prefix from hw_weeks "
            "where section_id = :s and quiz_number = :q"
        ),
        {"s": section_id, "q": week},
    ).first()
    return None if row is None else row.repo_prefix


def fetch_students(conn, section_id: str) -> list[dict]:
    from sqlalchemy import text

    return [
        {"id": str(r.id), "name": r.name, "email": r.email, "github": r.github_username}
        for r in conn.execute(
            text(
                "select id, name, email, github_username from students "
                "where section_id = :s and preview_owner is null order by name"
            ),
            {"s": section_id},
        )
    ]


def fetch_repo_row(conn, student_id: str, kind: str) -> dict | None:
    from sqlalchemy import text

    row = conn.execute(
        text(
            "select status, repo_full_name, repo_url from cw_repos "
            "where student_id = :sid and kind = :kind"
        ),
        {"sid": student_id, "kind": kind},
    ).first()
    if row is None:
        return None
    return {"status": row.status, "repo_full_name": row.repo_full_name, "repo_url": row.repo_url}


def upsert_repo_row(conn, row: dict) -> None:
    from sqlalchemy import text

    conn.execute(
        text(
            "insert into cw_repos (student_id, kind, repo_full_name, repo_url, "
            "github_username, org, status, error) "
            "values (:student_id, :kind, :repo_full_name, :repo_url, "
            ":github_username, :org, :status, :error) "
            "on conflict (student_id, kind) do update set "
            "repo_full_name = excluded.repo_full_name, "
            "repo_url = excluded.repo_url, "
            "github_username = excluded.github_username, "
            "org = excluded.org, status = excluded.status, "
            "error = excluded.error, updated_at = now()"
        ),
        row,
    )


# ---------------------------------------------------------------------------
# Main sweep.
# ---------------------------------------------------------------------------
def main() -> None:
    ap = argparse.ArgumentParser(
        description=(
            "Provision one homework week's per-student repos for a section "
            "(offline twin of the admin 'Provision week NN' button; writes the "
            "same cw_repos rows)."
        )
    )
    ap.add_argument("--section", required=True, help="Section id (e.g. mon_wed, ya_a).")
    ap.add_argument("--week", required=True, type=int, help="Homework week = quiz number (1..13).")
    ap.add_argument(
        "--template",
        required=True,
        metavar="ORG/REPO",
        help="Template repository to generate from (must be a GitHub template repo).",
    )
    ap.add_argument(
        "--dry-run",
        action="store_true",
        help="Print the per-student plan; NO GitHub calls, NO DB writes.",
    )
    args = ap.parse_args()

    if not 1 <= args.week <= 13:
        raise SystemExit("--week must be 1..13")
    if "/" not in args.template:
        raise SystemExit("--template must be ORG/REPO")
    tpl_owner, tpl_repo = args.template.split("/", 1)

    token = os.environ.get("GITHUB_PROVISION_TOKEN") or os.environ.get("GITHUB_PAT")
    if not args.dry_run and not token:
        raise SystemExit(
            "GITHUB_PROVISION_TOKEN (or GITHUB_PAT) is not set — required for a real run "
            "(--dry-run works without it)."
        )

    from db import get_engine

    engine = get_engine()
    with engine.connect() as conn:
        section = fetch_section(conn, args.section)
        if section is None:
            raise SystemExit(f"unknown section '{args.section}'")
        if section["instructor_id"] is None:
            raise SystemExit(
                f"section '{args.section}' has no instructor — "
                "no org to provision into; nothing to do."
            )
        org = section["github_org"] or os.environ.get("GITHUB_REPO_OWNER") or "USC-DSO-576-PS"

        prefix = fetch_prefix(conn, args.section, args.week)
        if prefix is None:
            prefix = default_prefix(args.week)
            print(f"note: no hw_weeks row for week {args.week} — using default prefix '{prefix}'")

        students = fetch_students(conn, args.section)
        existing = {
            s["id"]: fetch_repo_row(conn, s["id"], prefix) for s in students
        }

    print(
        f"section {args.section} · week {args.week} · prefix '{prefix}' · org {org} · "
        f"template {args.template} · {len(students)} student(s)"
        + (" · DRY-RUN" if args.dry_run else "")
    )

    session = None
    if not args.dry_run:
        import requests

        session = requests.Session()

    counts = {"invited": 0, "skipped": 0, "error": 0}
    for s in students:
        label = f"{s['name']} <{s['email'] or 'no email'}>"

        if not s["email"]:
            counts["error"] += 1
            print(f"  ERROR    {label} — not provisionable (no email → no repo name)")
            continue
        if not s["github"]:
            counts["error"] += 1
            print(f"  ERROR    {label} — no GitHub username on the roster")
            continue

        repo = f"{prefix}-{usc_id(s['email'])}"
        full = f"{org}/{repo}"
        url = f"https://github.com/{full}"

        row = existing.get(s["id"])
        if row and row["status"] == "invited":
            counts["skipped"] += 1
            print(f"  skipped  {label} — already provisioned ({row['repo_full_name']})")
            continue

        if args.dry_run:
            counts["invited"] += 1
            retry = " (retry of an error row)" if row else ""
            print(f"  would    {label} — create {full} + invite {s['github']}{retry}")
            continue

        base = {
            "student_id": s["id"],
            "kind": prefix,
            "repo_full_name": full,
            "repo_url": url,
            "github_username": s["github"],
            "org": org,
        }
        try:
            if not repo_exists(session, token, org, repo):
                create_from_template(
                    session, token, tpl_owner, tpl_repo, org, repo,
                    f"DSO-576 {prefix} repo for {s['name']}",
                )
            invite_collaborator(session, token, org, repo, s["github"])
            try:  # org membership is best-effort, same as the app
                invite_to_org(session, token, org, s["github"])
            except RuntimeError as e:
                print(f"  note     {label} — org invite failed ({e}); repo access is granted")
            with engine.begin() as wconn:
                upsert_repo_row(wconn, {**base, "status": "invited", "error": None})
            counts["invited"] += 1
            print(f"  invited  {label} — {full}")
        except RuntimeError as e:
            with engine.begin() as wconn:
                upsert_repo_row(wconn, {**base, "status": "error", "error": str(e)[:500]})
            counts["error"] += 1
            print(f"  ERROR    {label} — {e}")

    verb = "planned" if args.dry_run else "done"
    print(
        f"{verb}: {counts['invited']} invited · {counts['skipped']} skipped · "
        f"{counts['error']} errors (of {len(students)})"
    )
    if counts["error"] and not args.dry_run:
        sys.exit(1)


if __name__ == "__main__":
    main()
