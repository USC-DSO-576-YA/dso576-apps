# ChatGPT Edu not yet enabled for new students: the verification-code stop sign (2026-08-18)

Discovered live during the first setup orientation. USC has not yet enabled
ChatGPT Edu for most NEW students — the exception is progressive-degree
students who were USC undergrads last year. Only the university can enable an
account; there is no student- or instructor-side fix.

The tell is the sign-in flow itself. Enabled: entering the USC email at
chatgpt.com routes to USC single sign-on (the same login as MyUSC). Not
enabled: ChatGPT does not recognize the address and asks for an emailed
verification code — the start of creating a brand-new PERSONAL account on the
USC email. Peng's instruction is a hard stop: don't enter the code, don't
create the account, wait for USC.

Why the stop matters: the account that prompt creates is an ordinary personal
account sitting on the USC email — not the Edu account. Chapter 4's note that
signing UP with the USC email is "harmless and fixable" remains true in its
context (the irreversible part there is the SheerID verification), but a
USC-email personal account is a mess nobody needs, created at the exact moment
a student believes they are fixing something.

Changes:
- New help entry `chatgpt-edu-not-enabled` (install group), placed above
  `codex-edu-not-enabled`, carrying the tell and the stop.
- `codex-edu-not-enabled` now opens by routing the verification-code case to
  the new entry — its Thinking-mode diagnostic assumes the USC sign-in works,
  which is no longer a safe assumption for a new student.
- Setup `signin-ai` step (ch. 6): a note with the tell + stop, telling the
  student to tick the step and move on; its helpLink now points at the new
  entry (which links onward to the Codex-feature one).
- Setup `two-accounts` step (ch. 4): "nothing to create" now carries the
  caveat and a helpLink — that step names the Edu account and was the other
  place a student would go poke at it today.
