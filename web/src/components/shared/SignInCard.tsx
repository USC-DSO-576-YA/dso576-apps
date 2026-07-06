"use client";

import { useEffect, useState } from "react";

// The ONE inline sign-in gate (plan §3). Two buttons:
//   [I have an access code]        → code input → signed in.
//   [I'm new — get my access code] → name, USC email, section, GitHub username
//                                    → code shown in full ONCE → signed in.
// Wrong input guides to /setup. Every gated page renders this same card; the
// URL never changes.

interface SectionOption {
  id: string;
  label: string;
  instructor_id: string | null;
  instructor_name: string | null;
  enrollment_open: boolean;
}

interface Identity {
  name: string;
  email: string | null;
  section_id: string | null;
}

// GitHub username format (client-side mirror of core/identity GH_RE).
const GH_RE = /^[a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9])){0,38}$/;

type Mode = "choose" | "code" | "new" | "done";

export default function SignInCard({
  onSignedIn,
}: {
  onSignedIn?: (identity: Identity) => void;
}) {
  const [mode, setMode] = useState<Mode>("choose");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; setupLink?: boolean } | null>(null);

  // Code sign-in
  const [codeInput, setCodeInput] = useState("");

  // New-student form
  const [sections, setSections] = useState<SectionOption[] | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [sectionId, setSectionId] = useState("");
  const [github, setGithub] = useState("");

  // One-time code reveal
  const [mintedCode, setMintedCode] = useState<string | null>(null);
  const [identity, setIdentity] = useState<Identity | null>(null);

  useEffect(() => {
    if (mode !== "new" || sections !== null) return;
    let alive = true;
    fetch("/api/sections", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { sections?: SectionOption[] } | null) => {
        if (!alive) return;
        // Only instructor-owned (real) sections are self-enrollable.
        setSections((d?.sections ?? []).filter((s) => s.instructor_id !== null));
      })
      .catch(() => {
        if (alive) setSections([]);
      });
    return () => {
      alive = false;
    };
  }, [mode, sections]);

  const finish = (id: Identity) => {
    if (onSignedIn) onSignedIn(id);
    else window.location.reload();
  };

  const submitCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const r = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: codeInput }),
      });
      const d = (await r.json().catch(() => ({}))) as {
        ok?: boolean;
        identity?: Identity;
        message?: string;
      };
      if (r.ok && d.ok && d.identity) {
        finish(d.identity);
        return;
      }
      setError({
        text: d.message ?? "No account found — get set up here →",
        setupLink: true,
      });
    } catch {
      setError({ text: "Something went wrong — please try again." });
    } finally {
      setBusy(false);
    }
  };

  const submitNew = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const gh = github.trim().replace(/^@/, "");
    if (!GH_RE.test(gh)) {
      setError({
        text: "That doesn't look like a GitHub username (letters, numbers, single hyphens).",
      });
      return;
    }
    setBusy(true);
    try {
      const r = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          email,
          section_id: sectionId,
          github_username: gh,
        }),
      });
      const d = (await r.json().catch(() => ({}))) as {
        ok?: boolean;
        identity?: Identity;
        code?: string;
        error?: string;
        message?: string;
      };
      if (r.ok && d.ok && d.identity && d.code) {
        setMintedCode(d.code);
        setIdentity(d.identity);
        setMode("done");
        return;
      }
      const fallback: Record<string, string> = {
        bad_name: "Please enter your full name.",
        bad_email: "Please use your USC email address (…@usc.edu).",
        bad_github:
          "That doesn't look like a GitHub username (letters, numbers, single hyphens).",
        bad_section: "Please pick your section.",
      };
      setError({
        text:
          d.message ?? fallback[d.error ?? ""] ?? "Something went wrong — please try again.",
      });
    } catch {
      setError({ text: "Something went wrong — please try again." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card signin-card">
      {mode === "choose" && (
        <>
          <h2>Sign in</h2>
          <p className="sub">One account for quizzes, class work, and homework.</p>
          <div className="signin-choices">
            <button
              type="button"
              className="btn btn-primary btn-block"
              onClick={() => {
                setError(null);
                setMode("code");
              }}
            >
              I have an access code
            </button>
            <button
              type="button"
              className="btn btn-block"
              onClick={() => {
                setError(null);
                setMode("new");
              }}
            >
              I&rsquo;m new — get my access code
            </button>
          </div>
        </>
      )}

      {mode === "code" && (
        <>
          <h2>Enter your access code</h2>
          <p className="sub">The 8-character code you got when you signed up.</p>
          <form onSubmit={submitCode}>
            <div>
              <label htmlFor="signin-code">Access code</label>
              <input
                id="signin-code"
                className="code-input"
                type="text"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={8}
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                required
              />
            </div>
            {error && (
              <div className="error" role="alert">
                {error.text}{" "}
                {error.setupLink && <a href="/setup">Get set up</a>}
              </div>
            )}
            <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
              {busy ? "Signing in…" : "Sign in"}
            </button>
            <div className="back-row">
              <button type="button" className="btn-link" onClick={() => setMode("new")}>
                I&rsquo;m new — get my access code
              </button>
              {" · "}
              <button type="button" className="btn-link" onClick={() => setMode("choose")}>
                Back
              </button>
            </div>
          </form>
        </>
      )}

      {mode === "new" && (
        <>
          <h2>Get your access code</h2>
          <p className="sub">Two minutes, phone-friendly. You&rsquo;ll be signed in right after.</p>
          <form onSubmit={submitNew}>
            <div>
              <label htmlFor="signup-name">Full name</label>
              <input
                id="signup-name"
                type="text"
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
            <div>
              <label htmlFor="signup-email">USC email</label>
              <input
                id="signup-email"
                type="email"
                autoComplete="email"
                placeholder="you@usc.edu"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
            <div>
              <label htmlFor="signup-section">Section</label>
              <select
                id="signup-section"
                value={sectionId}
                onChange={(e) => setSectionId(e.target.value)}
                required
              >
                <option value="" disabled>
                  {sections === null ? "Loading sections…" : "Choose your section"}
                </option>
                {(sections ?? []).map((s) => (
                  <option key={s.id} value={s.id} disabled={!s.enrollment_open}>
                    {s.label}
                    {s.instructor_name ? ` — ${s.instructor_name}` : ""}
                    {s.enrollment_open ? "" : " (closed)"}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="signup-github">GitHub username</label>
              <input
                id="signup-github"
                type="text"
                autoComplete="username"
                spellCheck={false}
                value={github}
                onChange={(e) => setGithub(e.target.value)}
                required
              />
              <div className="field-hint">
                Required for homework repos. Don&rsquo;t have one?{" "}
                <a href="https://github.com/signup" target="_blank" rel="noreferrer">
                  Create one at github.com
                </a>
                .
              </div>
            </div>
            {error && (
              <div className="error" role="alert">
                {error.text}
              </div>
            )}
            <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
              {busy ? "Creating your account…" : "Get my access code"}
            </button>
            <div className="back-row">
              <button type="button" className="btn-link" onClick={() => setMode("code")}>
                I already have a code
              </button>
              {" · "}
              <button type="button" className="btn-link" onClick={() => setMode("choose")}>
                Back
              </button>
            </div>
          </form>
        </>
      )}

      {mode === "done" && mintedCode && identity && (
        <div className="code-reveal">
          <h2>You&rsquo;re in, {identity.name.split(" ")[0]}!</h2>
          <p className="sub">This is your access code — it signs you in everywhere.</p>
          <div className="big-code" aria-label="Your access code">
            {mintedCode}
          </div>
          <div className="keep-note">
            Save it now — this is the only time it&rsquo;s shown. Screenshot it or
            tap Copy. (You can re-reveal it later from the top-bar menu.)
          </div>
          <button
            type="button"
            className="btn"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(mintedCode);
              } catch {
                /* ignore */
              }
            }}
          >
            Copy code
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => finish(identity)}
          >
            Continue
          </button>
        </div>
      )}
    </div>
  );
}
