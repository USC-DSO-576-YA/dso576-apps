// The ONE shared free-text privacy notice (FERPA de-identification plan §4.7).
// Mounted ONCE per form/screen that collects free text on the student surface —
// the /me check-in form, the quiz open-text/code area, and the in-class live
// form — never once per field. Compact, non-blocking copy: work is stored under
// the pseudonymous handle, so students must not type names or personal details.
export default function FreeTextNotice() {
  return (
    <p className="freetext-notice" role="note">
      Don&rsquo;t put your name or personal details — yours or a classmate&rsquo;s — in
      answers. Your work is stored under your handle (the one in your
      &ldquo;Logged in&rdquo; menu), not your name; your instructor can still
      connect your handle to you for grading.
    </p>
  );
}
