import crypto from "node:crypto";

// Access-code format (PRD §16): 8 chars from an unambiguous alphabet (no 0/O/1/I,
// also dropping L/U). Crockford-flavoured. Uniqueness is enforced by a DB unique
// constraint; callers retry on the (rare) collision.

const ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ"; // 30 symbols
const LENGTH = 8;

export function generateCode(): string {
  let out = "";
  for (let i = 0; i < LENGTH; i++) {
    out += ALPHABET[crypto.randomInt(ALPHABET.length)];
  }
  return out;
}
