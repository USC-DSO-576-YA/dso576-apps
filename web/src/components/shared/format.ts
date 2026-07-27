// Tiny shared display formatters (extracted from MePage, which admin/
// AccountDossier was importing across feature dirs).

/** "Sep 3"-style short date for history rows; echoes the input if unparseable. */
export function formatWhen(iso: string): string {
  // A date-only string (`YYYY-MM-DD`, e.g. a Pacific `created_on`) parses as UTC
  // midnight via `new Date(iso)`, which renders one calendar day early for
  // viewers west of UTC — pin those to LOCAL midnight. Full ISO timestamps
  // (icw_sessions times) keep their native parse.
  const d = /^\d{4}-\d{2}-\d{2}$/.test(iso)
    ? new Date(`${iso}T00:00:00`)
    : new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
