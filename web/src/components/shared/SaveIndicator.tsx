"use client";

// Small autosave status line: Saving… / Saved ✓ / Couldn't save — Retry.
// aria-live so screen readers hear status changes. Shared by /class and /quiz
// (styles: .work-area .saveind in components.css).
// Ported from in_class_work_app/web/src/components/SaveIndicator.tsx.

export type SaveStatus = "idle" | "saving" | "saved" | "error";

// Why a save failed, so the message is accurate rather than always blaming the
// student's connection (a server 500 is not the student's fault).
export type SaveErrorKind = "network" | "server" | "closed";

const ERROR_TEXT: Record<SaveErrorKind, string> = {
  network: "Couldn't save — check your connection.",
  server: "Couldn't save — something went wrong on our end.",
  closed: "This question just closed.",
};

export default function SaveIndicator({
  status,
  errorKind = "network",
  onRetry,
}: {
  status: SaveStatus;
  errorKind?: SaveErrorKind;
  onRetry?: () => void;
}) {
  return (
    <div className="saveind" aria-live="polite">
      {status === "saving" && <span className="muted">Saving…</span>}
      {status === "saved" && <span className="good">Saved ✓</span>}
      {status === "error" && (
        <span className="retry-toast">
          <span className="error">{ERROR_TEXT[errorKind]}</span>
          {/* A closed question can't be retried; everything else can. */}
          {onRetry && errorKind !== "closed" && (
            <button type="button" className="secondary small-btn" onClick={onRetry}>
              Retry
            </button>
          )}
        </span>
      )}
    </div>
  );
}
