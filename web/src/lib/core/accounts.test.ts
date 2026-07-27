import { describe, it, expect } from "vitest";
import { toCsv } from "./accounts";

// core/accounts pure-logic tests. After de-identification the module's writes
// are all DB-backed (scope enforcement is covered at the route level); the one
// remaining pure export is the CSV renderer, which must keep the RFC-4180 +
// formula-injection guarantees free-text cells rely on.

describe("toCsv", () => {
  it("renders headers + escaped cells", () => {
    const csv = toCsv(
      [
        { header: "handle", get: (r: { h: string }) => r.h },
        { header: "note", get: () => 'say "hi", ok' },
      ],
      [{ h: "S-AAA111" }]
    );
    expect(csv).toBe('handle,note\nS-AAA111,"say ""hi"", ok"\n');
  });

  it("neutralizes formula injection in free-text cells (core escapeCsv)", () => {
    const csv = toCsv(
      [{ header: "reasons", get: (r: { n: string }) => r.n }],
      [{ n: '=HYPERLINK("https://evil","x")' }]
    );
    // The would-be formula is prefixed with a quote (and RFC-4180 quoted).
    expect(csv.split("\n")[1].startsWith("\"'=")).toBe(true);
  });
});
