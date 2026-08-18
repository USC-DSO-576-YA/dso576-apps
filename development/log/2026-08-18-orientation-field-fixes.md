# Field fixes from the first setup orientation (2026-08-18, after class)

Four things the room taught us, folded back into the guide:

1. **Mac "command not found" has a second cause.** Besides the stale-window
   PATH problem, some installers hit "Permission denied" writing to
   ~/.zprofile / ~/.zshrc (a root-owned profile from an old sudo), so the
   tool never gets hooked up and no number of fresh windows helps. The
   command-not-found entry now says: scroll back in the install output; if
   you see Permission denied near your shell profile, `sudo chown` the files
   back to yourself, re-run the installer, THEN open a fresh terminal.

2. **Windows antivirus: temporary disable is now the primary fix.** The
   two-step download-and-inspect route stays as the alternative, but what
   actually worked in class was: turn off Real-Time Scanning (McAfee) /
   Real-time protection (Windows Security) — firewall too if needed — run
   the same install line, turn everything back on. The entry now leads with
   that, with the switch-it-back-on instruction kept loud.

3. **GitHub Education documents: enrollment letter and I-20.** Field data
   replaces the "schedule is easiest" guess: the enrollment letter worked
   for most, the I-20 for international students. Both the ch.4 fallback
   step and the education-pending entry now say so — plus a firmer "it is
   fine to shelve this": nothing in the first few weeks needs it, Codex on
   the personal account covers the interim, and the $100 credits are the
   bigger win of the two offers anyway.

4. **The $100 claim: the two-browser recipe.** Students who hit errors or
   loops on the claim page succeeded by creating the personal account
   normally, then running the claim + USC verification from a DIFFERENT
   browser or an incognito window signed in to that same personal account —
   stale USC SSO sessions in the everyday browser interfere. Added as
   didntWork on the "Claim the $100" step, preserving the invariant that
   the personal account is the one signed in when verifying.

## Addendum 2 (Peng, post-session)

The antivirus entry's two-step download-and-inspect route did nothing in the
field — removed entirely. The entry is now: turn off the blocker, install,
turn it back on; and for the HOW, a copyable `codex "..."` line so Codex —
once installed — identifies whichever antivirus/firewall the laptop actually
runs and gives per-product steps. Escalation for still-blocked machines
points at the school-managed-laptop entry.

Also in addendum 2: the Edu entry now covers the student who already DELETED
a USC-email account — email the instructor (reply to the access-code email;
subject via CODE_EMAIL_SUBJECT), instructor contacts USC ITS on their behalf,
recovery may take ~a month, personal account carries them meanwhile.

## Addendum 3 (Peng, post-session)

- **Codex sign-in order flipped: personal account FIRST.** The signin-ai step
  told students to use the USC login — which most of them don't have working
  yet. Body/note/explain rewritten: sign in with the personal account (Codex
  comes with a free account); the USC Edu account is the SECOND source of
  usage once switched on; over the semester students bounce between the two
  by whichever has usage left. Same flip in ch.4's intro + two-accounts item,
  the codex-limits entry, and the Edu entry's closer.
- **GitHub Education docs, refined:** the enrollment letter works for
  international students too; the I-20 is the fallback if the letter is
  rejected — not the international default.
- **Free ChatGPT alone carries the first few weeks** — Codex is included in
  free accounts and early course usage is light; said explicitly in the
  education-pending closer so a student with neither offer stops worrying.
