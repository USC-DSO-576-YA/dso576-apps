import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import PromptView from "./PromptView";

// Proves prompts are rendered as real Markdown (GFM tables, code, lists, bold),
// not shown as raw text. Mirrors what the browser renders client-side.
describe("PromptView markdown rendering", () => {
  it("renders a GFM table to <table>", () => {
    const md =
      "Sample input:\n\n| order_id | amount |\n|---|---|\n| 1 | 100.0 |\n| 2 | 50.0 |\n";
    const html = renderToStaticMarkup(<PromptView text={md} />);
    expect(html).toContain("<table");
    expect(html).toContain("<th");
    expect(html).toContain("order_id");
    expect(html).not.toContain("|---|"); // raw table syntax must be gone
  });

  it("renders fenced code to a Python-highlighted <pre><code>", () => {
    const md = "What prints?\n\n```python\nprint(2 ** 3)\n```\n";
    const html = renderToStaticMarkup(<PromptView text={md} />);
    expect(html).toContain("<pre");
    expect(html).toContain('class="language-python"');
    expect(html).toContain('class="token'); // syntax highlighting applied
    expect(html).toContain("print"); // code text present (inside token spans)
    expect(html).not.toContain("```"); // fence markers must be gone
    expect(html).not.toContain('node='); // react-markdown node prop not leaked
  });

  it("renders bold and lists", () => {
    const md = "**Important:** check these\n\n- first\n- second\n";
    const html = renderToStaticMarkup(<PromptView text={md} />);
    expect(html).toContain("<strong");
    expect(html).toContain("<li");
    expect(html).not.toContain("**Important:**");
  });
});
