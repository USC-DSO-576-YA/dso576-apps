import { describe, it, expect } from "vitest";
import { INSTRUCTOR_IDS, isInstructorId, adminPasswordEnvVar } from "./instructors";

// The ONE hardcoded instructor-id config. Admin session scope acceptance
// (auth/session verify → isInstructorId) and the ADMIN_PASSWORD_<ID> login
// mapping both hang off these — pin the exact behavior.

describe("instructors config", () => {
  it("lists the known instructor ids", () => {
    expect(INSTRUCTOR_IDS).toEqual(["ps", "ya"]);
  });

  it("isInstructorId accepts exactly the configured ids", () => {
    for (const id of INSTRUCTOR_IDS) expect(isInstructorId(id)).toBe(true);
  });

  it("isInstructorId rejects everything else (scope 'all' is not an instructor id)", () => {
    expect(isInstructorId("all")).toBe(false);
    expect(isInstructorId("PS")).toBe(false); // case-sensitive: cookies carry lowercase
    expect(isInstructorId("")).toBe(false);
    expect(isInstructorId(null)).toBe(false);
    expect(isInstructorId(undefined)).toBe(false);
    expect(isInstructorId(["ps"])).toBe(false);
    expect(isInstructorId(42)).toBe(false);
  });

  it("adminPasswordEnvVar upper-cases into ADMIN_PASSWORD_<ID>", () => {
    expect(adminPasswordEnvVar("ps")).toBe("ADMIN_PASSWORD_PS");
    expect(adminPasswordEnvVar("ya")).toBe("ADMIN_PASSWORD_YA");
  });
});
