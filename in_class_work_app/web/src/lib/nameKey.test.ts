import { describe, it, expect } from "vitest";
import { nameKey } from "./nameKey";

describe("nameKey", () => {
  it("lowercases and trims", () => {
    expect(nameKey("  Ava Martinez  ")).toBe("ava martinez");
  });
  it("collapses internal whitespace", () => {
    expect(nameKey("Ava   Martinez")).toBe("ava martinez");
  });
  it("folds accents (NFKD)", () => {
    expect(nameKey("Ávå Martínez")).toBe("ava martinez");
  });
  it("treats accented and unaccented as the same key", () => {
    expect(nameKey("José")).toBe(nameKey("Jose"));
  });
  it("returns empty for whitespace-only input", () => {
    expect(nameKey("   ")).toBe("");
  });
});
