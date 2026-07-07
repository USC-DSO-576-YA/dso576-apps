// The ONE CSV cell escaper. Every CSV the app emits (roster export, per-session
// class export) contains student-controlled text (names, GitHub usernames,
// free-text answers) that an instructor opens in Excel/Sheets — so RFC-4180
// quoting alone is not enough: a leading =, +, -, @, tab or CR triggers
// formula evaluation. Both exporters MUST route cells through this.

/** Quote one field per RFC-4180 and neutralize spreadsheet formula injection. */
export function escapeCsv(value: unknown): string {
  let s = value == null ? "" : String(value);
  // Formula-injection guard: prefix a would-be formula with a single quote.
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  if (/[",\n\r]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}
