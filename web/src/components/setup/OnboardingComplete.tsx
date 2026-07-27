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
      <h2 className="done-title">You&apos;re all set!</h2>
      {signedIn ? (
        <p className="done-lead">
          Your laptop is ready for DSO-576. To sign in again, use your{" "}
          <b>access code</b> — it&apos;s in your USC email (subject &ldquo;DSO-576
          access code&rdquo;), and it&apos;s all you need all semester.
        </p>
      ) : (
        <p className="done-lead">
          Your laptop is ready for DSO-576. When your <b>access code</b> arrives by USC email
          (subject &ldquo;DSO-576 access code&rdquo;), sign in to open the practice quiz and
          in-class work — you don&apos;t need it to have finished setup.
        </p>
      )}

      <div className="done-actions">
        <a className="btn btn-primary btn-lg" href="/quiz">
          Open the Practice Quiz →
        </a>
        <a className="btn btn-lg" href="/class">
          Open In-Class Work →
        </a>
      </div>

      <p className="done-foot">
        Bookmark this site — the <a href="/help">Help page</a> stays useful all semester.
      </p>
    </section>
  );
}
