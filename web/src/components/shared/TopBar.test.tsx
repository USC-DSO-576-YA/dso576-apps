// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import TopBar from "./TopBar";

// The top-bar account menu (Peng, 2026-08-17 — supersedes the 2026-07-27 hide):
// the HANDLE renders inside the OPENED menu so a student can confirm WHICH
// account they are signed into, while the CLOSED bar still says only
// "Logged in" (nothing for a shoulder-surfer or a shared screen). The ACCESS
// CODE is never rendered on the student surface at all.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("next/navigation", () => ({ usePathname: () => "/me" }));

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

async function renderSignedIn() {
  fetchMock.mockResolvedValue(
    jsonResponse(200, {
      ok: true,
      identity: { handle: "S-K4M7X2", section_id: "mon_wed" },
      section_label: "Peng — Mon/Wed 12:30pm",
    })
  );
  await act(async () => root!.render(<TopBar />));
  await act(async () => {
    await Promise.resolve();
  });
}

function whoamiButton(): HTMLButtonElement {
  const btn = host!.querySelector<HTMLButtonElement>("button.whoami");
  if (!btn) throw new Error("signed-in bar did not render");
  return btn;
}

describe("TopBar account menu", () => {
  it("keeps the handle OUT of the closed bar", async () => {
    await renderSignedIn();
    expect(whoamiButton().textContent).toContain("Logged in");
    expect(host!.textContent ?? "").not.toContain("S-K4M7X2");
  });

  it("shows the handle once the menu is opened", async () => {
    await renderSignedIn();
    await act(async () => whoamiButton().click());
    expect(host!.querySelector(".menu-handle")?.textContent).toBe("S-K4M7X2");
    const menu = host!.querySelector(".menu");
    expect(menu?.textContent).toContain("Signed in as");
    expect(menu?.textContent).toContain("Peng — Mon/Wed 12:30pm");
    expect(menu?.textContent).toContain("Sign out");
  });

  it("renders no access code in the menu (the code never reaches this surface)", async () => {
    await renderSignedIn();
    await act(async () => whoamiButton().click());
    const text = host!.textContent ?? "";
    // Both forms — raw, and the XXXX-XXXX-XXXX display form (formatCodeForDisplay).
    expect(text).not.toMatch(/[2-9A-HJKMNP-Z]{12}/);
    expect(text).not.toMatch(/[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}/);
    expect(text).not.toContain("Reveal");
    // /api/auth/me is the only call — no code endpoint is fetched.
    for (const call of fetchMock.mock.calls) {
      expect(String(call[0])).not.toContain("code");
    }
  });

  it("closes the menu on Escape and on an outside click", async () => {
    // The ENTIRE safety argument for showing the handle is that it stays behind
    // the click. If the menu cannot be closed, the handle is effectively always
    // on screen — so both close paths are load-bearing, not cosmetic.
    await renderSignedIn();
    await act(async () => whoamiButton().click());
    expect(host!.querySelector(".menu-handle")).not.toBeNull();

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(host!.querySelector(".menu-handle")).toBeNull();
    expect(host!.textContent ?? "").not.toContain("S-K4M7X2");

    await act(async () => whoamiButton().click());
    expect(host!.querySelector(".menu-handle")).not.toBeNull();
    await act(async () => {
      document.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
    expect(host!.querySelector(".menu-handle")).toBeNull();
  });

  it("shows the preview account's handle and the preview banner", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(200, {
        ok: true,
        identity: { handle: "S-PREVWP", section_id: "mon_wed", is_preview: true },
        section_label: "Peng — Mon/Wed 12:30pm",
      })
    );
    await act(async () => root!.render(<TopBar />));
    await act(async () => {
      await Promise.resolve();
    });
    expect(host!.textContent ?? "").toContain("PREVIEW");
    await act(async () => whoamiButton().click());
    expect(host!.querySelector(".menu-handle")?.textContent).toBe("S-PREVWP");
  });

  it("picks up a sign-in that happens on the current page", async () => {
    // Signed out first, then the SignInCard fires dso:auth-changed.
    fetchMock.mockResolvedValueOnce(jsonResponse(401, { error: "unauthorized" }));
    await act(async () => root!.render(<TopBar />));
    await act(async () => {
      await Promise.resolve();
    });
    expect(host!.querySelector("button.whoami")).toBeNull();

    fetchMock.mockResolvedValue(
      jsonResponse(200, {
        ok: true,
        identity: { handle: "S-K4M7X2", section_id: "mon_wed" },
        section_label: "Peng — Mon/Wed 12:30pm",
      })
    );
    await act(async () => {
      window.dispatchEvent(new Event("dso:auth-changed"));
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(whoamiButton().textContent).toContain("Logged in");
  });

  it("does NOT flash 'Sign in' while the auth check is still in flight", async () => {
    // Regression (found in prod QA, 2026-08-17): the bar defaulted to the
    // signed-OUT affordance during the /api/auth/me round trip, so a signed-in
    // student saw "Sign in" flash on every navigation — it reads as "I've been
    // logged out" on the one day 300 students are learning the app.
    let release: (r: Response) => void = () => {};
    fetchMock.mockImplementation(
      () => new Promise<Response>((res) => {
        release = res;
      })
    );
    await act(async () => root!.render(<TopBar />));
    expect(host!.querySelector("a.signin-btn")).toBeNull();
    expect(host!.textContent ?? "").not.toContain("Sign in");

    await act(async () => {
      release(jsonResponse(401, { error: "unauthorized" }));
      await Promise.resolve();
    });
    expect(host!.querySelector("a.signin-btn")?.textContent).toContain("Sign in");
  });

  it("shows a Sign in link, and no menu, when signed out", async () => {
    fetchMock.mockResolvedValue(jsonResponse(401, { error: "unauthorized" }));
    await act(async () => root!.render(<TopBar />));
    await act(async () => {
      await Promise.resolve();
    });
    expect(host!.querySelector("button.whoami")).toBeNull();
    expect(host!.querySelector(".signin-btn")?.textContent).toContain("Sign in");
  });
});
