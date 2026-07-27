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

  it("the account step is code-OPTIONAL and lives in the course-material stage (Peng 2026-07-27)", () => {
    const stage = getStages("mac").find((s) => s.id === "course-material")!;
    const account = stage.steps.find((st) => st.id === "account")!;
    expect(account.widget).toBe("account");
    // Copy must make clear you can proceed WITHOUT a code (no hard sign-in gate).
    expect(account.body?.toLowerCase()).toContain("without an access code");
    // The account/sign-in step is NEVER a required (essential) step.
    expect(account.essential).not.toBe(true);
  });

  it.each(["mac", "windows", "linux"] as OS[])(
    "the Pre-Course Survey is the LAST required stage (Peng 2026-07-27) (%s)",
    (os) => {
      const stages = getStages(os);
      const surveyIdx = stages.findIndex((s) => s.id === "pre-course-survey");
      expect(surveyIdx).toBe(stages.length - 1); // dead last
      const blob = JSON.stringify(stages[surveyIdx]).toLowerCase();
      expect(blob).toContain("pre-course survey");
      expect(blob).toContain("github username");
    }
  );

  it.each(["mac", "windows", "linux"] as OS[])(
    "stage 6 clones the PUBLIC setup TEST repo (not a course repo) and stage 7 runs the check script (%s)",
    (os) => {
      const stages = getStages(os);
      const py = stages.find((s) => s.id === "python-ai")!;
      const toolchain = py.steps.find((st) => st.id === "course-toolchain")!;
      const blob = JSON.stringify(toolchain).toLowerCase();
      expect(blob).toContain("dso576-setup-test");
      expect(blob).toContain("uv sync");
      expect(blob).toContain("uv run hello.py");
      const verify = stages.find((s) => s.id === "verify")!;
      expect(JSON.stringify(verify).toLowerCase()).toContain("check_setup.sh");
    }
  );

  it.each(["mac", "windows", "linux"] as OS[])(
    "the required stepper has NO optional stage; extras are off-path (%s)",
    (os) => {
      const stages = getStages(os);
      expect(stages.some((s) => s.optional)).toBe(false);
      // Stage 2 makes the ~/dso576 course folder (an early hands-on step).
      const terminal = stages.find((s) => s.id === "terminal")!;
      expect(terminal.steps.some((st) => st.id === "make-folder")).toBe(true);
    }
  );
});
