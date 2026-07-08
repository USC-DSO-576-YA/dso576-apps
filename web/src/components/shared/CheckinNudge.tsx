"use client";

// The check-in nudge banner (plan §5b): non-blocking, dismissible, and
// deliberately unpersisted — dismissing lasts for this visit only. Shown on
// /quiz when the homework set completes and on /hw when the last check-in is
// stale (conditions live in lib/me/nudge.ts). Links to the /me check-in card.

export default function CheckinNudge({
  message,
  onDismiss,
}: {
  message: string;
  onDismiss: () => void;
}) {
  return (
    <div className="checkin-nudge" role="status">
      <span className="checkin-nudge-msg">{message}</span>
      <a className="checkin-nudge-link" href="/me#checkin">
        Check in &rarr;
      </a>
      <button
        type="button"
        className="checkin-nudge-dismiss"
        aria-label="Dismiss"
        title="Dismiss"
        onClick={onDismiss}
      >
        &times;
      </button>
    </div>
  );
}
