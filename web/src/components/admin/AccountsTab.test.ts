import { describe, it, expect } from "vitest";
import { SECTION_MOVE_WARNING } from "./AccountsTab";

// The inline section-move confirmation (AccountRow: first Save arms the
// confirm, the second one saves) must spell out the REAL side effects of
// moving a student between sections — this pins the professor-facing contract.
describe("SECTION_MOVE_WARNING", () => {
  it("names all three side effects of a section move", () => {
    expect(SECTION_MOVE_WARNING).toMatch(/participation is recomputed/i);
    expect(SECTION_MOVE_WARNING).toMatch(/quiz follows the new section's schedule/i);
    expect(SECTION_MOVE_WARNING).toMatch(/repo stays in the old org/i);
    expect(SECTION_MOVE_WARNING).toMatch(/re-provision/i);
  });
});
