import { describe, it, expect } from "vitest";
import { groupCommittedByModule } from "./participation";

// Quiz participation column math (plan §6): committed items on the CURRENT
// quiz. The grouping is per (student, module); the roster route picks each
// student's section's current module out of the map.

describe("groupCommittedByModule", () => {
  const attempts = [
    { id: "at1", account_id: "a", module_id: "m1" },
    { id: "at2", account_id: "a", module_id: "m2" },
    { id: "at3", account_id: "b", module_id: "m1" },
  ];

  it("counts committed items per student per module", () => {
    const grouped = groupCommittedByModule(attempts, [
      { attempt_id: "at1" },
      { attempt_id: "at1" },
      { attempt_id: "at2" },
      { attempt_id: "at3" },
    ]);
    expect(grouped.get("a")?.get("m1")).toBe(2);
    expect(grouped.get("a")?.get("m2")).toBe(1);
    expect(grouped.get("b")?.get("m1")).toBe(1);
  });

  it("an attempt with no committed items contributes nothing (opened ≠ worked)", () => {
    const grouped = groupCommittedByModule(attempts, [{ attempt_id: "at3" }]);
    expect(grouped.get("a")).toBeUndefined();
    expect(grouped.get("b")?.get("m1")).toBe(1);
  });

  it("orphan committed rows (unknown attempt) are ignored", () => {
    const grouped = groupCommittedByModule(attempts, [{ attempt_id: "nope" }]);
    expect(grouped.size).toBe(0);
  });
});
