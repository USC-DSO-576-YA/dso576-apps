# 2026-08-14 — Pre-Course Survey moves to USC Qualtrics

The Pre-Course Survey is no longer a Brightspace item. It is a USC Qualtrics
form, and the setup guide now **deep-links the form itself** instead of pointing
at a Brightspace homepage the student then had to search.

Source of the change: `course_contents/AGENT_MEMORY.md` (the channel change was
chased through the course-content repo first; that note explicitly says the
`dso576-apps` side — the channel name and the one operational detail that
actually changes — is fixed *here*, never from that repo).

URL confirmed live before shipping: `GET` returns 200 and the page title is
"DSO-576 Pre-Course Survey (Fall 2026)".

## Why it is NOT a FERPA question

USC Qualtrics is a USC system, exactly as Brightspace is. The survey data still
never enters this app, and no identity column moves. The §1.2 determination and
the de-identification design are untouched — this is a channel change. Recorded
in `FERPA_DEIDENT_PLAN.md` §6 and the data-location table.

## Placement (unchanged, now enforced)

The survey stays **chapter 4, immediately after "Create your GitHub account"** —
the survey's load-bearing field is the GitHub username the student just picked,
so it is asked for while it is fresh, and long before the week-3 org-invite
flip. That ordering was already true in code; it is now (a) explained in a
comment on the stage, (b) covered by a test, and (c) correct in `OVERVIEW.md`,
which still described the survey as the *last* required step.

## Changed

**App copy**
- `content/site.ts` — `BRIGHTSPACE_URL` → `PRE_COURSE_SURVEY_URL` (the form deep
  link). Flagged PER-TERM: reissuing the form means editing this one constant.
- `content/stages.ts` — stage 4 rewritten for Qualtrics; gained a `why` (so
  condensed mode is self-contained) and a `didntWork` (popup blocked / wrong
  username submitted). Stage 3's username note now says the *next* chapter needs
  the username, closing the handoff.
- `content/help.ts` — the survey article drops "on Brightspace" and now says
  where the link lives; the no-org-invite article names the Pre-Course Survey.

**Coherence bug found while reading (predates this change)**
- Stage 3's verify note claimed "the next chapter walks you through" GitHub
  Education. It hasn't since the survey moved earlier — GitHub Education is
  chapter 5. Reworded to "a later chapter", with a test pinning it.

**Stale comments** (`/me` area, 5 files) said the profile survey "moved to
Brightspace". Now "the out-of-app Pre-Course Survey".

**Ops — the one detail that genuinely changes**
- `OPERATIONS.md` §4.5 + §9, `FERPA_DEIDENT_PLAN.md` §2.3/§6: Brightspace had a
  non-completion view (who *owes* a response); Qualtrics reports *responses*
  only. The non-submitter chase is therefore now "export responses, subtract
  from the enrolled roster" — which **requires the form to ask for USC email/ID
  as a required question**. Called out as a pre-term check.
- `scripts/github_invites.py`: a Qualtrics CSV export breaks the old parser two
  ways. (1) Headers are the *question text* ("What is your GitHub username?"),
  which no exact header match hits — added a narrow substring fallback that runs
  only after every exact match misses (short tokens like `gh`/`handle` are
  deliberately excluded; `gh` is inside "through"). (2) The export carries two
  metadata rows above the responses, which would parse as bogus students — added
  `strip_export_preamble`, which finds the self-identifying `{"ImportId": ...}`
  row and drops it plus everything above it. A plain CSV passes through
  untouched. Three tests added.

## Verified

- `npm test` 935 passed / 1 skipped, 93 files. `npm run build` green.
- `uv run pytest test_github_invites.py` 8 passed.
- Chrome, dev server: `/setup/mac` walk mode and `/setup/windows` condensed
  mode both render chapter 4 correctly (screenshots reviewed) — chapter sits
  directly under "Create your GitHub account", button reads "Open the
  Pre-Course Survey", note and "Didn't work?" render in the standard blocks.
  `/help` shows the retitled article.
- **Not verified: true mobile viewport.** `resize_window` reported success but
  the window manager on this Linux box kept the window at 2560px, so no real
  narrow-viewport screenshot was taken. Risk is low — this change adds no new
  layout (it reuses `.step2`/`.note`/`.trouble`/`.btn-primary`, all already
  responsive) and renders no long unbreakable string; the URL appears only as a
  button label. Worth an eyeball on a phone before the term opens.

## Follow-up for Peng

- Confirm the Qualtrics form asks for **USC email or ID as a required
  question**. Without it an anonymous-link form gives no identity to subtract,
  and the week-3 non-submitter chase has nothing to work from.
