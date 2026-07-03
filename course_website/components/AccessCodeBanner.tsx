"use client";

import { useEffect, useState } from "react";
import { loadProfile, subscribeProfile } from "@/lib/profile";
import { COURSE_APPS } from "@/content/site";

// Persistent, sticky top banner showing the student's access code once they have
// one. The code is the ONLY credential for the quiz + in-class apps, and students
// need it long after onboarding — so we surface it at the top of EVERY setup-site
// page, read from the localStorage profile (survives closing the browser). Click
// to copy; quick links jump to the apps where they enter it. Renders nothing
// until a code exists (and only after mount, to avoid an SSR/hydration mismatch).

const QUIZ = COURSE_APPS.find((a) => a.key === "practice")?.href ?? "#";
const INCLASS = COURSE_APPS.find((a) => a.key === "inclass")?.href ?? "#";

/** Mask all but the first char and last two: "WFG5DBNF" -> "W•••••NF". */
function maskCode(code: string): string {
  if (code.length <= 3) return code;
  return code[0] + "•".repeat(code.length - 3) + code.slice(-2);
}

export default function AccessCodeBanner() {
  const [code, setCode] = useState<string | null>(null);
  const [firstName, setFirstName] = useState<string>("");
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const read = () => {
      const p = loadProfile();
      setCode(p?.code ?? null);
      setFirstName((p?.name ?? "").trim().split(/\s+/)[0] ?? "");
    };
    read();
    return subscribeProfile(read);
  }, []);

  if (!code) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard blocked — reveal it so they can copy by hand.
      setRevealed(true);
    }
  };

  return (
    <div className="code-banner" role="region" aria-label="Your DSO-576 access code">
      <div className="container code-banner-inner">
        <div className="code-banner-left">
          <span className="code-banner-label">
            {firstName ? `${firstName}, your` : "Your"} access code
          </span>
          <span className="code-banner-chip">
            <span
              className="code-banner-value"
              aria-label={revealed ? `Access code ${code.split("").join(" ")}` : "Access code hidden"}
            >
              {revealed ? code : maskCode(code)}
            </span>
            <button
              type="button"
              className="code-banner-reveal"
              onClick={() => setRevealed((v) => !v)}
              aria-pressed={revealed}
              title={revealed ? "Hide your access code" : "Show your access code"}
            >
              {revealed ? "Hide" : "Show"}
            </button>
            <button
              type="button"
              className="code-banner-copy"
              onClick={copy}
              title="Copy your access code to the clipboard"
            >
              {copied ? "Copied ✓" : "Copy"}
            </button>
          </span>
        </div>
        <div className="code-banner-right">
          <span className="code-banner-hint">Sign in with it:</span>
          <a href={QUIZ} target="_blank" rel="noopener noreferrer">
            Practice Quiz
          </a>
          <a href={INCLASS} target="_blank" rel="noopener noreferrer">
            In-Class Work
          </a>
        </div>
      </div>
    </div>
  );
}
