// THE identifier layer (FERPA de-identification plan §2.1). PURE — no server
// imports (no node:crypto, no db) — so BOTH the server (identity.ts minting +
// login) AND client components (SignInCard, the admin Accounts UI) can import
// it. The single source of truth for the account HANDLE (public pseudonym) and
// ACCESS CODE (secret credential) lives in
// src/lib/core/fixtures/identifier-fixtures.json; this file MUST agree with
// every `classify_vectors` entry there (identity.test.ts pins that), and the
// Python side (scripts/identifiers.py) mirrors the same fixture.
//
// Handle  = `S-` + 6 chars of the alphabet   (PUBLIC pseudonym; shown to the
//                                              student — top-bar menu, /me,
//                                              setup — and everywhere in admin)
// Code    = 12 chars of the alphabet          (secret; login only, XXXX-XXXX-XXXX)
// Alphabet = 30 unambiguous symbols (no 0/O/1/I/L/U).

/** 30 unambiguous symbols — matches the fixture + the SQL/pgcrypto minter. */
import { CODE_EMAIL_SUBJECT } from "@/content/site";

export const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ";

/** Separators stripped before classification — MIRRORS `separator_regex` in the
 *  shared fixture (identity.test.ts pins the two together; identifiers.py uses
 *  the same string). Not just space+hyphen: a code mailed as XXXX-XXXX-XXXX and
 *  autoformatted by Outlook/iOS, or pasted out of a PDF, arrives with an en
 *  dash, em dash, non-breaking hyphen, minus sign, soft hyphen, zero-width
 *  space or BOM. Those used to fail as `invalid_chars`, showing copy that only
 *  mentions 0/O/1/I/L/U — a student staring at a code that "looks right".
 *  (2026-08-17.) */
export const SEPARATORS = /[\s\u00ad\u200b\ufeff\u2010-\u2015\u2212-]/g;
export const CODE_LENGTH = 12;
export const HANDLE_PREFIX = "S-";
export const HANDLE_BODY_LENGTH = 6;

/** The fully-masked access-code placeholder (CODE_LENGTH bullets) shown before
 *  the real code has been fetched/revealed. Derive every mask from this so the
 *  bullet count can never drift from the real code length. */
export const MASKED_CODE = "•".repeat(CODE_LENGTH);

/** The verbatim guidance copy for an entry containing an excluded character. */
export const BAD_CHARS_MESSAGE =
  "codes never contain 0, O, 1, I, L or U — check for a misread.";

/**
 * The lost-code recovery steps (plan §4.2) — the SINGLE source of truth, shown
 * verbatim in the SignInCard "No code / lost your code?" panel AND the /help
 * "How your account works" article, so both surfaces render identical copy.
 */
// (No in-app self-reveal step: the app never displays the access code to
// anyone — Peng, 2026-07-27. Recovery is the email, or the instructor RE-SENDING
// that same email — there is no other channel, and no new code is minted.)
export const LOST_CODE_STEPS: readonly string[] = [
  `Search your USC email for "${CODE_EMAIL_SUBJECT}" (check junk and quarantine too).`,
  "Still can't find it? Email your instructor from your USC address and ask them to send it again — you'll get that same email a second time.",
];

// ---------------------------------------------------------------------------
// Generation (crypto). Uses the Web Crypto API (globalThis.crypto) — present
// on Node 18+ and every browser — with rejection sampling so the 30-symbol
// draw has NO modulo bias. Only the server actually calls these; keeping them
// here (import-free) means the module stays client-safe.
// ---------------------------------------------------------------------------

function randomChars(n: number): string {
  // Largest multiple of 30 that fits in a byte (240); reject bytes ≥ it.
  const limit = Math.floor(256 / CODE_ALPHABET.length) * CODE_ALPHABET.length;
  const out: string[] = [];
  const buf = new Uint8Array(1);
  while (out.length < n) {
    globalThis.crypto.getRandomValues(buf);
    const b = buf[0];
    if (b >= limit) continue;
    out.push(CODE_ALPHABET[b % CODE_ALPHABET.length]);
  }
  return out.join("");
}

/** A fresh 12-char access code (uniqueness enforced by the DB unique index). */
export function generateCode(): string {
  return randomChars(CODE_LENGTH);
}

/** A fresh `S-XXXXXX` handle (uniqueness enforced by the DB unique index). */
export function generateHandle(): string {
  return HANDLE_PREFIX + randomChars(HANDLE_BODY_LENGTH);
}

// ---------------------------------------------------------------------------
// Classification (the shared normalization spec). See the fixture's _comment
// for the authoritative rules; the vectors are the contract.
// ---------------------------------------------------------------------------

export type IdentifierClass =
  | { kind: "code"; value: string }
  | { kind: "handle"; value: string }
  | { kind: "invalid_chars"; bad_chars: string }
  | { kind: "wrong_shape" };

/**
 * Normalize + classify a hand-entered identifier:
 *   1. trim, uppercase, strip ALL spaces and dashes  → `stripped`
 *   2. any char outside the alphabet → invalid_chars (offenders deduped, in
 *      input order) — REJECTION, never a confusable mapping (the excluded
 *      chars can't appear in stored values, so mapping onto them is meaningless)
 *   3. length 12 → code (value = stripped)
 *   4. handle shapes (body = 6 alphabet chars; prefix tolerance):
 *        len 6            → body = stripped        (a leading S is a BODY char)
 *        len 7, starts S  → body = stripped[1:]
 *        len 8, starts SS → body = stripped[2:]    (doubled prefix)
 *      → handle (value = `S-` + body)
 *   5. anything else → wrong_shape
 * Login accepts ONLY kind=code; the client uses kind=handle / invalid_chars to
 * show the "that's your handle" / bad-character hints (the server stays uniform).
 */
export function classifyIdentifierInput(raw: string): IdentifierClass {
  const stripped = raw.trim().toUpperCase().replace(SEPARATORS, "");

  const bad: string[] = [];
  const seen = new Set<string>();
  for (const ch of stripped) {
    if (!CODE_ALPHABET.includes(ch) && !seen.has(ch)) {
      seen.add(ch);
      bad.push(ch);
    }
  }
  if (bad.length > 0) return { kind: "invalid_chars", bad_chars: bad.join("") };

  if (stripped.length === CODE_LENGTH) return { kind: "code", value: stripped };

  let body: string | null = null;
  if (stripped.length === HANDLE_BODY_LENGTH) body = stripped;
  else if (stripped.length === HANDLE_BODY_LENGTH + 1 && stripped.startsWith("S")) {
    body = stripped.slice(1);
  } else if (stripped.length === HANDLE_BODY_LENGTH + 2 && stripped.startsWith("SS")) {
    body = stripped.slice(2);
  }
  if (body !== null) return { kind: "handle", value: HANDLE_PREFIX + body };

  return { kind: "wrong_shape" };
}

/** Group a 12-char code as `XXXX-XXXX-XXXX` for display (input is normalized). */
export function formatCodeForDisplay(code: string): string {
  const c = code.trim().toUpperCase().replace(/[\s-]/g, "");
  return c.replace(/(.{4})(?=.)/g, "$1-");
}
