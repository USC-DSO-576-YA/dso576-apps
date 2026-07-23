// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import QuestionField from "./QuestionField";
import type { ClientField } from "@/lib/class/types";

// The shared in-class answer field (/class + admin previews), one render +
// interaction test per kind (the parts-components.test.tsx idiom): text →
// textarea, mcq → radios, code → the shared CodeAnswer editor (paste blocked
// by its own onPaste handler, surfaced through onPasteBlocked).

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

const render = async (el: React.ReactElement) => act(async () => root!.render(el));

function field(over: Partial<ClientField> = {}): ClientField {
  return {
    id: "f1",
    type: "text",
    label: "Your response",
    required: true,
    size: null,
    choices: null,
    ...over,
  };
}

describe("QuestionField", () => {
  it("text: renders a labelled textarea and fires onChange", async () => {
    const onChange = vi.fn();
    await render(
      <QuestionField field={field()} value="" onChange={onChange} disabled={false} />
    );
    const ta = host!.querySelector("textarea")! as HTMLTextAreaElement;
    expect(ta).not.toBeNull();
    expect(host!.textContent).toContain("Your response");
    expect(host!.querySelector(".error")).not.toBeNull(); // required *
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")!
      .set!.call(ta, "my answer");
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    expect(onChange).toHaveBeenCalledWith("f1", "my answer");
  });

  it("mcq: renders radios and fires onChange with the choice id", async () => {
    const onChange = vi.fn();
    await render(
      <QuestionField
        field={field({
          type: "mcq",
          choices: [
            { id: "a", text: "Yes" },
            { id: "b", text: "No" },
          ],
        })}
        value=""
        onChange={onChange}
        disabled={false}
      />
    );
    const radios = host!.querySelectorAll('input[type="radio"]');
    expect(radios).toHaveLength(2);
    await act(async () => {
      (radios[1] as HTMLInputElement).click();
    });
    expect(onChange).toHaveBeenCalledWith("f1", "b");
  });

  it("code: renders the shared CodeAnswer editor (same label/required markup) and fires onChange", async () => {
    const onChange = vi.fn();
    await render(
      <QuestionField
        field={field({ type: "code", label: "Your Python draft" })}
        value=""
        onChange={onChange}
        disabled={false}
      />
    );
    expect(host!.textContent).toContain("Your Python draft");
    expect(host!.querySelector(".error")).not.toBeNull(); // required * intact
    const ta = host!.querySelector(".code-answer textarea")! as HTMLTextAreaElement;
    expect(ta).not.toBeNull();
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")!
      .set!.call(ta, "def f(x):\n    return x");
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    expect(onChange).toHaveBeenCalledWith("f1", "def f(x):\n    return x");
  });

  it("code: a paste is blocked and reported through onPasteBlocked", async () => {
    const onPasteBlocked = vi.fn();
    await render(
      <QuestionField
        field={field({ type: "code" })}
        value=""
        onChange={() => {}}
        disabled={false}
        onPasteBlocked={onPasteBlocked}
      />
    );
    const ta = host!.querySelector(".code-answer textarea")!;
    await act(async () => {
      ta.dispatchEvent(new Event("paste", { bubbles: true, cancelable: true }));
    });
    expect(onPasteBlocked).toHaveBeenCalledTimes(1);
  });

  it("code: disabled renders the editor read-only", async () => {
    await render(
      <QuestionField
        field={field({ type: "code" })}
        value="print(1)"
        onChange={() => {}}
        disabled
      />
    );
    expect(host!.querySelector(".code-answer.readonly")).not.toBeNull();
    const ta = host!.querySelector(".code-answer textarea") as HTMLTextAreaElement;
    expect(ta.readOnly).toBe(true);
  });
});
