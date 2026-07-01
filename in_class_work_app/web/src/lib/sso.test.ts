import { describe, it, expect } from "vitest";
import { validReturnOrigin } from "./sso";
import { COURSE_APPS } from "./courseApps";

// Copied from practice_quiz_demo/web/src/lib/sso.test.ts — keep in sync.
// Open-redirect guard for GET /api/sso-offer (§A). `return` must be one of the
// SSO-capable course-app origins (quiz + in-class); anything else is rejected.
const ssoOrigins = COURSE_APPS.filter((a) => a.sso).map((a) => new URL(a.href).origin);
const nonSsoOrigin = new URL(COURSE_APPS.find((a) => !a.sso)!.href).origin;

describe("validReturnOrigin (sso-offer open-redirect guard)", () => {
  it("accepts each SSO-capable course-app origin and returns its origin", () => {
    for (const origin of ssoOrigins) {
      expect(validReturnOrigin(origin)).toBe(origin);
      // A path/query on the return is stripped down to the bare origin.
      expect(validReturnOrigin(`${origin}/some/path?x=1`)).toBe(origin);
    }
  });

  it("rejects the non-SSO course app (the setup site)", () => {
    expect(validReturnOrigin(nonSsoOrigin)).toBeNull();
  });

  it("rejects a foreign origin (no open redirect)", () => {
    expect(validReturnOrigin("https://evil.example.com")).toBeNull();
    expect(validReturnOrigin("https://dso576-practice-quiz.vercel.app.evil.com")).toBeNull();
  });

  it("rejects empty / malformed / non-absolute return values", () => {
    expect(validReturnOrigin(null)).toBeNull();
    expect(validReturnOrigin(undefined)).toBeNull();
    expect(validReturnOrigin("")).toBeNull();
    expect(validReturnOrigin("/relative/path")).toBeNull();
    expect(validReturnOrigin("not a url")).toBeNull();
  });
});
