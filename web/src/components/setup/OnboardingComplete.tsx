"use client";

// The reward at the finish line — shown once every key onboarding step is
// checked off. Ported from course_website; the SSO hand-off buttons became
// plain internal links (same origin now). The access code is NEVER displayed
// to a student (Peng, 2026-07-27) — this card only points them back to their
// USC email for it; the admin console's masked Reveal is the sole code display.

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
      {signedIn ? (
        <p className="done-lead">
          Your laptop is ready for DSO-576. Each week, the repo to clone and what&apos;s
          due live on the <a href="/hw">HW page</a> — that&apos;s your home base. To sign
          in again, use your <b>access code</b> from your USC email (subject
          &ldquo;DSO-576 access code&rdquo;).
        </p>
      ) : (
        <p className="done-lead">
          Your laptop is ready for DSO-576. Each week, the repo to clone and what&apos;s
          due live on the <a href="/hw">HW page</a> — that&apos;s your home base. When your{" "}
          <b>access code</b> arrives by USC email (subject &ldquo;DSO-576 access code&rdquo;),
          sign in to open the practice quiz and in-class work.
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

      <p className="done-foot">
        Want more? <a href="/setup/extras">Optional add-ons</a> (Claude Code, a database,
        deploying your app) — you&apos;re already done with setup. Bookmark this site — the{" "}
        <a href="/help">Help page</a> stays useful all semester.
      </p>
    </section>
  );
}
