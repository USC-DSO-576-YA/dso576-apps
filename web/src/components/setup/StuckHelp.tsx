import Link from "next/link";

// An always-on-screen help affordance for the setup pathway. Students most
// often get stuck WHILE inside a step (not before they start), so the escape
// hatch to Setup & IT help can't live only in the footer — it rides along on
// a fixed pill that stays visible no matter how far they've scrolled into a
// chapter. One clear target so a stuck student knows exactly what to click.

export function StuckHelp() {
  return (
    <Link
      href="/help"
      className="stuck-help"
      aria-label="Stuck on a step? Open Setup & IT help"
    >
      <span className="stuck-help-badge" aria-hidden="true">
        ?
      </span>
      <span className="stuck-help-text">
        Stuck on a step? <b>Setup &amp; IT help</b>
      </span>
    </Link>
  );
}
