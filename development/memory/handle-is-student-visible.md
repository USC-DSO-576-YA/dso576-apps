---
name: handle-is-student-visible
description: The handle IS shown to students (top-bar menu, /me, setup) as of 2026-08-17 — supersedes the 2026-07-27 hide; the access code is still never rendered
metadata:
  type: project
---

# The handle is student-visible (2026-08-17, Peng)

**Supersedes the 2026-07-27 decision** (`development/log/2026-07-27-ferpa-deident-cutover.md`
§3) that students see NEITHER identifier. They now see their handle; the
**access code is still never rendered on any student surface** — admin
`CodeCell` masked Reveal only.

Why it changed: Peng emails every student their handle *and* their code, so the
handle is a name they already know. Hiding it left them unable to say which
account they were in, or to identify themselves when emailing for help — the
natural fallback was emailing their *code*.

Where it renders (all three added in one change):

- **Top bar** — inside the OPENED "Logged in" menu ("Signed in as" + handle +
  section). The CLOSED bar still says only "Logged in", so a shoulder-surfer or
  a shared screen sees nothing. Tested in `TopBar.test.tsx`.
- **`/me`** — the account card leads with "Your handle", then the
  where-your-code-lives reminder (`MePage.tsx` `AccountCard`).
- **`/setup`** — the signed-in pill and the Stage 9 account widget both show
  "Signed in · S-XXXXXX · section".

Framing used in student copy (`help.ts`, `glossary.ts`, `FreeTextNotice`): the
handle is **your name in this app** — work saves under it, the instructor grades
by it, quote it when you email. The code is the password, and you never type the
handle to sign in. **Login stays code-only** — Peng considered handle+code
username/password and it was rejected: the handle is not a secret, so it adds no
real security, and a second required field doubles the failure surface at week-1
sign-in, which is the support bottleneck. The uniform `bad_code` answer
(enumeration resistance) also depends on there being one field.

The projector view (`/admin/projector`) is and stays handle-free — anonymous
tallies only.

See also [[no-identities-anonymous-accounts]].
