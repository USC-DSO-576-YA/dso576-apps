"use client";

import { CommandBlock } from "@/components/setup/CommandBlock";
import SignInCard from "@/components/shared/SignInCard";
import { useAccountAuth } from "@/components/shared/useAccountAuth";
import { REPO_CLONE, REPO_FOLDER } from "@/content/site";

// The account step inside the setup pathway (FERPA plan §4.2, amended by Peng
// 2026-07-27: /setup is FULLY PUBLIC and code-optional). /setup NO LONGER
// creates accounts or provisions per-student repos — the app is pseudonymous
// and pre-assigned, and students clone a SHARED, week-1 PUBLIC course repo.
//
// Sign-in here is OPTIONAL: the clone command (the public course repo) shows to
// EVERYONE so a student can finish setup before their access code arrives by USC
// email. Signing in is offered ("Have your code? Sign in now") and, once done,
// just confirms the session — the app NEVER displays the handle or the access
// code to a student (Peng, 2026-07-27); the code stays in their USC email.

export function AccountStep({ onAuthChange }: { onAuthChange?: () => void }) {
  const auth = useAccountAuth();
  const signedIn = !auth.loading && !auth.signedOut && auth.identity !== null;

  // ---- render ---------------------------------------------------------------

  if (auth.loading) {
    return <div className="account note">Checking your account…</div>;
  }

  const clone = `mkdir -p dso576 && cd dso576\ngit clone ${REPO_CLONE}\ncd ${REPO_FOLDER}\nuv sync`;

  return (
    <div className="account">
      {signedIn ? (
        <div className="account-saved">
          <p className="account-linked">
            <b>Signed in ✓</b>
            {auth.sectionLabel ? ` · ${auth.sectionLabel}` : ""}
          </p>
          <p className="note">
            You&rsquo;re all set — your quiz and in-class work will save to your
            account. Your access code isn&rsquo;t shown here; it stays in your USC
            email (subject &ldquo;DSO-576 access code&rdquo;) for next time.
          </p>
        </div>
      ) : (
        <div className="account-optional">
          <p className="lead2">
            <b>Have your access code?</b> Sign in now to save your quiz and in-class
            work — accounts are set up for you, so there&rsquo;s nothing to create.
          </p>
          <SignInCard
            onSignedIn={() => {
              onAuthChange?.();
              void auth.retry();
            }}
          />
          <p className="note">
            <b>No code yet? That&rsquo;s fine.</b> Codes arrive by USC email (subject
            &ldquo;DSO-576 access code&rdquo;) before the term — you can finish setup
            and clone this week&rsquo;s project below without one. You only need the
            code later, for the practice quiz and in-class work.
          </p>
        </div>
      )}

      {/* The clone command shows to EVERYONE — this week's repo is public, so
          setup works with or without a code. */}
      <div className="account-clone">
        <p className="lead2">
          Make a <code>dso576</code> folder — your home for every week&apos;s repo — clone this
          week&apos;s project into it, and install every Python package the course uses:
        </p>
        <CommandBlock cmd={{ code: clone }} />
      </div>
    </div>
  );
}
