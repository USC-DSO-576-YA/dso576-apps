"use client";

// The reward at the finish line — shown once every key onboarding step is
// checked off. Ported from course_website; the SSO hand-off buttons became
// plain internal links (same origin now). The access code is NEVER displayed
// to a student (Peng, 2026-07-27) — this card only points them back to their
// USC email for it; the admin console's masked Reveal is the sole code display.

import { CODE_EMAIL_SUBJECT } from "@/content/site";

export default function OnboardingComplete({
  signedIn,
}: {
  signedIn: boolean;
}) {
  return (
    <section className="done-card" aria-label="Setup complete">
      <div className="done-badge" aria-hidden="true">
        ✓
      </div>
      <h2 className="done-title">You&apos;re done with setup!</h2>
      {/* The step directly above this card already says the HW page is your
          home base, and the sign-in card above that already quotes the code
          email's subject. Repeating both here made the same two facts appear
          three times on one screen (2026-08-17), so this lead says only what
          is new: you're done, and what the buttons below are for. */}
      {signedIn ? (
        <p className="done-lead">
          Your laptop is ready for DSO-576, and you&apos;re signed in — your quiz and
          in-class work will save to your account.
        </p>
      ) : (
        <p className="done-lead">
          Your laptop is ready for DSO-576. When your <b>access code</b> arrives by USC
          email (subject &ldquo;{CODE_EMAIL_SUBJECT}&rdquo;), sign in to open the
          practice quiz and in-class work.
        </p>
      )}

      <div className="done-actions">
        <a className="btn btn-primary btn-lg" href="/hw">
          Go to the HW page →
        </a>
        <a className="btn btn-lg" href="/quiz">
          Open the Practice Quiz →
        </a>
      </div>

      {/* Optional add-ons — deliberately given a real, visually distinct card so
          students finish setup knowing these exist and intending to come back
          (Peng, 2026-07-27). Named concretely, ordered as on /setup/extras. */}
      <aside className="extras-card" aria-label="Optional add-ons">
        <h3 className="extras-title">Other installs you&apos;ll probably need — just not yet</h3>
        <p className="extras-lead">
          More tools the course (especially the team project) will likely need.
          Nothing here blocks starting class — come back and install them when
          they come up.
        </p>
        <ul className="extras-list">
          <li>
            <b>PostgreSQL</b> — the course database on your own machine (you may already have
            it from your SQL class).
          </li>
          <li>
            <b>Supabase</b> — a free hosted database for your team project.
          </li>
          <li>
            <b>Vercel</b> — deploy websites fast (optional).
          </li>
          <li>
            <b>Hugging Face Spaces</b> — free hosting for your Streamlit app.
          </li>
          <li>
            <b>Claude Code</b> — a second AI coding agent; you already have Codex, so only if
            you&apos;re curious.
          </li>
        </ul>
        <a className="btn btn-primary" href="/setup/extras">
          See the optional add-ons →
        </a>
      </aside>

      <p className="done-foot">
        Bookmark this site — the <a href="/help">Help page</a> stays useful all semester.
      </p>
    </section>
  );
}
