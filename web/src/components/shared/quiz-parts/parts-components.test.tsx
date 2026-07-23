// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import ChoicePart from "./ChoicePart";
import MultiSelectPart from "./MultiSelectPart";
import TablePart from "./TablePart";
import BlanksPart from "./BlanksPart";
import TextPart from "./TextPart";
import CodePart from "./CodePart";
import type {
  BlanksPartConfig,
  ChoicePartConfig,
  CodePartConfig,
  MultiSelectPartConfig,
  PartReveal,
  TablePartConfig,
  TextPartConfig,
} from "@/lib/quiz/parts";

// One render + interaction test per part component (plan §11), both modes:
// input (onChange fires with the kind's PartAnswer shape; empty clears to
// null) and reveal (marks/expected/model answers from the STORED grade).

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

const render = async (el: React.ReactElement) =>
  act(async () => root!.render(el));

function setInputValue(input: HTMLInputElement | HTMLTextAreaElement, v: string) {
  const proto =
    input instanceof HTMLTextAreaElement
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(input, v);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

// --- choice ----------------------------------------------------------------

const choiceCfg: ChoicePartConfig = {
  id: "a",
  kind: "choice",
  options: [
    { id: "o1", text: "Yes" },
    { id: "o2", text: "No" },
  ],
};

describe("ChoicePart", () => {
  it("input: selecting an option fires onChange with the option id", async () => {
    const onChange = vi.fn();
    await render(
      <ChoicePart qid="q1" part={choiceCfg} value={null} reveal={null} onChange={onChange} />
    );
    const radios = host!.querySelectorAll('input[type="radio"]');
    expect(radios).toHaveLength(2);
    await act(async () => {
      (radios[1] as HTMLInputElement).click();
    });
    expect(onChange).toHaveBeenCalledWith("o2");
  });

  it("reveal: ✓ on the key, ✗ on a wrong pick, rationales shown", async () => {
    const reveal: PartReveal = {
      kind: "choice",
      correct: false,
      correct_option: "o1",
      option_explanations: { o1: "right because", o2: "wrong because" },
      explanation: null,
    };
    await render(<ChoicePart qid="q1" part={choiceCfg} value="o2" reveal={reveal} />);
    expect(host!.querySelector(".choice.correct")!.textContent).toContain("Yes");
    expect(host!.querySelector(".choice.incorrect")!.textContent).toContain("No");
    expect(host!.textContent).toContain("right because");
    expect(host!.textContent).toContain("wrong because");
    expect(host!.querySelectorAll("input")).toHaveLength(0); // read-only
  });
});

// --- multi_select ----------------------------------------------------------

const multiCfg: MultiSelectPartConfig = {
  id: "m",
  kind: "multi_select",
  options: [
    { id: "o1", text: "A" },
    { id: "o2", text: "B" },
    { id: "o3", text: "C" },
  ],
  select_count: 2,
};

describe("MultiSelectPart", () => {
  it("input: 'choose N' hint; toggles build the id array; empty clears to null", async () => {
    const onChange = vi.fn();
    await render(
      <MultiSelectPart qid="q1" part={multiCfg} value={["o1"]} reveal={null} onChange={onChange} />
    );
    expect(host!.textContent).toContain("Choose exactly 2.");
    const boxes = host!.querySelectorAll('input[type="checkbox"]');
    await act(async () => {
      (boxes[2] as HTMLInputElement).click();
    });
    expect(onChange).toHaveBeenCalledWith(["o1", "o3"]);
    await act(async () => {
      (boxes[0] as HTMLInputElement).click(); // untick the only stored pick
    });
    expect(onChange).toHaveBeenCalledWith(null);
  });

  it("input: null select_count reads 'Select all that apply.'", async () => {
    await render(
      <MultiSelectPart
        qid="q1"
        part={{ ...multiCfg, select_count: null }}
        value={null}
        reveal={null}
        onChange={() => {}}
      />
    );
    expect(host!.textContent).toContain("Select all that apply.");
  });

  it("reveal: ✓ every correct option, ✗ wrong picks", async () => {
    const reveal: PartReveal = {
      kind: "multi_select",
      correct: false,
      correct_options: ["o1", "o3"],
      option_explanations: { o1: "in", o2: "out", o3: "in too" },
      explanation: null,
    };
    await render(<MultiSelectPart qid="q1" part={multiCfg} value={["o1", "o2"]} reveal={reveal} />);
    expect(host!.querySelectorAll(".choice.correct")).toHaveLength(2); // o1, o3
    expect(host!.querySelectorAll(".choice.incorrect")).toHaveLength(1); // o2
    expect(host!.textContent).toContain("out");
  });
});

// --- table -----------------------------------------------------------------

const tableCfg: TablePartConfig = {
  id: "t",
  kind: "table",
  columns: [{ header: "Name" }, { header: "Value", align: "right" }],
  rows: [
    [{ text: "`x`" }, { blank: "x_val" }],
    [{ text: "`y`" }, { blank: "y_val" }],
  ],
};

describe("TablePart", () => {
  it("input: given cells static, blank cells inputs; typing merges the cell map", async () => {
    const onChange = vi.fn();
    await render(
      <TablePart qid="q1" part={tableCfg} value={{ y_val: "20" }} reveal={null} onChange={onChange} />
    );
    // Scrolls in its own container on narrow screens.
    expect(host!.querySelector(".table-scroll")).not.toBeNull();
    expect(host!.querySelector("code")!.textContent).toBe("x"); // given cell
    const cell = host!.querySelector('input[aria-label="Answer for x_val"]')! as HTMLInputElement;
    await act(async () => setInputValue(cell, "10"));
    expect(onChange).toHaveBeenCalledWith({ y_val: "20", x_val: "10" });
  });

  it("input: clearing the last cell yields null (empty-cell convention)", async () => {
    const onChange = vi.fn();
    await render(
      <TablePart qid="q1" part={tableCfg} value={{ x_val: "10" }} reveal={null} onChange={onChange} />
    );
    const cell = host!.querySelector('input[aria-label="Answer for x_val"]')! as HTMLInputElement;
    await act(async () => setInputValue(cell, "  "));
    expect(onChange).toHaveBeenCalledWith(null);
  });

  it("input: a pool renders per-cell selects", async () => {
    const pooled = { ...tableCfg, pool: ["10", "20", "does not appear"] };
    await render(<TablePart qid="q1" part={pooled} value={null} reveal={null} onChange={() => {}} />);
    const selects = host!.querySelectorAll("select");
    expect(selects).toHaveLength(2);
    expect(selects[0].textContent).toContain("does not appear");
  });

  it("reveal: per-cell ✓/✗ from the STORED grade, expected on wrong, unused pool listed", async () => {
    const pooled = { ...tableCfg, pool: ["10", "20", "does not appear"] };
    const reveal: PartReveal = {
      kind: "table",
      correct: false,
      cells: { x_val: true, y_val: false },
      expected: { x_val: "10", y_val: "20" },
      unused_pool: ["does not appear"],
      explanation: null,
    };
    await render(
      <TablePart qid="q1" part={pooled} value={{ x_val: "10", y_val: "99" }} reveal={reveal} />
    );
    expect(host!.querySelectorAll(".cell-good")).toHaveLength(1);
    const bad = host!.querySelector(".cell-bad")!;
    expect(bad.textContent).toContain("99");
    expect(bad.textContent).toContain("→ 20"); // expected value
    expect(host!.textContent).toContain("Unused:");
    expect(host!.textContent).toContain("does not appear");
    expect(host!.querySelectorAll("input, select")).toHaveLength(0); // read-only
  });
});

// --- blanks ----------------------------------------------------------------

const blanksCfg: BlanksPartConfig = {
  id: "b",
  kind: "blanks",
  template: "x = {{b1}}\ny = {{b2}}",
  language: "python",
};

describe("BlanksPart", () => {
  it("input: python template renders fenced-code styling with inline inputs", async () => {
    const onChange = vi.fn();
    await render(
      <BlanksPart qid="q1" part={blanksCfg} value={null} reveal={null} onChange={onChange} />
    );
    expect(host!.querySelector("pre.blanks-code")).not.toBeNull();
    const inputs = host!.querySelectorAll("input.blank-input");
    expect(inputs).toHaveLength(2);
    await act(async () => setInputValue(inputs[0] as HTMLInputElement, "3"));
    expect(onChange).toHaveBeenCalledWith({ b1: "3" });
  });

  it("input: prose templates render as running text, not code", async () => {
    await render(
      <BlanksPart
        qid="q1"
        part={{ ...blanksCfg, language: undefined, template: "The answer is {{b1}}." }}
        value={null}
        reveal={null}
        onChange={() => {}}
      />
    );
    expect(host!.querySelector("pre.blanks-code")).toBeNull();
    expect(host!.querySelector("p.blanks-prose")).not.toBeNull();
  });

  it("reveal: per-blank ✓/✗ with expected values from the stored grade", async () => {
    const reveal: PartReveal = {
      kind: "blanks",
      correct: false,
      cells: { b1: true, b2: false },
      expected: { b1: "3", b2: "4" },
      explanation: null,
    };
    await render(<BlanksPart qid="q1" part={blanksCfg} value={{ b1: "3", b2: "9" }} reveal={reveal} />);
    expect(host!.querySelectorAll(".cell-good")).toHaveLength(1);
    expect(host!.querySelector(".cell-bad")!.textContent).toContain("→ 4");
    expect(host!.querySelectorAll("input")).toHaveLength(0);
  });
});

// --- text ------------------------------------------------------------------

const textCfg: TextPartConfig = { id: "w", kind: "text", min_chars: 5 };

describe("TextPart", () => {
  it("input: typing fires onChange; paste is blocked with a notice", async () => {
    const onChange = vi.fn();
    const notify = vi.fn();
    await render(
      <TextPart qid="q1" part={textCfg} value={null} reveal={null} onChange={onChange} notify={notify} />
    );
    const ta = host!.querySelector("textarea")!;
    await act(async () => setInputValue(ta, "beca"));
    expect(onChange).toHaveBeenCalledWith("beca");
    expect(host!.textContent).toContain("Write at least 5 characters (you have 0)");
    await act(async () => {
      ta.dispatchEvent(new Event("paste", { bubbles: true, cancelable: true }));
    });
    expect(notify).toHaveBeenCalled();
  });

  it("reveal: the student's answer + the model answer render", async () => {
    const reveal: PartReveal = {
      kind: "text",
      correct: null,
      model_answer: "The model text.",
      explanation: null,
    };
    await render(<TextPart qid="q1" part={textCfg} value="my answer" reveal={reveal} />);
    expect(host!.textContent).toContain("my answer");
    expect(host!.textContent).toContain("Model answer:");
    expect(host!.textContent).toContain("The model text.");
    expect(host!.querySelectorAll("textarea")).toHaveLength(0);
  });
});

// --- code ------------------------------------------------------------------

const codeCfg: CodePartConfig = {
  id: "k",
  kind: "code",
  starter: "def f(x):\n    ...",
  inputs: "data = [1, 2, 3]",
};

describe("CodePart", () => {
  it("input: shows the copyable inputs box and seeds the editor with the starter", async () => {
    const onChange = vi.fn();
    await render(
      <CodePart qid="q1" part={codeCfg} value={null} reveal={null} onChange={onChange} />
    );
    expect(host!.querySelector(".inputs-box")).not.toBeNull();
    expect(host!.textContent).toContain("data = [1, 2, 3]");
    const ta = host!.querySelector(".code-answer textarea")! as HTMLTextAreaElement;
    expect(ta.value).toContain("def f(x):");
    await act(async () => setInputValue(ta, "def f(x):\n    return x"));
    expect(onChange).toHaveBeenCalledWith("def f(x):\n    return x");
  });

  it("reveal: the student's code and the model answer render read-only", async () => {
    const reveal: PartReveal = {
      kind: "code",
      correct: null,
      model_answer: "return 42",
      explanation: null,
    };
    await render(<CodePart qid="q1" part={codeCfg} value="return 41" reveal={reveal} />);
    expect(host!.textContent).toContain("return 41");
    expect(host!.textContent).toContain("Model answer:");
    expect(host!.textContent).toContain("return 42");
  });
});
