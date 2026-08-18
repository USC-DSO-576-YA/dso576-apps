import Link from "next/link";
import { COURSE, COURSE_TITLE, HELPDESK_EMAIL, HELPDESK_PHONE } from "@/content/site";

// The setup/help escalation footer (the old Chrome.tsx Footer; its Header died
// — the suite-wide TopBar replaced it).

export function SetupFooter() {
  return (
    <footer className="setup-footer">
      <p className="setup-footer-links">
        <Link href="/setup/extras">Optional add-ons →</Link>
      </p>
      {COURSE} · {COURSE_TITLE}. Stuck on something not covered
      here? Check the <Link href="/help">Help page</Link>, screenshot the exact
      error and email your instructor, or contact the Marshall HelpDesk:{" "}
      {/* Tappable, not just printed — a student reading this on a laptop
          should not have to retype a phone number into their phone. */}
      <a href={`tel:${HELPDESK_PHONE.replace(/[^\d]/g, "")}`}>{HELPDESK_PHONE}</a> ·{" "}
      <a href={`mailto:${HELPDESK_EMAIL}`}>{HELPDESK_EMAIL}</a>.
    </footer>
  );
}
