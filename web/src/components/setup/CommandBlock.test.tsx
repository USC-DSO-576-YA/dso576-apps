// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { CommandBlock } from "./CommandBlock";

// The Copy button must copy the FULL multi-line command text in one go (Peng,
// 2026-07-27) — the setup pathway groups safely-pasteable commands into a
// single block (plain lines, no "&&"), and pasted multi-line input runs line by
// line in the shell. A partial copy would silently drop a middle step.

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
  vi.restoreAllMocks();
});

describe("CommandBlock copy", () => {
  it("copies every line of a multi-line command block", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    const code = "git clone https://example.com/repo.git\ncd repo\ncode .";
    await act(async () => root!.render(<CommandBlock cmd={{ code, caption: "Do it:" }} />));

    // All three lines render on screen…
    const pre = host!.querySelector("pre")!;
    expect(pre.textContent).toBe(code);

    // …and clicking Copy writes the entire multi-line string, not just one line.
    const btn = host!.querySelector("button.copy") as HTMLButtonElement;
    await act(async () => btn.click());

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(code);
    expect(writeText.mock.calls[0][0].split("\n")).toHaveLength(3);
  });
});
