"use client";

import { useState } from "react";
import { CommandBlock } from "@/components/setup/CommandBlock";
import SignInCard from "@/components/shared/SignInCard";
import { useAccountAuth } from "@/components/shared/useAccountAuth";
import { maskCode } from "@/lib/core/maskCode";
import { REPO_CLONE, REPO_FOLDER } from "@/content/site";

// The account step inside the setup pathway (FERPA de-identification plan §4.2).
// /setup NO LONGER creates accounts or provisions per-student repos — the app is
// pseudonymous and pre-assigned, and students clone a SHARED course repo. This
// step is a SIGN-IN: the student enters the access code from their USC email
// (the shared code-only SignInCard). Once signed in it shows where they stand
// (masked code with Reveal) and the clone command for the course project.

export function AccountStep({ onAuthChange }: { onAuthChange?: () => void }) {
  const auth = useAccountAuth();
  const signedIn = !auth.loading && !auth.signedOut && auth.identity !== null;

  // Returning students: masked code, revealed on click via /api/auth/my-code.
  const [revealedCode, setRevealedCode] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  async function copyText(text: string, done: (v: boolean) => void) {
    try {
      await navigator.clipboard.writeText(text);
      done(true);
      window.setTimeout(() => done(false), 1600);
    } catch {
      /* code is visible on screen anyway */
    }
  }

  async function toggleReveal() {
    if (revealedCode) {
      setRevealedCode(null);
      return;
    }
    try {
      const r = await fetch("/api/auth/my-code", { cache: "no-store" });
      if (!r.ok) return;
      const d = (await r.json()) as { code?: string | null };
      if (d.code) setRevealedCode(d.code);
    } catch {
      /* ignore */
    }
  }

  async function copyMyCode() {
    let c = revealedCode;
    if (!c) {
      try {
        const r = await fetch("/api/auth/my-code", { cache: "no-store" });
        if (r.ok) c = ((await r.json()) as { code?: string | null }).code ?? null;
      } catch {
        /* ignore */
      }
    }
    if (c) copyText(c, setCopiedCode);
  }

  // ---- render ---------------------------------------------------------------

  if (auth.loading) {
    return <div className="account note">Checking your account…</div>;
  }

  if (!signedIn) {
    return (
      <div className="account">
        <p className="lead2">
          Sign in with the code from your USC email (subject &ldquo;DSO-576
          access code&rdquo;) — accounts are set up for you, so there&rsquo;s
          nothing to create here.
        </p>
        <SignInCard
          onSignedIn={() => {
            onAuthChange?.();
            void auth.retry();
          }}
        />
      </div>
    );
  }

  // Signed in.
  const identity = auth.identity!;
  const clone = `mkdir -p dso576 && cd dso576\ngit clone ${REPO_CLONE}\ncd ${REPO_FOLDER}\nuv sync`;

  return (
    <div className="account">
      <ol className="account-steps">
        <li>Sign in with your access code</li>
        <li>Clone this week&rsquo;s course repo</li>
        <li>Run the command below (clone + uv sync)</li>
      </ol>
      <div className="account-saved">
        <p className="account-linked">
          <b>Signed in:</b> {identity.handle}
          {auth.sectionLabel ? ` · ${auth.sectionLabel}` : ""}
        </p>

        <div className="account-code">
          <span className="account-code-label">Your access code</span>
          <span className="account-code-row">
            <code className="account-code-value">{revealedCode ?? maskCode("XXXXXXXXXXXX")}</code>
            <button type="button" className="account-code-btn" onClick={toggleReveal}>
              {revealedCode ? "Hide" : "Show"}
            </button>
            <button type="button" className="account-code-copy" onClick={copyMyCode}>
              {copiedCode ? "Copied ✓" : "Copy"}
            </button>
          </span>
          <span className="account-code-hint">
            Fetched securely on demand — it&apos;s never stored in your browser.
          </span>
        </div>
      </div>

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
