# 2026-08-17 — the handle goes student-visible, and identities leave the repo

Second change of the day (the first minted the pack — see
`2026-08-17-provision-card-packs.md`). Peng's decisions, in order:

1. Keep the 325 provisioned handle+code pairs; **he emails each student both**
   from his own roster, outside the repo. The pack is this term's official
   accounts.
2. Show the handle to students — on `/me` and in the top-bar "Logged in" banner,
   so they can confirm which account they are in.
3. Make the codebase consistent with that way of operating.
4. **No real identities anywhere in this repo** — delete the scripts that
   handle them.
5. Reframe the Pre-Course Survey setup chapter: the survey opens with the course
   orientation, so it should not read as admin busywork.

## 1. The handle is student-visible (supersedes 2026-07-27 §3)

The 2026-07-27 cutover hid BOTH identifiers from students. That made sense when
only the instructor knew the handle; it stopped making sense once the handle is
emailed to the student. The **access code is still never rendered** on any
student surface.

- **`TopBar`** — the handle renders inside the OPENED menu ("Signed in as" +
  handle + section). The CLOSED bar still says only "Logged in": nothing for a
  shoulder-surfer or a shared screen. New `TopBar.test.tsx` (4 cases) pins
  exactly that split, plus "no code-shaped string, ever".
- **`/me` `AccountCard`** — leads with "Your handle", then the code reminder.
  Its test flipped from "shows NO identifiers" to "shows the handle" + "still
  shows no code".
- **`/setup`** — the signed-in pill (`Pathway`) and the Stage 9 account widget
  (`AccountStep`) both show `Signed in · S-XXXXXX · section`.
- Copy: `help.ts` ("How your account works" now explains the two parts and where
  to see the handle), `glossary.ts` (Handle/Access code entries), `identifier.ts`
  spec comment, `FreeTextNotice` (points at the "Logged in" menu).
- CSS: `.menu-handle*` in `chrome.css`, `.me-handle-*` in `me.css` — monospace,
  letter-spaced, so a handle reads aloud and transcribes cleanly.

**Login stays code-only.** Peng floated handle+code as username/password; it was
rejected on the merits: the handle is not a secret (it's in the same email), so
it adds no real security, while a second required field doubles the failure
surface at week-1 sign-in — the actual support bottleneck. The route's uniform
`bad_code` answer (enumeration resistance) also assumes one field.

## 2. Identities out of the repo

Deleted (git history keeps them), with Peng choosing each:

| Deleted | Why |
|---|---|
| `mint_accounts.py` + test | The roster desk: roster CSV of names/emails, the name↔handle mapping, mail-merge, name-bearing lookup sheets, `--sync`, `--rebuild`. The single biggest identity handler. |
| `github_invites.py` + test | Read GitHub usernames + emails from the Qualtrics export. |
| `enrich_mcq_explanations.py` + test | Dead against the parts schema (not identity — cleaned in the same pass). |

Kept, by Peng's call: `data/instructors.json` (staff names/emails — public on
the syllabus, and the admin console renders them).

**`provision_codes.py` is now THE minter and stands alone** — `assign_handles`,
`insert_account`, `mint_code`, `fetch_db_handles` were inlined from the deleted
desk (it had imported them), and the fake-connection harness moved into
`test_provision_codes.py`. Scripts: 196 passed, ruff clean.

**Org invites became a copy/paste `gh` block** (`OPERATIONS.md` §9) — Peng edits
`ORG` and a space-separated `USERS` list and runs it himself; plus a chase-list
block (pending invitations vs members). A GitHub username never enters the repo.

Doc sweep so a future agent isn't misled: `CLAUDE.md` (the contract now says NO
identity scripts, and that the handle is student-visible), `docs/OVERVIEW.md`,
`docs/OPERATIONS.md` (§4 rewritten end-to-end: provision → deliver outside the
repo → prune leftovers; §5, §6 "enrolment churn", §7 lost codes, §8, §9, §11,
§12 rebuild path, §13 close-out), `docs/ARCHITECTURE.md`, `docs/DATA_MODEL.md`,
`docs/ANALYTICS.md`, `docs/EXTENDING.md`, `scripts/README.md`, `db/schema.sql`
comments, and the `GITHUB_INVITE_TOKEN` row in the env table.

**Honest consequences, now documented in OPERATIONS:** no roster reconciliation
exists any more; catastrophic DB loss means a fresh pack with NEW handles (the
weekly glean is what preserves history); and grading attribution for the
in-app 18% (participation + practice quiz) rests entirely on Peng's own
delivery record, which the repo cannot help with.

## 3. Pre-Course Survey chapter reframed

Read the live Qualtrics form first. It opens with a genuine orientation — why an
agent isn't autocomplete or a chatbot, why you still learn Python when the agent
writes the code ("you cannot supervise a tool you do not understand"), the
Envision → Decompose → Validate → Refine loop, why the weekly quizzes are
closed-book while the project is fully AI-allowed, "no prior programming
experience is assumed", and the syllabus link.

So chapter 8 became **"Read what the course is about — and introduce yourself"**
(was "Answer the Pre-Course Survey"): the body sells the read first and treats
the questions as the short part, the intro promises "the clearest statement of
what you'll learn this semester", and the GitHub-username precision note moved
to the step note. The chapter-7 bridge line now points forward to it ("the next
one is the good part"). `help.ts`'s survey entry got the same reframe. A comment
in `stages.ts` records that this copy tracks the live survey text.

## Verification

- `npm test` 946 passed / 1 skipped, `npm run build` clean; scripts 196 passed,
  ruff clean; `check_deident.py` + `check_rls.py` pass.
- Deployed to prod (`dpl_JBbFFMotn61Kasp1ZcPM3Tii1yJ8`).
- Live browser check on `dso576.vercel.app`: signed in with a throwaway 66th
  code as a REAL student session (no preview banner) — `/me` showed
  "YOUR HANDLE / S-XYPFKX", the opened top-bar menu showed "SIGNED IN AS /
  S-XYPFKX / Peng — Mon/Wed 12:30pm / Sign out" with the closed bar still
  reading "Logged in", the setup pill showed `Signed in · S-XYPFKX · …`, and the
  reframed chapter 8 rendered correctly. Probe account deleted afterwards; the
  pack is back to exactly 65 per section (327 rows = 325 + 2 preview).
