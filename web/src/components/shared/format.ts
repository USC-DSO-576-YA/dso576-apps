// Tiny shared display formatters (extracted from MePage, which admin/
// AccountDossier and me/ProfilePage were importing across feature dirs).

/** "Sep 3"-style short date for history rows; echoes the input if unparseable. */
export function formatWhen(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
