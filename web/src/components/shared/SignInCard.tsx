"use client";

import { useState, type ReactNode } from "react";
import {
  classifyIdentifierInput,
  BAD_CHARS_MESSAGE,
  LOST_CODE_STEPS,
  SEPARATORS,
  CODE_LENGTH,
} from "@/lib/core/identifier";
import { CODE_EMAIL_SUBJECT } from "@/content/site";

// The ONE inline sign-in gate (FERPA de-identification plan §4.2). CODE-ONLY:
// the app is pseudonymous, so there is no signup and no email/GitHub recovery —
// a student signs in with the 12-character SECRET access code from their USC
// email. Every gated page renders this same card; the URL never changes.
//
// The field is paste-tolerant (dashes/spaces stripped by classifyIdentifierInput
// on submit) with mobile-friendly input hints. The CLIENT classifies the entry
// to show helpful copy — "that's your handle" for a handle-shaped entry, the
// bad-character hint for excluded characters — WITHOUT ever asking the server
// (the server stays uniform: ok / bad_code / rate_limited, for code enumeration
// resistance). A "No code / lost your code?" panel carries the recovery steps.

const RATE_LIMITED_MESSAGE = "Too many attempts — wait a minute and try again.";

const HANDLE_MESSAGE: ReactNode = (
  <>
    That looks like a handle, not a code — sign in with the 12-character{" "}
    <strong>access code</strong> from your USC email.
  </>
);

const WRONG_SHAPE_MESSAGE =
  "That doesn't look like an access code — it's 12 characters. Check your USC email for the exact code.";

const UNKNOWN_CODE_MESSAGE =
  "That code wasn't recognized. Check your USC email for the exact 12-character code — or use “No code / lost your code?” below.";

const SERVER_ERROR_MESSAGE =
  "Something went wrong on our end — this isn't your code. Wait a few seconds and try again.";

const PASTED_EXTRA_TEXT_MESSAGE =
  "That looks like more than just the code — paste only the 12-character code itself, not the words around it.";

export default function SignInCard({ onSignedIn }: { onSignedIn?: () => void }) {
  const [codeInput, setCodeInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ReactNode | null>(null);
  const [lostOpen, setLostOpen] = useState(false);

  const finish = () => {
    // Let chrome that keeps its own auth state (TopBar) know immediately —
    // otherwise the nav still shows "Sign in" until the next navigation.
    window.dispatchEvent(new Event("dso:auth-changed"));
    if (onSignedIn) onSignedIn();
    else window.location.reload();
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    // Client-side classification for the helpful copy (the server never tells
    // us which of these it was). Only a well-formed code hits the network.
    const classified = classifyIdentifierInput(codeInput);
    if (classified.kind === "handle") {
      setError(HANDLE_MESSAGE);
      return;
    }
    // A pasted email line ("Access code: ABCD-EFGH-JKMN") normalizes to well
    // over CODE_LENGTH chars — catch that BEFORE invalid_chars, because a word
    // like "cOde" trips the 0/O/1/I/L/U check and sends a student hunting for a
    // misread character that isn't there (2026-08-18).
    const strippedLength = codeInput.trim().toUpperCase().replace(SEPARATORS, "").length;
    if (strippedLength > CODE_LENGTH + 4) {
      setError(PASTED_EXTRA_TEXT_MESSAGE);
      return;
    }
    if (classified.kind === "invalid_chars") {
      // Name the offending character(s). The classifier computes bad_chars and
      // this used to throw them away, leaving a student re-reading a code that
      // "looks right" against copy that only mentions 0/O/1/I/L/U.
      setError(
        <>
          {BAD_CHARS_MESSAGE}{" "}
          <span className="signin-badchars">
            Check the{" "}
            {classified.bad_chars.length > 1 ? "characters" : "character"}{" "}
            <strong>{classified.bad_chars.split("").join(" ")}</strong> in what
            you entered.
          </span>
        </>
      );
      return;
    }
    if (classified.kind !== "code") {
      setError(WRONG_SHAPE_MESSAGE);
      return;
    }

    setBusy(true);
    try {
      const r = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: classified.value }),
      });
      const d = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (r.ok && d.ok) {
        finish();
        return;
      }
      if (d.error === "rate_limited") {
        setError(RATE_LIMITED_MESSAGE);
        return;
      }
      // A server outage must not read as "your code is wrong" — with 250
      // students signing in at once, an outage would otherwise look like a
      // mass code failure (2026-08-18).
      if (r.status >= 500 || d.error === "server_error") {
        setError(SERVER_ERROR_MESSAGE);
        return;
      }
      // Everything else is the uniform bad_code.
      setError(UNKNOWN_CODE_MESSAGE);
    } catch {
      setError("Something went wrong — please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card signin-card">
      <h2>Sign in</h2>
      <p className="sub">
        Enter the 12-character access code from your USC email (subject
        &ldquo;{CODE_EMAIL_SUBJECT}&rdquo;).
      </p>
      <form onSubmit={submit}>
        <div>
          <label htmlFor="signin-code">Access code</label>
          <input
            id="signin-code"
            className="code-input"
            type="text"
            inputMode="text"
            autoComplete="off"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            placeholder="XXXX-XXXX-XXXX"
            maxLength={64}
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
            required
          />
        </div>
        {error && (
          <div className="error" role="alert">
            {error}
          </div>
        )}
        <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>

      <div className="signin-lost">
        <button
          type="button"
          className="btn-link"
          aria-expanded={lostOpen}
          onClick={() => setLostOpen((o) => !o)}
        >
          No code / lost your code?
        </button>
        {lostOpen && (
          <ol className="signin-lost-steps">
            {LOST_CODE_STEPS.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
