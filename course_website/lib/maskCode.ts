// Mask an access code to its first character and last two, e.g. "WFG5DBNF" ->
// "W•••••NF". Shared by the sticky banner and the onboarding-complete card so
// the reveal-on-click behaviour is identical everywhere the code appears.
export function maskCode(code: string): string {
  if (code.length <= 3) return code;
  return code[0] + "•".repeat(code.length - 3) + code.slice(-2);
}
