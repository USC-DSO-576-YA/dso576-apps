# SignInCard error copy: server outages and pasted email lines (2026-08-18)

Two defects in `web/src/components/shared/SignInCard.tsx`, found by inspection
ahead of 250 students using this exact component live for the term.

## Defect 1: a server outage read as "your code is wrong"

`submit`'s post-fetch branch special-cased only `rate_limited` and let
everything else — including a 500 from `guard()`'s catch-all
(`web/src/lib/http.ts`) — fall through to `UNKNOWN_CODE_MESSAGE` ("That code
wasn't recognized..."). A student with a perfectly valid code, hitting an
outage, would be told their code was wrong and sent to re-check their email or
open the "lost your code?" panel — the wrong remedy for the actual problem.
With 250 students signing in around the same time at the start of a session,
an outage would have looked identical to a mass code failure, and every
support message would have pointed the wrong direction.

Fix: added a branch before the fall-through — `r.status >= 500` OR
`d.error === "server_error"` now shows a new `SERVER_ERROR_MESSAGE`
("Something went wrong on our end — this isn't your code. Wait a few seconds
and try again."), placed after the existing `rate_limited` branch and before
the uniform-`bad_code` fall-through. The 401/`bad_code` path is untouched —
the uniform answer for wrong-shape/handle/unknown-code is deliberate
enumeration resistance (`route.ts` comment) and stays uniform.

## Defect 2: pasting the whole email line silently truncated, then misdirected

The input had `maxLength={20}`. The access-code email line reads something
like "Access code: ABCD-EFGH-JKMN" (28 characters) — a student pasting that
whole line got silently cut to 20 characters with no indication anything was
truncated. Worse, the truncated text (letters from "Access code" mixed with
part of the real code) usually still contained a character outside the
30-symbol alphabet, so `classifyIdentifierInput` returned `invalid_chars` and
the student saw "codes never contain 0, O, 1, I, L or U — check for a
misread" — sent hunting for a misread character in a code that was never
theirs to misread; the actual problem (pasted the whole line) was never named.

Fix, two parts:
- `maxLength` raised from `20` to `64` so a realistic paste is never silently
  cut.
- In `submit`, before the `invalid_chars` branch (and after the `handle`
  branch), added a check: normalize `codeInput` the same way the classifier
  does (`raw.trim().toUpperCase().replace(SEPARATORS, "")`, importing
  `SEPARATORS` and `CODE_LENGTH` from `@/lib/core/identifier`) and, if the
  stripped length exceeds `CODE_LENGTH + 4` (17+), show a new
  `PASTED_EXTRA_TEXT_MESSAGE` ("That looks like more than just the code —
  paste only the 12-character code itself, not the words around it.") instead
  of running the invalid-chars/wrong-shape checks. A 12-char code (with or
  without separators) normalizes to exactly 12 and is unaffected; the
  threshold of 17 leaves room for a one- or two-character typo without
  misclassifying it as "pasted extra text". This only changes which error
  message is shown — no previously-accepted input is now rejected, and no
  previously-rejected input is now accepted.

`web/src/content/help.ts`'s `access-code-rejected` FAQ entry got the same
guidance appended as one sentence ("Paste only the 12-character code itself,
not the rest of the line from the email."), so the in-app help matches the
live sign-in copy.

## Tests

Added to `web/src/components/shared/SignInCard.test.tsx`:
- 500 `{error:"server_error"}` shows the new server-error copy and not
  "wasn't recognized".
- 401 `{error:"bad_code"}` still shows "wasn't recognized" (pins the
  enumeration-resistance behavior so it can't regress alongside this change).
- Pasting `Access code: ABCD-EFGH-JKMN` shows the "more than just the code"
  copy, not the bad-chars copy, and never calls `fetch`.
- A normal valid 12-char code (with separators) still submits and calls
  `onSignedIn` (regression guard on the success path).

## Verified

`cd web && npm test` — 1068 passed, 2 skipped (baseline 1064 passed + 4 new).
`cd web && npm run build` — green.
