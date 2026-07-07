import { describe, it, expect } from "vitest";
import { escapeCsv } from "./csv";

// The ONE shared cell escaper (finding: the roster export used plain RFC-4180
// quoting, letting a student named "=HYPERLINK(...)" execute in the
// instructor's Excel). class/csv.ts re-exports this same function; its tests
// cover the same behaviour through that path.

describe("core escapeCsv", () => {
  it("passes plain values through", () => {
    expect(escapeCsv("Ada Lovelace")).toBe("Ada Lovelace");
    expect(escapeCsv(42)).toBe("42");
    expect(escapeCsv(null)).toBe("");
    expect(escapeCsv(undefined)).toBe("");
  });

  it("quotes per RFC-4180", () => {
    expect(escapeCsv("a,b")).toBe('"a,b"');
    expect(escapeCsv('say "hi"')).toBe('"say ""hi"""');
    expect(escapeCsv("line1\nline2")).toBe('"line1\nline2"');
  });

  it("neutralizes spreadsheet formula injection", () => {
    expect(escapeCsv("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(escapeCsv("+1+1")).toBe("'+1+1");
    expect(escapeCsv("-2+3")).toBe("'-2+3");
    expect(escapeCsv("@cmd")).toBe("'@cmd");
    expect(escapeCsv("\tX")).toBe("'\tX");
  });

  it("quotes a guarded value that also contains a comma", () => {
    expect(escapeCsv("=1,2")).toBe("\"'=1,2\"");
  });
});
