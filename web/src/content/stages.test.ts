import { describe, expect, it } from "vitest";
import { getStages } from "./stages";
import { OS } from "./site";

// Expert ("Show all commands") mode drops beginnerOnly stages/steps and the
// body text of steps that have commands or a widget (Pathway.tsx StepView).
// Every step that survives the filter must still render *something* beyond
// its title — a bare header with no content reads as a non-sequitur.
function expertContent(step: {
  body?: string;
  commands?: unknown[];
  whatYouSee?: string;
  didntWork?: string;
  link?: unknown;
  note?: string;
  widget?: string;
}): boolean {
  if (step.commands?.length || step.widget) return true;
  return Boolean(step.body || step.link || step.note || step.whatYouSee || step.didntWork);
}

describe("setup stages content", () => {
  const oses: OS[] = ["mac", "windows", "linux"];

  it.each(oses)("expert mode has no bare step headers (%s)", (os) => {
    const bare = getStages(os)
      .filter((s) => !s.beginnerOnly)
      .flatMap((s) =>
        s.steps
          .filter((st) => !st.beginnerOnly && !expertContent(st))
          .map((st) => `${s.id}/${st.id}`)
      );
    expect(bare).toEqual([]);
  });

  it.each(oses)("every step has a title and stable id (%s)", (os) => {
    for (const s of getStages(os)) {
      for (const st of s.steps) {
        expect(st.id).toBeTruthy();
        expect(st.title).toBeTruthy();
      }
    }
  });

  it.each(oses)("no per-student provisioning / private-repo copy survives (%s)", (os) => {
    const blob = JSON.stringify(getStages(os)).toLowerCase();
    expect(blob).not.toContain("provision");
    expect(blob).not.toContain("your private repo");
    expect(blob).not.toContain("create your private repo");
  });

  it("the account step is a sign-in step (accounts are pre-assigned)", () => {
    const account = getStages("mac")
      .flatMap((s) => s.steps)
      .find((st) => st.id === "account")!;
    expect(account.widget).toBe("account");
    expect(account.body?.toLowerCase()).toContain("sign in to the course app");
  });
});
