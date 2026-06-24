// Pure name normalization for de-duping / matching submissions to a roster.
// NFKD accent-folding + collapse internal whitespace + trim + lowercase so
// "Ava  Martínez " and "ava martinez" collapse to the same key.

export function nameKey(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "") // strip combining accents
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}
