import { describe, it, expect } from "vitest";
import { decideKeydown, type ActiveContext, type AntiCopyRules, type KeyLike } from "./useAntiCopy";

// The anti-copy DECISION logic (pure), pinned for both consumers' exact rules:
// the quiz (closed-book: paste blocked everywhere, inputs-box copy allowed,
// devtools blocked even on the sign-in phase) and class (paste blocked only in
// answer boxes, inputs-box copy allowed — same as quiz — and nothing blocked
// while signed out). These mirror QUIZ_ANTI_COPY_RULES (quiz/messages.ts) and
// CLASS_ANTI_COPY_RULES (StudentLive).

const QUIZ: AntiCopyRules = {
  allowCopyCutInInputsBox: true,
  blockPaste: "everywhere",
  devtoolsWhenDisabled: true,
};
const CLASS: AntiCopyRules = {
  allowCopyCutInInputsBox: true,
  blockPaste: "textarea-only",
};

const NOWHERE: ActiveContext = {
  inTextarea: false,
  inCodeEditor: false,
  selectionInInputsBox: false,
};

function key(k: string, mods: Partial<KeyLike> = {}): KeyLike {
  return { key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods };
}
const ctrl = (k: string, mods: Partial<KeyLike> = {}) => key(k, { ctrlKey: true, ...mods });
const cmd = (k: string, mods: Partial<KeyLike> = {}) => key(k, { metaKey: true, ...mods });

describe("devtools combos", () => {
  const combos = [
    key("F12"),
    ctrl("I", { shiftKey: true }),
    ctrl("j", { shiftKey: true }),
    cmd("c", { shiftKey: true }),
  ];

  it("are blocked when enabled (both areas)", () => {
    for (const rules of [QUIZ, CLASS]) {
      for (const e of combos) expect(decideKeydown(e, NOWHERE, rules, true)).toBe("devtools");
    }
  });

  it("quiz keeps blocking them on the sign-in phase; class lets them through signed out", () => {
    for (const e of combos) {
      expect(decideKeydown(e, NOWHERE, QUIZ, false)).toBe("devtools");
      expect(decideKeydown(e, NOWHERE, CLASS, false)).toBeNull();
    }
  });

  it("ctrl+shift with a non-devtools letter is not a devtools combo", () => {
    expect(decideKeydown(ctrl("k", { shiftKey: true }), NOWHERE, QUIZ, true)).toBeNull();
  });
});

describe("copy / cut (⌘/Ctrl-C, ⌘/Ctrl-X)", () => {
  it("blocked on the question surface", () => {
    for (const rules of [QUIZ, CLASS]) {
      expect(decideKeydown(ctrl("c"), NOWHERE, rules, true)).toBe("copy");
      expect(decideKeydown(cmd("x"), NOWHERE, rules, true)).toBe("cut");
    }
  });

  it("allowed inside an answer textarea (students copy their own words out)", () => {
    const ctx = { ...NOWHERE, inTextarea: true };
    for (const rules of [QUIZ, CLASS]) {
      expect(decideKeydown(ctrl("c"), ctx, rules, true)).toBeNull();
      expect(decideKeydown(ctrl("x"), ctx, rules, true)).toBeNull();
    }
  });

  it("inputs-box selection: BOTH areas allow copying the provided inputs (run them locally)", () => {
    const ctx = { ...NOWHERE, selectionInInputsBox: true };
    expect(decideKeydown(ctrl("c"), ctx, QUIZ, true)).toBeNull();
    expect(decideKeydown(ctrl("c"), ctx, CLASS, true)).toBeNull();
    expect(decideKeydown(cmd("x"), ctx, CLASS, true)).toBeNull();
  });

  it("shift/alt variants fall through (browser shortcuts stay usable)", () => {
    expect(decideKeydown(ctrl("x", { shiftKey: true }), NOWHERE, QUIZ, true)).toBeNull();
    expect(decideKeydown(ctrl("c", { altKey: true }), NOWHERE, CLASS, true)).toBeNull();
  });

  it("nothing is blocked while disabled (sign-in gate)", () => {
    expect(decideKeydown(ctrl("c"), NOWHERE, QUIZ, false)).toBeNull();
    expect(decideKeydown(ctrl("c"), NOWHERE, CLASS, false)).toBeNull();
  });
});

describe("paste (⌘/Ctrl-V)", () => {
  it("quiz: blocked everywhere, with the code-editor variant in .code-answer", () => {
    expect(decideKeydown(ctrl("v"), NOWHERE, QUIZ, true)).toBe("paste");
    expect(decideKeydown(ctrl("v"), { ...NOWHERE, inTextarea: true }, QUIZ, true)).toBe("paste");
    expect(
      decideKeydown(cmd("v"), { ...NOWHERE, inCodeEditor: true }, QUIZ, true)
    ).toBe("pasteCode");
  });

  it("class: blocked only inside answer textareas, allowed everywhere else", () => {
    expect(decideKeydown(ctrl("v"), { ...NOWHERE, inTextarea: true }, CLASS, true)).toBe("paste");
    expect(decideKeydown(ctrl("v"), NOWHERE, CLASS, true)).toBeNull();
  });

  it("class: the code editor (a textarea inside .code-answer) gets the pasteCode variant", () => {
    expect(
      decideKeydown(cmd("v"), { ...NOWHERE, inTextarea: true, inCodeEditor: true }, CLASS, true)
    ).toBe("pasteCode");
  });
});

describe("plain typing", () => {
  it("unmodified keys and plain letters always pass", () => {
    for (const rules of [QUIZ, CLASS]) {
      expect(decideKeydown(key("c"), NOWHERE, rules, true)).toBeNull();
      expect(decideKeydown(key("Enter"), NOWHERE, rules, true)).toBeNull();
      expect(decideKeydown(ctrl("a"), NOWHERE, rules, true)).toBeNull(); // select-all stays
    }
  });
});
