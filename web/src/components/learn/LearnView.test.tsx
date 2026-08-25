// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LESSONS } from "@/content/learn";
import LearnView from "./LearnView";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("next/link", () => ({
  default: ({ children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a {...props}>{children}</a>
  ),
}));

let root: Root;
let host: HTMLElement;

beforeEach(() => {
  window.localStorage.clear();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function text(): string {
  return (host.textContent ?? "").replace(/\s+/g, " ").trim();
}

describe("LearnView", () => {
  it("splits Module 1 into five short, single-concept pages", async () => {
    await act(async () => root.render(<LearnView activeLesson="1-4-values" />));
    expect(LESSONS).toHaveLength(5);
    expect(text()).toContain("Python concepts we learn this week");
    expect(text()).toContain("1 Values and types");
    expect(text()).toContain("4 Functions");
    expect(text()).toContain("5 Conditionals");
    expect(text()).not.toContain("6 Rates and meaning");
    expect(text()).toContain("Page 1 of 5");
    expect(text()).toContain("Complete page 1 & continue");
    expect(text()).toContain("Next page");
    expect(text()).not.toContain("bite-sized");
    expect(text()).toContain("Module 1Module 2 (coming soon)");
    expect(text()).not.toContain("Module 3");
  });

  it("keeps functions and conditionals on different pages", async () => {
    await act(async () => root.render(<LearnView activeLesson="1-5-functions" />));
    expect(text()).toContain("4 Functions");
    expect(text()).toContain("A function is a named block of reusable code");
    expect(text()).not.toContain("Python evaluates branches from top to bottom");

    await act(async () => root.render(<LearnView activeLesson="1-5-conditionals" />));
    expect(text()).toContain("5 Conditionals");
    expect(text()).toContain("Python evaluates branches from top to bottom");
    expect(text()).not.toContain("The denominator defines the reference group");
    expect(text()).not.toContain("Next page");
    expect(text()).toContain("End of this prototype");
    expect(text()).toContain("Mark Module 1 complete");
  });

  it("reveals a code cell's output only after Run code is clicked", async () => {
    await act(async () => root.render(<LearnView activeLesson="1-4-values" />));
    expect(text()).not.toContain("4.0 <class 'float'>");
    const run = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find(
      (button) => button.textContent === "Run code"
    );
    expect(run).toBeTruthy();
    await act(async () => run!.click());
    expect(text()).toContain("4.0 <class 'float'>");
    expect(run!.textContent).toBe("Run again");
  });

  it("reveals the expected explanation with an interviewer example", async () => {
    await act(async () => root.render(<LearnView activeLesson="1-4-comparisons" />));
    expect(text()).not.toContain("Expected answer");
    const run = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find(
      (button) => button.textContent === "Run code"
    );
    await act(async () => run!.click());
    expect(text()).toContain("Expected answer");
    expect(text()).toContain("same is False (bool)");
  });

  it("shows both the four-type reference and complete expression table on page 1", async () => {
    await act(async () => root.render(<LearnView activeLesson="1-4-values" />));
    const typeRows = host.querySelectorAll(".learn-core-types-table tbody tr");
    expect(typeRows).toHaveLength(4);
    expect(typeRows[0]?.textContent).toContain('strstring"hello" or \'hello\'');
    expect(typeRows[1]?.textContent).toContain("intinteger7");
    expect(typeRows[2]?.textContent).toContain("floatfloat4.0");
    expect(typeRows[3]?.textContent).toContain("boolBooleanTrue or False");

    const rows = host.querySelectorAll(".learn-expression-table tbody tr");
    expect(rows).toHaveLength(7);
    expect(text()).toContain("Reduce an expression: complete table");
    expect(rows[0]?.textContent).toContain("arithmetic3 + 4→Show answerint");
    expect(rows[1]?.textContent).toContain("division9 / 2→Show answer8 / 2→Show answerfloat");
    expect(rows[2]?.textContent).toContain("int(x) conversionint(4.5)→Show answerint");
    expect(rows[3]?.textContent).toContain("str(x) conversionstr(7)→Show answerstr");
    expect(text()).toContain("repeat / concatenate strings");
    expect(host.querySelectorAll(".learn-expression-table .learn-reveal-button")).toHaveLength(11);
    expect(text()).not.toContain("Four types to recognize");
  });

  it("keeps expression results hidden until the matching answer button is clicked", async () => {
    await act(async () => root.render(<LearnView activeLesson="1-4-values" />));
    const arithmeticRow = host.querySelector(".learn-expression-table tbody tr");
    expect(arithmeticRow?.querySelectorAll("td:nth-child(2) code")).toHaveLength(1);
    const reveal = host.querySelector<HTMLButtonElement>(
      'button[aria-label="Show answer for 3 + 4"]'
    );
    expect(reveal).toBeTruthy();
    await act(async () => reveal!.click());
    expect(arithmeticRow?.querySelectorAll("td:nth-child(2) code")).toHaveLength(2);
    expect(arithmeticRow?.textContent).toContain("3 + 4→7int");
  });

  it("explains the 00-setup interpreter in concrete terms", async () => {
    await act(async () => root.render(<LearnView activeLesson="1-4-values" />));
    const page = text();
    expect(page).toContain(
      "If VS Code asks you to “Select Interpreter”: it is asking which Python interpreter should execute your code."
    );
    expect(page).toContain(
      "choose the option whose path contains dso576/00-setup/.venv. That path is the Python interpreter in the virtual environment created during setup."
    );
    expect(page).toContain("press Ctrl + Enter.");
  });

  it("preserves spaces around inline code in the rendered prose", async () => {
    await act(async () => root.render(<LearnView activeLesson="1-5-functions" />));
    expect(text()).toContain("such as f(g(2)), Python finishes the inner call first.");
    expect(text()).toContain("print shows a value on screen; return sends a value back");

    await act(async () => root.render(<LearnView activeLesson="1-5-conditionals" />));
    expect(text()).toContain("A return statement ends the current function call immediately.");
    expect(text()).not.toContain("Areturn");
  });

  it("uses precise Python terminology throughout the lessons", async () => {
    let allLessonText = "";
    for (const lesson of LESSONS) {
      await act(async () => root.render(<LearnView activeLesson={lesson.slug} />));
      allLessonText += ` ${text()}`;
    }

    expect(allLessonText).toContain("Identify an integer, float, string, and Boolean value.");
    expect(allLessonText).toContain("Dividing two integers with / produces a float");
    expect(allLessonText).toContain("A comparison evaluates to a Boolean value");
    expect(allLessonText).toContain("function definition");
    expect(allLessonText).toContain("argument expression");
    expect(allLessonText).toContain("course virtual environment");
    expect(allLessonText).not.toMatch(/decimal number|number with a decimal|text inside quotes/i);
    expect(allLessonText).not.toMatch(/true\/false|named recipe|number compared with text/i);
    expect(allLessonText).not.toContain("Division always produces a float");
  });

  it("does not show decorative 01 or 02 subsection numbers", async () => {
    for (const lesson of LESSONS) {
      await act(async () => root.render(<LearnView activeLesson={lesson.slug} />));
      expect(host.querySelector(".learn-section-number")).toBeNull();
    }
  });

  it("shows assignment as the final tracing step after operator precedence", async () => {
    await act(async () => root.render(<LearnView activeLesson="1-4-precedence" />));
    const steps = host.querySelectorAll(".learn-ladder li");
    expect(steps).toHaveLength(10);
    expect(text()).toContain(
      "Read a Python expression from the inside out, follow the order of operations, and work from left to right when operations share the same level.",
    );
    expect(steps[9]?.textContent).toContain("=assignment after the right side is evaluated");
    expect(text()).toContain("= is assignment syntax, not a precedence operator.");
  });

  it("includes every exercise and framing label from handout sections 1.4 and 1.5", async () => {
    const expectedByLesson = {
      "1-4-values": ["Try it yourself", "print(8 / 2, type(8 / 2))"],
      "1-4-comparisons": ["An interviewer asks you", "same = qty == label"],
      "1-4-precedence": [
        "Worked example",
        "Pair up",
        "If time - finish at home",
        "slots = 0",
        'code = "3"',
      ],
      "1-5-functions": ["def name(parameter):", "out = bump(1) + bump(bump(2))"],
      "1-5-conditionals": [
        "if condition_1:",
        "Part 1: order",
        "Part 2: elif",
        "rate(30)",
        "If time - finish at home",
        "waive(75)",
      ],
    } as const;

    for (const [lesson, expectedPhrases] of Object.entries(expectedByLesson)) {
      await act(async () =>
        root.render(<LearnView activeLesson={lesson as (typeof LESSONS)[number]["slug"]} />)
      );
      for (const phrase of expectedPhrases) expect(text()).toContain(phrase);
    }
  });

  it("never joins an inline code word to the prose beside it", async () => {
    for (const lesson of LESSONS) {
      await act(async () => root.render(<LearnView activeLesson={lesson.slug} />));
      const inlineCodes = host.querySelectorAll<HTMLElement>(
        "article p code, article dd code, article .learn-rule-list code, article .learn-vscode li code"
      );

      for (const inlineCode of inlineCodes) {
        const before = inlineCode.previousSibling?.textContent ?? "";
        const code = inlineCode.textContent ?? "";
        const after = inlineCode.nextSibling?.textContent ?? "";
        expect(
          /[A-Za-z0-9]$/.test(before) && /^[A-Za-z0-9]/.test(code),
          `${lesson.slug}: missing space before ${code}`
        ).toBe(false);
        expect(
          /[A-Za-z0-9]$/.test(code) && /^[A-Za-z0-9]/.test(after),
          `${lesson.slug}: missing space after ${code}`
        ).toBe(false);
      }
    }
  });
});
