// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RichText } from "./RichText";

// The setup pathway and the help FAQ author prose as plain strings. They used
// to render with {text}, so `**bold**` and backticks appeared literally and
// blank lines collapsed into one undifferentiated block.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const draw = (text: string) => {
  act(() => root.render(<RichText text={text} />));
  return host;
};

describe("RichText", () => {
  it("renders **bold** and `code` as elements, not literal characters", () => {
    const el = draw("Turn any **VPN OFF** and run `codex --version`.");
    expect(el.querySelector("strong")?.textContent).toBe("VPN OFF");
    expect(el.querySelector("code")?.textContent).toBe("codex --version");
    expect(el.textContent).not.toContain("**");
    expect(el.textContent).not.toContain("`");
  });

  it("splits blank-line-separated prose into paragraphs", () => {
    expect(draw("First para.\n\nSecond para.").querySelectorAll("p")).toHaveLength(2);
  });

  it("REGRESSION: numbered items separated by blank lines are ONE list", () => {
    // Authors write "1. a\n\n2. b". Treating each block on its own produced a
    // fresh <ol> per item, so every item rendered as "1." — which shipped.
    const el = draw("1. first\n\n2. second\n\n3. third");
    expect(el.querySelectorAll("ol")).toHaveLength(1);
    expect(el.querySelectorAll("li")).toHaveLength(3);
  });

  it("merges blank-line-separated bullets into one list too", () => {
    const el = draw("- one\n\n- two");
    expect(el.querySelectorAll("ul")).toHaveLength(1);
    expect(el.querySelectorAll("li")).toHaveLength(2);
  });

  it("does NOT merge a list into the paragraph that introduces it", () => {
    const el = draw("Three rules:\n\n1. one\n\n2. two");
    expect(el.querySelectorAll("p")).toHaveLength(1);
    expect(el.querySelectorAll("li")).toHaveLength(2);
  });

  it("keeps a deliberate single line break inside a paragraph", () => {
    const el = draw("Thanks so much,\nPeng");
    expect(el.querySelectorAll("p")).toHaveLength(1);
    expect(el.querySelectorAll("br")).toHaveLength(1);
  });

  it("renders nothing for empty text", () => {
    expect(draw("   ").firstChild).toBeNull();
  });

  it("never injects raw HTML from authored text", () => {
    const el = draw("<img src=x onerror=alert(1)>");
    expect(el.querySelector("img")).toBeNull();
    expect(el.textContent).toContain("<img");
  });
});
