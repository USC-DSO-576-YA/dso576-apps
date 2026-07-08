"use client";

import { useEffect, useMemo, useState } from "react";
import { useApiGet } from "./useApiGet";
import { formatMeeting, type Instructor, type SectionInfo } from "@/content/site";

// The ONE inline sign-in gate (plan §3). Two buttons:
//   [I have an access code]        → code input → signed in.
//   [I'm new — get my access code] → name, USC email, section, GitHub username
//                                    → code shown in full ONCE → signed in.
// Plus lost-code recovery (plan §3 two-phase rules): "Lost your code?" → USC
// email + GitHub username → POST /api/auth/login {email, github_username}.
// While rosters are open that signs the student back in; once rosters lock the
// server answers with the "Rosters are final…" guidance, surfaced verbatim.
// Wrong input guides to /setup. Every gated page renders this same card; the
// URL never changes.

interface Identity {
  name: string;
  email: string | null;
  section_id: string | null;
}

// GitHub username format (client-side mirror of core/identity GH_RE).
const GH_RE = /^[a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9])){0,38}$/;

type Mode = "choose" | "code" | "new" | "lost" | "done";

const RATE_LIMITED_MESSAGE = "Too many attempts — wait a minute and try again.";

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
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [professor, setProfessor] = useState(""); // instructor_id
  const [sectionId, setSectionId] = useState("");
  const [github, setGithub] = useState("");

  // Lost-code recovery form
  const [lostEmail, setLostEmail] = useState("");
  const [lostGithub, setLostGithub] = useState("");

  // One-time code reveal
  const [mintedCode, setMintedCode] = useState<string | null>(null);
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [copied, setCopied] = useState(false);

  // The section list loads once the signup form is first needed (and isn't
  // refetched when the student flips modes). A failed fetch is an ERROR state
  // (note + retry), never a silent empty dropdown — "no sections" is reserved
  // for a real empty list.
  const [wantSections, setWantSections] = useState(false);
  useEffect(() => {
    if (mode === "new") setWantSections(true);
  }, [mode]);
  const sectionsQ = useApiGet<{
    ok?: boolean;
    instructors?: Instructor[];
    sections?: SectionInfo[];
  }>(wantSections ? "/api/sections" : null);
  const instructors = sectionsQ.data?.instructors ?? [];
  // Only instructor-owned (real) sections are self-enrollable. null = loading.
  const sections = useMemo(
    () =>
      sectionsQ.data
        ? (sectionsQ.data.sections ?? []).filter((s) => s.instructor_id !== null)
        : null,
    [sectionsQ.data]
  );
  const sectionsError = sectionsQ.error !== null;
  const retrySections = () => void sectionsQ.retry();

  // Same two-step structure as the setup pathway (AccountStep): pick the
  // professor first, then only their sections — so a section option shows just
  // its meeting time and never repeats the instructor name.
  const forProfessor = useMemo(
    () => (sections ?? []).filter((s) => !professor || s.instructor_id === professor),
    [sections, professor]
  );
  const onProfessorChange = (id: string) => {
    setProfessor(id);
    if (sectionId) {
      const s = (sections ?? []).find((x) => x.id === sectionId);
      if (s && s.instructor_id !== id) setSectionId("");
    }
  };

  // The signup form only makes sense with a section to pick — while the list
  // is loading, failed, or empty the submit stays disabled (no dead-end on
  // "Please pick your section." with no picker on screen).
  const sectionsReady = !sectionsError && sections !== null && sections.length > 0;

  // Every mode switch clears the previous mode's error (stale errors must not
  // leak across forms).
  const switchMode = (m: Mode) => {
    setError(null);
    setMode(m);
  };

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
        error?: string;
        message?: string;
      };
      if (r.ok && d.ok && d.identity) {
        finish(d.identity);
        return;
      }
      if (d.error === "rate_limited") {
        setError({ text: RATE_LIMITED_MESSAGE });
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

  // Lost-code recovery: email + GitHub username → the SAME login endpoint.
  // The server's `message` is authoritative (not_found guidance while rosters
  // are open; the "Rosters are final…" text once they lock).
  const submitLost = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const gh = lostGithub.trim().replace(/^@/, "");
    if (!GH_RE.test(gh)) {
      setError({
        text: "That doesn't look like a GitHub username (letters, numbers, single hyphens).",
      });
      return;
    }
    setBusy(true);
    try {
      const r = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: lostEmail, github_username: gh }),
      });
      const d = (await r.json().catch(() => ({}))) as {
        ok?: boolean;
        identity?: Identity;
        error?: string;
        message?: string;
      };
      if (r.ok && d.ok && d.identity) {
        finish(d.identity);
        return;
      }
      if (d.error === "rate_limited") {
        setError({ text: RATE_LIMITED_MESSAGE });
        return;
      }
      if (d.error === "not_found") {
        // NO setup link here: a lost-code student already has an account —
        // sending them to signup just bounces them back (email_exists loop).
        setError({
          text: "No account matches that email + GitHub username. Double-check both — or email your instructor to recover your code.",
        });
        return;
      }
      setError({ text: d.message ?? "Something went wrong — please try again." });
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
          "Enter just your GitHub username, e.g. octocat — not an email or a URL (letters, numbers, single hyphens).",
        bad_section: "Please pick your section.",
        github_taken:
          "That GitHub username is already linked to another student. Double-check for a typo — or email your instructor if someone may have entered yours.",
        rate_limited: RATE_LIMITED_MESSAGE,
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
          <p className="sub">One account for homework, in-class work, and practice quizzes.</p>
          <div className="signin-choices">
            <button
              type="button"
              className="btn btn-primary btn-block"
              onClick={() => switchMode("code")}
            >
              I have an access code
            </button>
            <button
              type="button"
              className="btn btn-block"
              onClick={() => switchMode("new")}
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
              <button
                type="button"
                className="btn-link"
                onClick={() => switchMode("lost")}
              >
                Lost your code?
              </button>
              {" · "}
              <button
                type="button"
                className="btn-link"
                onClick={() => switchMode("new")}
              >
                I&rsquo;m new — get my access code
              </button>
              {" · "}
              <button
                type="button"
                className="btn-link"
                onClick={() => switchMode("choose")}
              >
                Back
              </button>
            </div>
          </form>
        </>
      )}

      {mode === "lost" && (
        <>
          <h2>Lost your code?</h2>
          <p className="sub">
            Sign back in with your USC email and GitHub username — we&rsquo;ll match them
            to your account.
          </p>
          <form onSubmit={submitLost}>
            <div>
              <label htmlFor="lost-email">USC email</label>
              <input
                id="lost-email"
                type="email"
                autoComplete="email"
                placeholder="you@usc.edu"
                value={lostEmail}
                onChange={(e) => setLostEmail(e.target.value)}
                required
              />
            </div>
            <div>
              <label htmlFor="lost-github">GitHub username</label>
              <input
                id="lost-github"
                type="text"
                autoComplete="username"
                spellCheck={false}
                value={lostGithub}
                onChange={(e) => setLostGithub(e.target.value)}
                required
              />
            </div>
            {error && (
              <div className="error" role="alert">
                {error.text}
              </div>
            )}
            <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
              {busy ? "Signing in…" : "Sign in"}
            </button>
            <div className="back-row">
              <button
                type="button"
                className="btn-link"
                onClick={() => switchMode("code")}
              >
                I found my code
              </button>
              {" · "}
              <button
                type="button"
                className="btn-link"
                onClick={() => switchMode("choose")}
              >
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
            {sectionsError ? (
              <div>
                <label htmlFor="signup-section">Section</label>
                <div className="field-hint" role="alert">
                  Couldn&rsquo;t load the class sections right now.{" "}
                  <button type="button" className="btn-link" onClick={retrySections}>
                    Try again
                  </button>
                </div>
              </div>
            ) : sections !== null && sections.length === 0 ? (
              <div>
                <label htmlFor="signup-section">Section</label>
                <div className="field-hint">
                  No class sections are open for sign-up yet. Check back soon, or contact
                  your instructor.
                </div>
              </div>
            ) : (
              <>
                <div>
                  <label htmlFor="signup-professor">Professor</label>
                  <select
                    id="signup-professor"
                    value={professor}
                    onChange={(e) => onProfessorChange(e.target.value)}
                    required
                  >
                    <option value="" disabled>
                      {sections === null ? "Loading…" : "Choose your professor"}
                    </option>
                    {instructors.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="signup-section">Section</label>
                  <select
                    id="signup-section"
                    value={sectionId}
                    onChange={(e) => setSectionId(e.target.value)}
                    required
                    disabled={!professor}
                  >
                    <option value="" disabled>
                      {professor ? "Choose your class" : "Choose your professor first"}
                    </option>
                    {forProfessor.map((s) => (
                      <option key={s.id} value={s.id} disabled={!s.enrollment_open}>
                        {formatMeeting(s.meeting_days, s.meeting_time) || s.label}
                        {s.enrollment_open ? "" : " (closed)"}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}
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
            {/* No section to pick (loading, failed, or empty list) → submit
                stays disabled; the field-level hint above carries the error +
                retry. Otherwise the form dead-ends on "Please pick your
                section." with no picker on screen. */}
            <button
              type="submit"
              className="btn btn-primary btn-block"
              disabled={busy || !sectionsReady}
            >
              {busy ? "Creating your account…" : "Get my access code"}
            </button>
            <div className="back-row">
              <button type="button" className="btn-link" onClick={() => switchMode("code")}>
                I already have a code
              </button>
              {" · "}
              <button type="button" className="btn-link" onClick={() => switchMode("choose")}>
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
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1600);
              } catch {
                /* the code is visible above — nothing to recover */
              }
            }}
          >
            {copied ? "Copied ✓" : "Copy code"}
          </button>
          <p className="small" style={{ marginTop: 12 }}>
            Next: set up your laptop &amp; get your class repo &rarr;{" "}
            <a href="/setup">Setup</a>
          </p>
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
