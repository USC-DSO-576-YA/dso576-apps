---
name: no-identities-anonymous-accounts
description: This repo handles ONLY anonymous handle+code pairs — no rosters, names, emails or GitHub usernames; provision_codes.py is the one minter, and the Fall 2026 pack is live
metadata:
  type: project
---

# No identities in this repo (2026-08-17, Peng)

**The rule.** `dso576-apps` handles anonymous accounts and nothing else: an
account is a public handle (`S-` + 6) plus a secret 12-char code. **Never add
code, data, or a script here that reads or writes a student name, email, or
GitHub username.** Who holds which pair is decided by Peng, outside the repo,
on USC systems.

Instructor identities are the one exception and stay: `data/instructors.json`
(name, email, github_org for `ps`/`ya`) — course staff, public on the syllabus.

**What was deleted for breaking the rule** (git history has them):

- `mint_accounts.py` + `test_mint_accounts.py` — the roster desk (roster CSV of
  names/emails, the name↔handle mapping file, mail-merge output, name-bearing
  lookup sheets, `--sync` reconciliation, `--rebuild`).
- `github_invites.py` + `test_github_invites.py` — read GitHub usernames and
  emails out of the Qualtrics survey export. **Replacement: a `gh` CLI
  copy/paste block in `docs/OPERATIONS.md` §9** that Peng edits and runs
  himself (usernames pasted inline, never a file in the repo).
- `enrich_mcq_explanations.py` + its test — dead against the parts schema
  (unrelated to identity; cleaned in the same pass).

**`provision_codes.py` is THE account minter.** Dry-run by default; `--apply`
mints N anonymous pairs per section and writes one gitignored CSV
(`scripts/codes-<today>.csv`), grouped by section and shuffled within each.
Add-only, never overwrites an existing code file, writes the CSV inside the DB
transaction. Its minting primitives (`assign_handles`, `insert_account`,
`mint_code`, `fetch_db_handles`) were inlined from the deleted roster desk — it
stands alone now.

**FALL 2026 IS PROVISIONED AND LIVE.** 325 accounts — 65 × 5 real sections —
minted 2026-08-17 into `scripts/codes-2026-08-17.csv` (gitignored, on the
laptop). **That file is the term's official pack**; every handle/code in it is
live in prod. Peng emails each student their handle + code himself. Do not
re-provision or prune those accounts without asking him.

Consequences that bite if forgotten:

- There is no roster reconciliation any more. Churn = top-up run (new `--out`
  file), section move in the admin Accounts tab, prune never-signed-in rows
  after the add/drop deadline (`docs/OPERATIONS.md` §4.3).
- Catastrophic DB loss cannot restore handles — a rebuild is a fresh pack with
  new handles for everyone, so keep the weekly `export_accounts.py` glean.
- Grading attribution (participation 10% + practice quiz 8%) depends entirely
  on Peng's own delivery record. The repo cannot help.

See also [[handle-is-student-visible]].
