// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import SignInCard from "./SignInCard";
import { CODE_EMAIL_SUBJECT } from "@/content/site";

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

  it("an entry with excluded characters shows the misread hint AND names them", async () => {
    await render();
    setInput("ABCD-EFGH-JKM0");
    await submit();
    expect(errorText()).toContain("never contain 0, O, 1, I, L or U");
    // The offending character is named — the classifier computes it and the
    // card used to discard it (2026-08-17).
    expect(errorText()).toContain("Check the character");
    expect(errorText()).toContain("0");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("accepts a code whose dashes were autoformatted by a mail client", async () => {
    // Outlook/iOS turn "ABCD-EFGH-JKMN" into an EN DASH; a PDF paste can carry
    // a non-breaking hyphen or a zero-width space. All of these used to be
    // rejected as invalid_chars — with copy that only mentions 0/O/1/I/L/U.
    for (const typed of [
      "ABCD\u2013EFGH\u2013JKMN", // en dash
      "ABCD\u2014EFGH\u2014JKMN", // em dash
      "ABCD\u2011EFGH\u2011JKMN", // non-breaking hyphen
      "ABCD\u2212EFGH\u2212JKMN", // minus sign
      "ABCD\u200bEFGH\u00a0JKMN", // zero-width space + NBSP
    ]) {
      fetchMock.mockReset();
      fetchMock.mockResolvedValue(jsonResponse(401, { error: "bad_code" }));
      await render();
      setInput(typed);
      await submit();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [, init] = fetchMock.mock.calls[0];
      expect(JSON.parse((init as RequestInit).body as string)).toEqual({
        code: "ABCDEFGHJKMN",
      });
    }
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

  it("a 500 server_error response shows the server-error copy, not the uniform bad-code copy (2026-08-18)", async () => {
    // A server outage must not read as "your code is wrong" — with 250
    // students signing in at once, an outage would otherwise look like a
    // mass code failure.
    fetchMock.mockResolvedValue(jsonResponse(500, { error: "server_error" }));
    await render();
    setInput("ABCDEFGHJKMN");
    await submit();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(errorText()).toContain("isn't your code");
    expect(errorText()).not.toContain("wasn't recognized");
  });

  it("a 401 bad_code response still shows the uniform 'wasn't recognized' copy (enumeration resistance)", async () => {
    fetchMock.mockResolvedValue(jsonResponse(401, { error: "bad_code" }));
    await render();
    setInput("ABCDEFGHJKMN");
    await submit();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(errorText()).toContain("wasn't recognized");
  });

  it("pasting the whole email line shows the 'more than just the code' hint, not the bad-chars hint, and never hits the network (2026-08-18)", async () => {
    await render();
    setInput("Access code: ABCD-EFGH-JKMN");
    await submit();
    expect(errorText()).toContain("more than just the code");
    expect(errorText()).not.toContain("never contain 0, O, 1, I, L or U");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a normal valid 12-character code still submits and signs in (regression guard)", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(200, { ok: true, identity: { handle: "S-K4M7X2" } })
    );
    const onSignedIn = vi.fn();
    await act(async () => root!.render(<SignInCard onSignedIn={onSignedIn} />));
    setInput("ABCD-EFGH-JKMN");
    await submit();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0];
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({
      code: "ABCDEFGHJKMN",
    });
    expect(onSignedIn).toHaveBeenCalledTimes(1);
    expect(errorText()).toBe("");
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
    expect(steps[0]).toContain(CODE_EMAIL_SUBJECT);
    expect(steps[0]).toContain("junk");
    expect(steps[0]).toContain("quarantine");
    // Step 2 is a RE-SEND of the same email, not a new code (Peng mints once).
    expect(steps[1]).toContain("your instructor");
    expect(steps[1]).toContain("send it again");
    expect(steps[1]).not.toContain("new code");
    // The app never displays the code — no self-reveal step may reappear.
    for (const s of steps) expect(s).not.toContain("Reveal");
  });
});
