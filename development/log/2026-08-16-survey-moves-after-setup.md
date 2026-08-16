# 2026-08-16 — Pre-Course Survey moves to the end of the pathway

Peng: the survey should come **after the setup work, before "Sign in & find
your course material."** It was chapter 4 (right after the GitHub account);
it is now **chapter 8 of 9**, between "Check everything works" and the
sign-in finish line.

New order: Start here → Meet your computer → Create GitHub → Claim AI benefits
→ Install core software → Set up Python/AI → Check everything works →
**Pre-Course Survey** → Sign in & find course material.

## Why the old rationale no longer applies

It sat early so the GitHub username would be "fresh" and so it wouldn't be
forgotten at the end. In its new home the student has already run
`gh auth login`, so the username is *recoverable* rather than merely
memorable — the note now says: not sure what you picked? `gh auth status`
prints it. That is strictly better than relying on memory.

**The tradeoff, stated plainly:** a student who stalls mid-install now never
reaches the survey, where before they'd have submitted it in the first ten
minutes. The survey drives team formation and the org invites, so it is the
one step whose completion matters off-app. The `/hw` pre-flip note and the
week-3 chase (OPERATIONS §9) are what cover that; worth watching the response
rate in week 1.

## Reordering caught four copy bugs

Chapter adjacency was load-bearing in more places than the survey itself:

1. Chapter 3's username note said the username was needed "in the very next
   chapter." Now it points at "the Pre-Course Survey at the end of this guide."
2. Chapter 3's verify note had been softened to "a later chapter walks you
   through" GitHub Education *because* the survey had taken slot 4. With the
   survey gone, GitHub Education is genuinely next again — restored.
3. Chapter 7's intro promised "When it all passes, you're ready" — a false
   finish line with two chapters still to go. Now "the last install step",
   and its closing step says "Two short chapters left."
4. `/help` cited "Setup Stage 3" for the Codex-credits chapter. That was
   already wrong before today and would have gone wrong again. All chapter
   references in content are now **by name, not number** — same for the
   internal comments in `stages.ts` / `site.ts`.

## Flow pass (Peng: "optimize for best flow, all of it")

Read the whole pathway in Chrome, both modes. Two redundancies fixed in the
survey chapter, which had been written when it lived elsewhere:

- The body opened by restating the intro nearly verbatim, with "~5 minutes"
  twice in two lines. The transition is already carried by chapter 7's closing
  step, so the body now starts on content.
- The step title "Complete the Pre-Course Survey" echoed the chapter title
  "Answer the Pre-Course Survey" — glaring when the chapter has exactly one
  step. Now "Submit it — with your exact GitHub username", which front-loads
  the thing that actually matters.

## Test gap closed

The build broke on an unescaped quote in `help.ts` that `npm test` did not
catch — **`help.ts` had no test at all.** Added `help.test.ts`: it imports the
module (which is most of the value), checks id/title/symptom/fix shape and id
uniqueness, asserts the survey entry says Qualtrics and not Brightspace, and
**fails any entry that cites a setup chapter by number**. The survey moved
twice in three days; a numbered pointer went stale both times.

Also added a `stages.test.ts` guard that stage `num` fields are exactly
1..N in render order — a reorder that forgets to renumber is now a test
failure, not a visual one.

## Verified

- `npm test` 938 passed / 1 skipped (93 files) + the new help tests.
  `npm run build` green.
- Chrome, dev server: read the FULL pathway top to bottom in condensed mode
  (`/setup/mac`) and walked `/setup/linux` in step-by-step mode with progress
  seeded — chapter 7 → 8 → 9 transitions, the gated "Next: Sign in & find your
  course material →" button, chapter 9 unlocking, and the completion card all
  render correctly. Screenshots reviewed.
- Production deploy verified by fetching the built chunk (see below).
