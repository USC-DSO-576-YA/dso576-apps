// FULL masking (consolidation plan §3): every character of the access code is
// replaced with a bullet — the raw code is only ever shown on an explicit
// [Show] click (fetched on demand via GET /api/auth/my-code) or once at signup.
// This replaces the legacy partial mask (first + last two visible).
export function maskCode(code: string): string {
  return "•".repeat(code.length);
}
