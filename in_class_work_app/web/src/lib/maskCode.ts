// Mask an access code to its first character and last two, e.g. "WFG5DBNF" ->
// "W•••••NF". Kept identical across all three DSO-576 apps so a student sees the
// same partial code everywhere and can recognise their own credential at a glance.
export function maskCode(code: string): string {
  if (code.length <= 3) return code;
  return code[0] + "•".repeat(code.length - 3) + code.slice(-2);
}
