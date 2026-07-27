// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import SignInCard from "./SignInCard";

// The code-only SignInCard (FERPA de-identification plan §4.2): no signup, no
// email/GitHub recovery. The CLIENT classifies the entry for helpful copy —
// (1) a handle typed into the code field, (2) an entry with excluded chars —
// WITHOUT hitting the server; a real 12-char code POSTs and an unknown one gets
// the uniform guidance. Plus the "No code / lost your code?" recovery panel.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

let root: Root | null = null;
let host: HTMLElement | null = null;

beforeEach(() => {
  fetchMock.mockReset();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
});

function setInput(value: string) {
  const el = host!.querySelector<HTMLInputElement>("#signin-code")!;
  const setter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    "value"
  )!.set!;
  setter.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

async function submit() {
  const form = host!.querySelector("form")!;
  await act(async () => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  // Flush the fetch-driven state update (error copy) after the async handler.
  await act(async () => {});
}

const errorText = () => host!.querySelector(".error")?.textContent ?? "";

async function render() {
  await act(async () => root!.render(<SignInCard />));
}

describe("SignInCard — code-only sign in", () => {
  it("a handle typed into the code field shows the 'that's your handle' guidance, no request", async () => {
    await render();
    setInput("S-K4M7X2");
    await submit();
    expect(errorText()).toContain("handle");
    expect(errorText()).toContain("not a code");
    expect(errorText()).toContain("access code");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("an entry with excluded characters shows the misread hint, no request", async () => {
    await render();
    setInput("ABCD-EFGH-JKM0");
    await submit();
    expect(errorText()).toContain("never contain 0, O, 1, I, L or U");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("an unknown 12-char code POSTs and surfaces the uniform guidance", async () => {
    fetchMock.mockResolvedValue(jsonResponse(401, { error: "bad_code" }));
    await render();
    setInput("ABCDEFGHJKMN");
    await submit();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0];
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({ code: "ABCDEFGHJKMN" });
    expect(errorText()).toContain("wasn't recognized");
  });

  it("the 'No code / lost your code?' panel expands the exact recovery steps (no in-app reveal)", async () => {
    await render();
    const toggle = [...host!.querySelectorAll("button")].find((b) =>
      b.textContent!.includes("No code")
    )!;
    await act(async () => {
      toggle.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    const steps = [...host!.querySelectorAll(".signin-lost-steps li")].map(
      (li) => li.textContent ?? ""
    );
    expect(steps).toHaveLength(2);
    expect(steps[0]).toContain("DSO-576 access code");
    expect(steps[0]).toContain("junk/quarantine");
    expect(steps[1]).toContain("your instructor");
    // The app never displays the code — no self-reveal step may reappear.
    for (const s of steps) expect(s).not.toContain("Reveal");
  });
});
