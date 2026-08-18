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

  // Links (2026-08-18). Before this a URL in a help answer was dead text and
  // the reader had to retype it.
  describe("links", () => {
    it("autolinks a bare https URL and shows it without the scheme", () => {
      const el = draw("USC documents it at https://itservices.usc.edu/ai/chatgpt-edu-at-usc for reference.");
      const a = el.querySelector("a")!;
      expect(a.getAttribute("href")).toBe("https://itservices.usc.edu/ai/chatgpt-edu-at-usc");
      expect(a.textContent).toBe("itservices.usc.edu/ai/chatgpt-edu-at-usc");
      expect(el.textContent).toContain("for reference");
    });

    it("opens links in a new tab without handing over the opener", () => {
      const a = draw("see https://example.com/x").querySelector("a")!;
      expect(a.getAttribute("target")).toBe("_blank");
      expect(a.getAttribute("rel")).toBe("noopener noreferrer");
    });

    it("leaves trailing punctuation out of the href", () => {
      const a = draw("Contact https://support.github.com/contact/education.").querySelector("a")!;
      expect(a.getAttribute("href")).toBe("https://support.github.com/contact/education");
    });

    it("does not swallow a comma between two URLs", () => {
      const as = draw("https://code.visualstudio.com/download, https://cli.github.com.").querySelectorAll("a");
      expect(as).toHaveLength(2);
      expect(as[0].getAttribute("href")).toBe("https://code.visualstudio.com/download");
      expect(as[1].getAttribute("href")).toBe("https://cli.github.com");
    });

    it("supports [text](url) when the link text should differ", () => {
      const a = draw("See [the ITS page](https://itservices.usc.edu/ai/) first.").querySelector("a")!;
      expect(a.textContent).toBe("the ITS page");
      expect(a.getAttribute("href")).toBe("https://itservices.usc.edu/ai/");
    });

    // THE important one. This content is full of filenames whose extensions
    // are also real TLDs, so a scheme-less domain matcher would turn half the
    // guide's filenames into broken links.
    it("never linkifies a scheme-less domain — .sh and .py are real TLDs", () => {
      for (const t of [
        "run bash check_setup.sh again",
        "uv run hello.py prints SUCCESS",
        "swap codex.ps1 for uv.ps1",
        "append it to ~/.zprofile",
        "sign in with you@email.com",
        "pick GitHub.com from the menu",
      ]) {
        expect(draw(t).querySelector("a"), t).toBeNull();
      }
    });

    it("leaves a URL inside backticks as code, not a link", () => {
      const el = draw("run `curl https://astral.sh/uv/install.sh | sh`");
      expect(el.querySelector("a")).toBeNull();
      expect(el.querySelector("code")).not.toBeNull();
    });

    it("links a URL written inside bold, and inside a list item", () => {
      const bold = draw("**Check that https://chatgpt.com shows your account**");
      const a = bold.querySelector("strong a")!;
      expect(a, "a URL inside **bold** must still be a link").not.toBeNull();
      expect(a.getAttribute("href")).toBe("https://chatgpt.com");

      const item = draw("- see https://example.com/x for more");
      expect(item.querySelector("li a")).not.toBeNull();
    });

    it("still renders code inside bold literally", () => {
      const el = draw("**run `check_setup.sh` now**");
      expect(el.querySelector("strong code")).not.toBeNull();
      expect(el.querySelector("a")).toBeNull();
    });

    it("does not treat a javascript: URL as a link", () => {
      const el = draw("javascript:alert(1) is not a link");
      expect(el.querySelector("a")).toBeNull();
    });
  });
});
