import { describe, expect, it } from "vitest";
import { getStages, getExtras } from "./stages";
import { HELP_ENTRIES } from "./help";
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
    "the Pre-Course Survey sits after the whole install pathway, immediately before the finish line (Peng 2026-08-16) (%s)",
    (os) => {
      const stages = getStages(os);
      const surveyIdx = stages.findIndex((s) => s.id === "pre-course-survey");
      const verifyIdx = stages.findIndex((s) => s.id === "verify");
      const finishIdx = stages.findIndex((s) => s.id === "course-material");
      // Moved 2026-08-16 (was right after the GitHub account): the laptop is
      // working by the time we ask, so the survey is the last thing they OWE
      // rather than a detour mid-install.
      expect(surveyIdx).toBe(verifyIdx + 1);
      expect(surveyIdx).toBe(finishIdx - 1);
      // The flow still ends on the /hw home-base pointer.
      expect(stages[stages.length - 1].id).toBe("course-material");
      const blob = JSON.stringify(stages[surveyIdx]).toLowerCase();
      expect(blob).toContain("pre-course survey");
      expect(blob).toContain("github username");
    }
  );

  it.each(["mac", "windows", "linux"] as OS[])(
    "stage numbers are 1..N in render order — no gap or repeat after a reorder (%s)",
    (os) => {
      const nums = getStages(os).map((s) => s.num);
      expect(nums).toEqual(nums.map((_, i) => i + 1));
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

  it("the GitHub chapter's forward references match the actual chapter order", () => {
    const stages = getStages("mac");
    const gh = stages.find((s) => s.id === "github-account")!;
    // The username is needed much later (the survey is now the penultimate
    // chapter), so the note must still tell them to write it down and say why.
    const username = gh.steps.find((st) => st.id === "username")!;
    expect(username.note?.toLowerCase()).toContain("pre-course survey");
    // "the next chapter" claims in this stage must be TRUE: with the survey
    // moved to the end, GitHub Education really is the chapter that follows.
    const ghIdx = stages.findIndex((s) => s.id === "github-account");
    expect(stages[ghIdx + 1].id).toBe("github-education");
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
    // These are MARKETPLACE DISPLAY NAMES, and they must match what a student
    // actually sees when they search — verified against the Gallery API
    // 2026-08-17. Both of the old names ("Codex – ChatGPT", "Excel Viewer")
    // matched no real listing, and each ranked a copycat above the genuine
    // extension, defeating the very check this step asks students to make.
    for (const name of [
      "Python",
      "Jupyter",
      "GitHub Copilot",
      "Codex – OpenAI’s coding agent",
      "Spreadsheet Viewer",
    ]) {
      expect(list).toContain(name);
    }
    for (const pub of ["Microsoft", "GitHub", "OpenAI", "MESCIUS"]) {
      expect(list).toContain(pub);
    }
    // The names that no longer exist must never come back.
    expect(list).not.toContain("Codex – ChatGPT");
    expect(list).not.toContain("Excel Viewer");
  });

  it.each(["mac", "windows", "linux"] as OS[])(
    "the extensions step says Copilot is BUILT IN, not something to install (%s)",
    (os) => {
      // 2026-08-22: current VS Code ships Copilot, so a Marketplace search for
      // "GitHub Copilot" finds only "GitHub Copilot Chat", marked Built-in,
      // with no Install button. A student read that as a failure and wrote in.
      // The step must say so where BOTH modes render it (the list is shown in
      // condensed mode; `body` is not) and must name the Chat listing, because
      // that is the string the student is staring at.
      const step = getStages(os)
        .find((s) => s.id === "python-ai")!
        .steps.find((st) => st.id === "extensions")!;
      const copilot = (step.list ?? []).find((it) => it.includes("GitHub Copilot"))!;
      // "Built-in" is the word ON SCREEN, and it is what the copy must hand
      // the student — a version number tells them nothing while they stare at
      // the Marketplace. It is phrased as a CHECK, not "nothing to install",
      // because the standalone GitHub.copilot listing still exists and a
      // pre-1.116 VS Code really does install it (verified 2026-08-22).
      expect(copilot).toContain("Built-in");
      expect(copilot).toContain("GitHub Copilot Chat");
      expect(copilot).toMatch(/look before you install/i);
      expect(copilot.toLowerCase()).not.toContain("nothing to install");
      // Both branches answered where the student is standing.
      expect(step.didntWork?.toLowerCase()).toContain("copilot chat");
      expect(step.didntWork).toContain("Built-in");
      expect(step.didntWork?.toLowerCase()).toContain("install button");
      // The confirmation line used to count five installs; Copilot is not one.
      expect(step.whatYouSee).not.toContain("all five");
      expect(step.whatYouSee).not.toContain("all four");
    }
  );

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

describe("markup only appears in fields that render it", () => {
  // RichText/inlineNodes turn `code` and **bold** into elements — but titles,
  // captions and warning headlines are interpolated raw, so markup authored
  // there ships as literal backticks and asterisks. That is exactly what
  // happened on /setup/extras, which rendered its whole prose raw until
  // 2026-08-17; this test is the cheap half of that fix.
  it.each(["mac", "windows", "linux"] as OS[])("no raw-rendered field has markup (%s)", (os) => {
    const bad: string[] = [];
    const check = (where: string, t?: string) => {
      if (t && (t.includes("**") || t.includes("`"))) bad.push(`${where}: ${t}`);
    };
    for (const stage of [...getStages(os), getExtras(os)]) {
      check(`${stage.id}.title`, stage.title);
      check(`${stage.id}.intro`, stage.intro);
      for (const st of stage.steps) {
        check(`${st.id}.title`, st.title);
        check(`${st.id}.warning.title`, st.warning?.title);
        for (const c of st.commands ?? []) check(`${st.id}.caption`, c.caption);
      }
    }
    expect(bad).toEqual([]);
  });
});

describe("help links point somewhere real, and somewhere right for this OS", () => {
  const oses: OS[] = ["mac", "windows", "linux"];
  const linksOf = (os: OS) =>
    [...getStages(os), getExtras(os)].flatMap((s) =>
      s.steps.filter((st) => st.helpLink).map((st) => ({ step: `${s.id}/${st.id}`, ...st.helpLink! }))
    );

  // types.ts claimed this was "asserted by help.test.ts". It was not — nothing
  // checked it anywhere, so a typo in a helpLink id would have shipped as a
  // link to /help#nothing, which silently opens the FAQ with no answer open.
  it.each(oses)("every helpLink id matches a real FAQ entry (%s)", (os) => {
    const ids = new Set(HELP_ENTRIES.map((e) => e.id));
    const dangling = linksOf(os).filter((l) => !ids.has(l.id));
    expect(dangling).toEqual([]);
  });

  // An OS-scoped FAQ answer must not be offered on another OS's pathway. What
  // shipped (2026-08-17): the macOS and Linux pages both linked the Windows-only
  // "bash is not recognized" and McAfee answers, offering a Mac student the fix
  // for a PowerShell error that cannot happen on a Mac.
  it.each(oses)("no helpLink offers an answer scoped to a different OS (%s)", (os) => {
    const byId = new Map(HELP_ENTRIES.map((e) => [e.id, e]));
    const mismatched = linksOf(os)
      .filter((l) => {
        const entry = byId.get(l.id);
        return entry?.os && !entry.os.includes(os);
      })
      .map((l) => `${l.step} → ${l.id}`);
    expect(mismatched).toEqual([]);
  });
});

describe("condensed mode never drops an OS-critical instruction", () => {
  // Condensed ("Show all commands") mode drops `body` on any step that has
  // commands, keeping only `why`. The chapter-7 check step's body carried a
  // HARD Windows requirement — run it in Git Bash, `bash` is not a PowerShell
  // command — and the step had no `why`, so the condensed Windows page told
  // students to paste `bash check_setup.sh` into PowerShell, where it fails.
  it("the Windows check step states the Git Bash requirement in BOTH modes", () => {
    const step = getStages("windows")
      .find((s) => s.id === "verify")!
      .steps.find((st) => st.id === "check")!;
    // walk mode shows `body`; condensed mode shows `why`. Both must say it.
    expect(step.body?.toLowerCase()).toContain("git bash");
    expect(step.why?.toLowerCase()).toContain("git bash");
  });

  it("mac and linux do NOT mention Git Bash (it is Windows-only)", () => {
    for (const os of ["mac", "linux"] as OS[]) {
      const blob = JSON.stringify(getStages(os)).toLowerCase();
      expect(blob, os).not.toContain("git bash");
      expect(blob, os).not.toContain("powershell");
    }
  });

  // The mkdir that creates ~/dso576 lives in chapter 2. Chapter 6 then runs
  // `cd ~/dso576` and clones into it. When chapter 2 was beginnerOnly the whole
  // chapter vanished from condensed mode, so an experienced student was never
  // told to create the folder the later chapter depends on.
  it.each(["mac", "windows", "linux"] as OS[])(
    "condensed mode still creates the course folder before anything cd's into it (%s)",
    (os) => {
      // Flattened to individual command blocks, in the order condensed mode
      // renders them — the mkdir and the first cd live in the SAME step, so
      // comparing at step granularity would compare a step with itself.
      const codes = getStages(os)
        .filter((s) => !s.beginnerOnly)
        .flatMap((s) =>
          s.steps.filter((st) => !st.beginnerOnly).flatMap((st) => (st.commands ?? []).map((c) => c.code))
        );
      const mkdirAt = codes.findIndex((c) => c.includes("mkdir ~/dso576"));
      const cdAt = codes.findIndex((c) => c.includes("cd ~/dso576"));
      expect(mkdirAt, "no mkdir ~/dso576 survives condensed mode").toBeGreaterThanOrEqual(0);
      expect(mkdirAt).toBeLessThan(cdAt);
    }
  );
});

describe("the free-offer chapter never blocks a student", () => {
  // A student setting up at home CANNOT complete GitHub Education (it requires
  // being on campus), so this chapter must not read as unfinished work. It
  // stays on the pathway — the offers are worth claiming — but counts nothing.
  it.each(["mac", "windows", "linux"] as OS[])(
    "github-education has no essential steps, so it is vacuously complete (%s)",
    (os) => {
      const stage = getStages(os).find((s) => s.id === "github-education")!;
      const essentials = stage.steps.filter((st) => st.essential);
      expect(essentials).toEqual([]);
      // The progress bar and gating both derive from `.every()` over this list,
      // which is true for an empty one — that is what makes skipping harmless.
      expect(essentials.every(() => false)).toBe(true);
    }
  );

  it.each(["mac", "windows", "linux"] as OS[])(
    "it says plainly that both offers are optional (%s)",
    (os) => {
      const stage = getStages(os).find((s) => s.id === "github-education")!;
      const blob = JSON.stringify(stage).toLowerCase();
      expect(blob).toContain("optional");
      expect(blob).toContain("skip");
      // …and that the campus requirement is the reason to defer, not a failure.
      expect(blob).toContain("campus");
    }
  );

  it.each(["mac", "windows", "linux"] as OS[])(
    "the install pathway still has essentials, so this is not a global loss (%s)",
    (os) => {
      const stages = getStages(os);
      const totalEssentials = stages.flatMap((s) =>
        s.steps.filter((st) => st.essential)
      );
      expect(totalEssentials.length).toBeGreaterThan(8);
    }
  );
});

describe("no chapter can hard-block a student", () => {
  // Pathway.tsx: `blocked = hasEssentials(stage) && !complete` disables the
  // "Next:" button, and `complete` needs every essential step ticked. So a
  // chapter whose essentials a student CANNOT satisfy locks the rest of the
  // guide permanently.
  //
  // That is what shipped: the free-offers chapter marked "apply" (GitHub
  // Education) essential, and applying requires being on campus. A student
  // setting up at home could not tick it, so Next stayed disabled and chapters
  // 5-9 were unreachable. Re-adding an essential step there would restore the
  // trap, hence this test.
  const hasEssentials = (s: { steps: { essential?: boolean }[] }) =>
    s.steps.some((st) => st.essential);

  it.each(["mac", "windows", "linux"] as OS[])(
    "the free-offer chapter never disables Next (%s)",
    (os) => {
      const stage = getStages(os).find((s) => s.id === "github-education")!;
      // No essentials => blocked is false regardless of what the student did,
      // and goNext() ACKs the chapter so the next one unlocks.
      expect(hasEssentials(stage)).toBe(false);
    }
  );

});
