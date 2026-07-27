// FULL masking (consolidation plan §3): every character of the access code is
// replaced with a bullet. The only place a raw code is ever revealed is the
// admin console's per-account Reveal (masked by default) — students never see
// their code in-app. This replaces the legacy partial mask (first + last two).
export function maskCode(code: string): string {
  return "•".repeat(code.length);
}
