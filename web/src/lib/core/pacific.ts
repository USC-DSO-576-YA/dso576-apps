// Pacific-timezone date helpers (FERPA de-identification plan §2.5). Account-
// linked rows store at most a Pacific DATE — never a time-of-day — so the app
// keeps no clock-precision behavioural trace of a pseudonymous student.
//
// This wave introduces `todayPacificDate` (used by markFirstLogin + minting);
// the other Pacific helpers migrate here in a later wave.

/**
 * Today's date in America/Los_Angeles as `YYYY-MM-DD`. `en-CA` formats to the
 * ISO ordering, so no manual re-assembly (and no UTC drift near midnight).
 */
export function todayPacificDate(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}
