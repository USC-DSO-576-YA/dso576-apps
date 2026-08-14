import { describe, expect, it } from "vitest";
import { getStages, getExtras } from "./stages";
import { OS, PRE_COURSE_SURVEY_URL } from "./site";

// Expert ("Show all commands") mode drops beginnerOnly stages/steps and the
// body text of steps that have commands or a widget (Pathway.tsx StepView).
// Every step that survives the filter must still render *something* beyond
// its title — a bare header with no content reads as a non-sequitur.
function expertContent(step: {
  body?: string;
  why?: string;
  list?: unknown[];
  commands?: unknown[];
  whatYouSee?: string;
  didntWork?: string;
  link?: unknown;
  note?: string;
  widget?: string;
}): boolean {
  if (step.commands?.length || step.widget) return true;
  return Boolean(
    step.body ||
      step.why ||
      step.list?.length ||
      step.link ||
      step.note ||
      step.whatYouSee ||
      step.didntWork
  );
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
    "the Pre-Course Survey comes right after the GitHub account, and course-material is the finish line (Peng 2026-07-27) (%s)",
    (os) => {
      const stages = getStages(os);
      const ghIdx = stages.findIndex((s) => s.id === "github-account");
      const surveyIdx = stages.findIndex((s) => s.id === "pre-course-survey");
      // Survey moved early (easy to forget at the end); it sits right after the
      // GitHub account, which is where the username it asks for was just made.
      expect(surveyIdx).toBe(ghIdx + 1);
      // The flow ends on the /hw home-base pointer — "they end with /hw, done".
      expect(stages[stages.length - 1].id).toBe("course-material");
      const blob = JSON.stringify(stages[surveyIdx]).toLowerCase();
      expect(blob).toContain("pre-course survey");
      expect(blob).toContain("github username");
    }
  );

  it.each(["mac", "windows", "linux"] as OS[])(
    "the Pre-Course Survey deep-links the Qualtrics form — no Brightspace anywhere in setup (%s)",
    (os) => {
      const stages = getStages(os);
      const step = stages
        .find((s) => s.id === "pre-course-survey")!
        .steps.find((st) => st.id === "survey")!;
      // The link is the form itself (the old Brightspace link was a homepage
      // the student then had to search). One constant, one edit per term.
      expect(step.link?.href).toBe(PRE_COURSE_SURVEY_URL);
      expect(PRE_COURSE_SURVEY_URL).toMatch(/^https:\/\/usc\.qualtrics\.com\/jfe\/form\/SV_/);
      // The survey moved off Brightspace (2026-08-14): no stale mention may
      // survive anywhere in the pathway, in any OS variant.
      const all = JSON.stringify([...stages, getExtras(os)]).toLowerCase();
      expect(all).not.toContain("brightspace");
    }
  );

  it("the GitHub chapter hands off to the survey (the username is the handoff)", () => {
    const gh = getStages("mac").find((s) => s.id === "github-account")!;
    // Picking the username must tell the student the very next chapter needs it.
    const username = gh.steps.find((st) => st.id === "username")!;
    expect(username.note?.toLowerCase()).toContain("pre-course survey");
    // ...and the email-verify note must NOT still claim the NEXT chapter is
    // GitHub Education — the survey took that slot when it moved earlier.
    const verify = gh.steps.find((st) => st.id === "verify")!;
    expect(verify.note?.toLowerCase()).not.toContain("next chapter");
  });

  it.each(["mac", "windows", "linux"] as OS[])(
    "condensed mode is self-contained: every expert-visible command/widget step carries a title + a why or descriptive body (%s)",
    (os) => {
      // In expert ("Show all commands") mode, `body` is dropped for steps with
      // commands/widget — so each such step must carry a one-line `why` (Peng,
      // 2026-07-27) OR a title that already states the action (install steps).
      const installish = /install|update|check|run|sign in|clone|prove/i;
      const missing = getStages(os)
        .filter((s) => !s.beginnerOnly)
        .flatMap((s) =>
          s.steps
            .filter((st) => !st.beginnerOnly && (st.commands?.length || st.widget))
            .filter((st) => !st.why && !installish.test(st.title))
            .map((st) => `${s.id}/${st.id}`)
        );
      expect(missing).toEqual([]);
    }
  );

  it("the ChatGPT-personal step explains WHY (self-contained in both modes)", () => {
    const step = getStages("mac")
      .find((s) => s.id === "github-education")!
      .steps.find((st) => st.id === "chatgpt-personal")!;
    const body = step.body!.toLowerCase();
    expect(body).toContain("$100");
    expect(body).toContain("separate"); // separate from the USC Edu account
    expect(body).toContain("edu");
  });

  it("the VS Code extensions step names every extension + publisher", () => {
    const step = getStages("mac")
      .find((s) => s.id === "python-ai")!
      .steps.find((st) => st.id === "extensions")!;
    const list = (step.list ?? []).join(" | ");
    for (const name of ["Python", "Jupyter", "GitHub Copilot", "Codex", "Excel Viewer"]) {
      expect(list).toContain(name);
    }
    for (const pub of ["Microsoft", "GitHub", "OpenAI", "MESCIUS"]) {
      expect(list).toContain(pub);
    }
  });

  it.each(["mac", "windows", "linux"] as OS[])(
    "no student-facing command uses '&&' (plain one-command-per-line blocks) (%s)",
    (os) => {
      const codes: string[] = [];
      for (const s of [...getStages(os), getExtras(os)]) {
        for (const st of s.steps) for (const c of st.commands ?? []) codes.push(c.code);
      }
      expect(codes.some((c) => c.includes("&&"))).toBe(false);
    }
  );

  it.each(["mac", "windows", "linux"] as OS[])(
    "stage 6 clones the PUBLIC setup TEST repo (not a course repo) and stage 7 runs the check script (%s)",
    (os) => {
      const stages = getStages(os);
      const py = stages.find((s) => s.id === "python-ai")!;
      const toolchain = py.steps.find((st) => st.id === "course-toolchain")!;
      const blob = JSON.stringify(toolchain).toLowerCase();
      expect(blob).toContain("00-setup");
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
