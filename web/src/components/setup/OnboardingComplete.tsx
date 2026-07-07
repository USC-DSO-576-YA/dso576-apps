"use client";

import { useState } from "react";
import { maskCode } from "@/lib/core/maskCode";

// The reward at the finish line — shown once every key onboarding step is
// checked off. Ported from course_website; the SSO hand-off buttons became
// plain internal links (same origin now), and the code is no longer cached in
// localStorage — it's fetched on [Show]/[Copy] via GET /api/auth/my-code
// (signed-in students only; the cookie from signup is already set).

export default function OnboardingComplete({
  firstName,
  signedIn,
}: {
  firstName: string;
  signedIn: boolean;
}) {
  const [code, setCode] = useState<string | null>(null); // transient only
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState(false);

  async function fetchCode(): Promise<string | null> {
    if (code) return code;
    try {
      const r = await fetch("/api/auth/my-code", { cache: "no-store" });
      if (!r.ok) return null;
      const d = (await r.json()) as { code?: string | null };
      if (d.code) {
        setCode(d.code);
        return d.code;
      }
    } catch {
      /* ignore */
    }
    return null;
  }

  const onShow = async () => {
    if (revealed) {
      setRevealed(false);
      return;
    }
    if (await fetchCode()) setRevealed(true);
  };

  const onCopy = async () => {
    const c = await fetchCode();
    if (!c) return;
    try {
      await navigator.clipboard.writeText(c);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setRevealed(true);
    }
  };

  return (
    <section className="done-card" aria-label="Setup complete">
      <div className="done-badge" aria-hidden="true">
        ✓
      </div>
      <h2 className="done-title">You&apos;re all set{firstName ? `, ${firstName}` : ""}!</h2>
      <p className="done-lead">
        Your laptop is ready for DSO-576. Keep one thing handy — your <b>access code</b>. It&apos;s
        how you sign in here all semester.
      </p>

      {signedIn && (
        <div className="done-code">
          <span className="done-code-label">Your access code</span>
          <span className="done-code-row">
            <span
              className="done-code-value"
              aria-label={
                revealed && code
                  ? `Access code ${code.split("").join(" ")}`
                  : "Access code hidden"
              }
            >
              {revealed && code ? code : maskCode("XXXXXXXX")}
            </span>
            <button
              type="button"
              className="done-code-btn"
              onClick={onShow}
              aria-pressed={revealed}
              title="Reveal your access code (fetched securely on demand)"
            >
              {revealed ? "Hide" : "Show"}
            </button>
            <button type="button" className="done-code-btn primary" onClick={onCopy}>
              {copied ? "Copied ✓" : "Copy"}
            </button>
          </span>
          <span className="done-code-hint">
            Also in the top-bar menu whenever you&apos;re signed in.
          </span>
        </div>
      )}

      <div className="done-actions">
        <a className="btn btn-primary btn-lg" href="/quiz">
          Open the Practice Quiz →
        </a>
        <a className="btn btn-lg" href="/class">
          Open In-Class Work →
        </a>
      </div>

      {signedIn && (
        <p className="done-foot">
          One more optional minute:{" "}
          <a href="/profile">
            tell your instructor about yourself — update your profile &rarr;
          </a>
        </p>
      )}

      <p className="done-foot">
        Bookmark this site — the <a href="/help">Help page</a> stays useful all semester.
      </p>
    </section>
  );
}
