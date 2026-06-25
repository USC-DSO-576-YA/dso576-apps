import Link from "next/link";
import { HELPDESK_EMAIL, HELPDESK_PHONE } from "@/content/site";
import CourseNav from "@/components/CourseNav";

export function Header() {
  return (
    <>
      <CourseNav current="setup" />
      <header className="site-header">
      <div className="container">
        <Link href="/" className="brand">
          <span className="dot" aria-hidden="true" />
          DSO-576 Setup
        </Link>
        <nav className="header-links" aria-label="Main">
          <Link href="/help">Help</Link>
          <Link href="/glossary">Glossary</Link>
        </nav>
      </div>
      </header>
    </>
  );
}

export function Footer() {
  return (
    <footer className="site-footer">
      <div className="container">
        DSO-576 · Algorithmic Thinking with Python. Stuck on something not covered here? Marshall
        HelpDesk: {HELPDESK_PHONE} · {HELPDESK_EMAIL}, or bring the exact error to office hours.
      </div>
    </footer>
  );
}
