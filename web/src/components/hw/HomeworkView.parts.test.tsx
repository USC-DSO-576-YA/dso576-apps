// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { WeekView } from "./HomeworkView";

// The /hw week block (plan §2.3/§4.4): the shared COURSE repo — clone command +
// View-on-GitHub + Download-ZIP — plus instructions, due items, and the
// always-shown private-week note. NO per-student repo concept survives.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLElement | null = null;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
});

const HW = {
  section_id: "ya_a",
  quiz_number: 3,
  clone_repo: "USC-DSO-576-YA/03-frame",
  links: {
    github_url: "https://github.com/USC-DSO-576-YA/03-frame",
    clone_url: "https://github.com/USC-DSO-576-YA/03-frame.git",
    zip_url: "https://github.com/USC-DSO-576-YA/03-frame/archive/refs/heads/main.zip",
  },
  gradescope_url: "https://www.gradescope.com/courses/1364142/assignments/8455924",
  instructions_md: "Do the exercises.",
  due_items: ["Practice Quiz 3"],
};

describe("HomeworkView WeekView", () => {
  it("shows the stepwise clone block, a GitHub link, a Download-ZIP link and the private-week note", async () => {
    await act(async () => root!.render(<WeekView hw={HW} dueText={null} />));
    const text = host!.textContent ?? "";

    // Stepwise hand-holding: cd into the course folder, pwd check, clone, cd in,
    // open in VS Code.
    expect(text).toContain("cd ~/dso576");
    expect(text).toContain("/dso576"); // the pwd check
    // Clone command uses the shared repo's clone URL (no per-student name).
    expect(text).toContain("git clone https://github.com/USC-DSO-576-YA/03-frame.git");
    // cd into the repo folder derived from clone_repo, then open in VS Code.
    expect(text).toContain("cd 03-frame");
    expect(text).toContain("code .");

    const links = Array.from(host!.querySelectorAll("a")).map((a) => a.getAttribute("href"));
    expect(links).toContain("https://github.com/USC-DSO-576-YA/03-frame"); // View on GitHub
    expect(links).toContain(
      "https://github.com/USC-DSO-576-YA/03-frame/archive/refs/heads/main.zip"
    ); // Download ZIP

    const gradescope = host!.querySelector<HTMLAnchorElement>(".hw-gradescope-cta");
    expect(gradescope?.textContent).toContain("Submit on Gradescope");
    expect(gradescope?.href).toBe(
      "https://www.gradescope.com/courses/1364142/assignments/8455924"
    );
    expect(gradescope?.target).toBe("_blank");
    expect(gradescope?.rel).toContain("noreferrer");

    // The always-shown private-week note.
    expect(text).toContain("accepted your org invite");
    // The document structure presents the deadline as context, not as a fake
    // second step, and the three commands remain a real ordered procedure.
    expect(host!.querySelector('aside[aria-labelledby="hw-due-title"]')).not.toBeNull();
    expect(host!.querySelector('section[aria-labelledby="hw-repo-title"]')).not.toBeNull();
    expect(host!.querySelectorAll(".hw-command-list > li")).toHaveLength(3);
    const copyLabels = Array.from(host!.querySelectorAll(".hw-cmdline-copy")).map((button) =>
      button.getAttribute("aria-label")
    );
    expect(new Set(copyLabels).size).toBe(3);
    // No per-student repo language survives.
    expect(text).not.toMatch(/your repo|not yet created|provision/i);
  });

  it("with no clone_repo set: shows a 'not posted yet' note, no clone command", async () => {
    await act(async () =>
      root!.render(<WeekView hw={{ ...HW, clone_repo: null, links: null }} dueText={null} />)
    );
    const text = host!.textContent ?? "";
    expect(text).toContain("hasn’t been posted yet");
    expect(text).not.toContain("git clone");
    // The private-week note still shows.
    expect(text).toContain("accepted your org invite");
  });

  it("with no Gradescope URL: omits the submission action", async () => {
    await act(async () =>
      root!.render(<WeekView hw={{ ...HW, gradescope_url: null }} dueText={null} />)
    );
    expect(host!.querySelector(".hw-gradescope-cta")).toBeNull();
    expect(host!.textContent).not.toContain("Submit on Gradescope");
  });

  it("shows the exact homework deadline without claiming it is class start", async () => {
    await act(async () =>
      root!.render(<WeekView hw={HW} dueText="Mon, Sep 14, 11:00 am" />)
    );
    expect(host!.textContent).toContain("Due before Mon, Sep 14, 11:00 am.");
    expect(host!.textContent).not.toContain("start of class");
  });
});
