import { describe, it, expect } from "vitest";
import { SECTION_MOVE_WARNING } from "./AccountsTab";

// The inline section-move confirmation (AccountRow) must spell out the real
// side effects of moving an account between sections — this pins the
// professor-facing contract. (The identity-era repo/re-provision side effect is
// gone with per-student GitHub provisioning.)
describe("SECTION_MOVE_WARNING", () => {
  it("names the side effects of a section move", () => {
    expect(SECTION_MOVE_WARNING).toMatch(/participation is recomputed/i);
    expect(SECTION_MOVE_WARNING).toMatch(/quiz follows the new section's schedule/i);
  });
});
