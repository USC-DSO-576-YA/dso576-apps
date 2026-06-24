"use client";

// Small autosave status line: Saving… / Saved ✓ / Couldn't save — Retry.
// aria-live so screen readers hear status changes.

export type SaveStatus = "idle" | "saving" | "saved" | "error";

export default function SaveIndicator({
  status,
  onRetry,
}: {
  status: SaveStatus;
  onRetry?: () => void;
}) {
  return (
    <div className="saveind" aria-live="polite">
      {status === "saving" && <span className="muted">Saving…</span>}
      {status === "saved" && <span className="good">Saved ✓</span>}
      {status === "error" && (
        <span className="retry-toast">
          <span className="error">Couldn&apos;t save.</span>
          {onRetry && (
            <button type="button" className="copy-btn" onClick={onRetry}>
              Retry
            </button>
          )}
        </span>
      )}
    </div>
  );
}
