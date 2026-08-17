# 2026-08-17 — roster-free card packs: 65 access codes per section

## What Peng asked

"Provision 65 access codes for each of the five sections, put them in a CSV in
the repo, sync with the database. Codes random and in random order."

## What shipped

`scripts/provision_codes.py` — the roster-free half of the account desk. Where
`mint_accounts.py` mints one account per known person (roster + OneDrive
mapping), this mints a POOL of **unassigned** accounts per section: handle +
code attached to nobody, so cards can be handed out at lecture 1 with no roster
and no record of who took which card. A provisioned account is an ordinary
account (`accounts` + `access_codes` rows); it becomes "someone's" the moment
its card is claimed.

Design points:

- **Dry run by default**, `--apply` executes; `--count` (default 65),
  `--sections` (default: every `is_real` section in `data/sections.json`),
  `--out`, `--force` (the 200/section ceiling).
- **Add-only.** Re-running tops a section up; the plan prints existing counts.
  Nothing is ever deleted or replaced.
- **Never overwrite a code file.** The CSV is the only offline record of a pack
  (a lost code is otherwise recoverable one at a time via the admin Reveal), so
  an existing `--out` is a hard refusal — checked both up front and in
  `write_codes_csv`.
- **CSV written INSIDE the DB transaction** (the `mint_accounts` pattern): a
  failed write rolls the accounts back, so a minted code never exists without a
  record of it.
- **Shuffle** with `secrets.SystemRandom` within each section block — the pack
  carries no mint order, and a re-run cannot reproduce a previous ordering.
- The minting SQL keeps ONE source of truth: `_insert_account`, `_mint_code`,
  `assign_handles`, `fetch_db_handles` are imported from `mint_accounts.py`.
  `fetch_db_handles` filters preview rows, so the reserved preview handles are
  seeded into the `taken` set explicitly (test covers it).

Tests: `scripts/test_provision_codes.py` (13 cases — section selection, add-only
plan, row shaping + shuffle, code formatting, the never-overwrite guard, CSV
round trip, and the DB apply against `test_mint_accounts._FakeConn`: one account
+ one code each, unique handles/codes, reserved + existing handles avoided).
Full suite 229 passed, `ruff check .` clean.

## The run (live prod DB)

```
uv run provision_codes.py --count 65            # dry run
uv run provision_codes.py --count 65 --apply
```

325 accounts across the five real sections (65 each: mon_wed 16314, tue_thu
16313, ya_a 16315, ya_b 16316, ya_c 16317) → `scripts/codes-2026-08-17.csv`
(gitignored by the pre-existing `**/scripts/codes*.csv` rule — live credentials,
never committed). Verified: CSV↔DB set equality on (handle, code, section),
325 unique handles and codes, 327 accounts total (325 + the 2 preview rows),
`check_deident.py` and `check_rls.py` both pass.

End-to-end: provisioned one throwaway 66th code in `ya_c`, POSTed it to
`https://dso576.vercel.app/api/auth/login` — 200 with the right handle/section
and `first_login_on` stamped, dashed display form accepted; an unknown code
returned 401 `bad_code`. Probe account deleted (code cascaded), scratch files
shredded; the pack is back to exactly 65 per section.

## Consequences (documented in OPERATIONS.md §4 + §4.6)

- The two account-desk modes are **mutually exclusive**: `mint_accounts.py
  --sync` hard-stops on every account with no mapping row, so a card-pack term
  cannot be reconciled against a roster afterwards.
- **No week-1 chase**: "Never signed in" now means "card unclaimed", not
  "delivery failed".
- **Ghost accounts**: unclaimed accounts look like zero-participation students
  in `export_accounts.py` and the Accounts tab. §4.6 documents the post-add/drop
  prune (`first_login_on is null and preview_owner is null`, check-then-delete).
- No recovery path for a lost card (no mapping to chase); the fix is a new card
  and an abandoned account.

Docs touched: `docs/OPERATIONS.md` (§4 mode-comparison table, new §4.6, §5
checklist clarifier), `docs/OVERVIEW.md` (routing rows), `scripts/README.md`
(table row + test line + prod-write warning), `CLAUDE.md` (repo map).
