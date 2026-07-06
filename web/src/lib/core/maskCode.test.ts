import { describe, it, expect } from "vitest";
import { maskCode } from "./maskCode";

describe("maskCode (FULL masking — plan §3)", () => {
  it("masks EVERY character (no partial reveal)", () => {
    expect(maskCode("WFG5DBNF")).toBe("••••••••");
  });

  it("preserves length but leaks no characters", () => {
    for (const code of ["A", "AB", "ABC", "WFG5DBNF", "23456789"]) {
      const masked = maskCode(code);
      expect(masked).toHaveLength(code.length);
      expect(masked).toBe("•".repeat(code.length));
    }
  });

  it("handles the empty string", () => {
    expect(maskCode("")).toBe("");
  });
});
