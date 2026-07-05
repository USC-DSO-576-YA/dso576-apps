"use client";

import { useState } from "react";
import { COURSE_APPS } from "@/content/site";
import { maskCode } from "@/lib/maskCode";
import { openWithSso } from "@/lib/ssoLink";

// The reward at the finish line. Shown once every key onboarding step is checked
// off — it turns a bare "that's everything" into a clear, calm "you're set" that
// surfaces the ONE thing students keep (their access code, masked/reveal-on-click)
// and points them straight to where they'll use it. Warm, celebratory, low-key.

const QUIZ = COURSE_APPS.find((a) => a.key === "practice")?.href ?? "#";
const INCLASS = COURSE_APPS.find((a) => a.key === "inclass")?.href ?? "#";

export default function OnboardingComplete({
  code,
  firstName,
}: {
  code: string | null;
  firstName: string;
}) {
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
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
        Your laptop is ready for DSO-576. Keep one thing handy — your <b>access code</b>. It&apos;s how
        you sign into the practice quiz and in-class apps all semester.
      </p>

      {code && (
        <div className="done-code">
          <span className="done-code-label">Your access code</span>
          <span className="done-code-row">
            <span
              className="done-code-value"
              aria-label={revealed ? `Access code ${code.split("").join(" ")}` : "Access code hidden"}
            >
              {revealed ? code : maskCode(code)}
            </span>
            <button
              type="button"
              className="done-code-btn"
              onClick={() => setRevealed((v) => !v)}
              aria-pressed={revealed}
            >
              {revealed ? "Hide" : "Show"}
            </button>
            <button type="button" className="done-code-btn primary" onClick={copy}>
              {copied ? "Copied ✓" : "Copy"}
            </button>
          </span>
          <span className="done-code-hint">
            It&apos;s also pinned to the top of this page whenever you come back.
          </span>
        </div>
      )}

      <div className="done-actions">
        <button type="button" className="btn btn-primary btn-lg" onClick={() => openWithSso(QUIZ, code)}>
          Open Practice Quiz →
        </button>
        <button type="button" className="btn btn-ghost btn-lg" onClick={() => openWithSso(INCLASS, code)}>
          Open In-Class Work →
        </button>
      </div>

      <p className="done-foot">
        Bookmark this page — the Help section stays useful all semester, and your code is always here.
      </p>
    </section>
  );
}
