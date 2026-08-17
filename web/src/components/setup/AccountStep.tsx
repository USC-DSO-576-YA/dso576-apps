"use client";

import SignInCard from "@/components/shared/SignInCard";
import { useAccountAuth } from "@/components/shared/useAccountAuth";
import { CODE_EMAIL_SUBJECT } from "@/content/site";

// The account widget inside setup Stage 8 ("Sign in & find your course
// material"). FERPA plan §4.2, amended by Peng 2026-07-27 (public setup) and
// 2026-08-17 (handle visible): /setup is FULLY PUBLIC and code-optional.
// Sign-in here is OPTIONAL and confirms the session — showing the HANDLE, so a
// student can see WHICH account they just signed into. The access code is never
// shown (it stays in their USC email).
//
// This widget no longer renders any clone command: the setup TEST repo is
// cloned back in Stage 6, and real per-week COURSE repos live on the HW page
// (never here). The surrounding step supplies the "your home base is the HW
// page" pointer.

export function AccountStep({ onAuthChange }: { onAuthChange?: () => void }) {
  const auth = useAccountAuth();
  const signedIn = !auth.loading && !auth.signedOut && auth.identity !== null;

  if (auth.loading) {
    return <div className="account note">Checking your account…</div>;
  }

  return (
    <div className="account">
      {signedIn ? (
        <div className="account-saved">
          <p className="account-linked">
            <b>Signed in ✓</b>
            {auth.identity ? (
              <>
                {" · "}
                <span className="account-handle">{auth.identity.handle}</span>
              </>
            ) : null}
            {auth.sectionLabel ? ` · ${auth.sectionLabel}` : ""}
          </p>
          <p className="note">
            You&rsquo;re all set — your quiz and in-class work will save to that
            handle (your name in this app). Your access code isn&rsquo;t shown
            here; it stays in your USC email (subject &ldquo;DSO-576 access
            code&rdquo;) for next time.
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
            &ldquo;{CODE_EMAIL_SUBJECT}&rdquo;) before the term — you&rsquo;ve already
            finished setup without one. You only need the code later, for the
            practice quiz and in-class work.
          </p>
        </div>
      )}
    </div>
  );
}
