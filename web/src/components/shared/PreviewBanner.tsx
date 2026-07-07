"use client";

// The loud PREVIEW banner (development/log/2026-07-07-preview-mode.md).
// Rendered by TopBar on EVERY student page whenever /api/auth/me reports
// is_preview — so an instructor can never mistake the preview session for a
// real one. Fixed to the bottom of the viewport (never scrolls away).
//
// "Exit preview" clears the student session cookie (DELETE /api/auth/login —
// the ordinary sign-out; the dso_admin cookie is untouched) and returns to
// /admin. "Back to admin" keeps the preview session alive for more clicking.

export default function PreviewBanner({
  sectionLabel,
  quizNumber,
}: {
  sectionLabel: string | null;
  quizNumber: number | null;
}) {
  const exitPreview = async () => {
    try {
      await fetch("/api/auth/login", { method: "DELETE" });
    } catch {
      /* the redirect below still leaves the student pages */
    }
    window.location.assign("/admin");
  };

  return (
    <div className="preview-banner" role="status" aria-label="Instructor preview mode">
      <span className="preview-banner-text">
        <strong>PREVIEW</strong> — viewing {sectionLabel ?? "no section"} ·{" "}
        {quizNumber !== null ? `Quiz ${quizNumber}` : "section quiz"}
      </span>
      <span className="preview-banner-actions">
        <a className="preview-banner-btn" href="/admin">
          Back to admin
        </a>
        <button type="button" className="preview-banner-btn" onClick={() => void exitPreview()}>
          Exit preview
        </button>
      </span>
    </div>
  );
}
