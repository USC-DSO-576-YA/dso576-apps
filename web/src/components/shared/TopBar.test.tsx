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
    expect(text).not.toMatch(/[2-9A-HJKMNP-Z]{12}/); // no code-shaped string
    expect(text).not.toContain("Reveal");
    // /api/auth/me is the only call — no code endpoint is fetched.
    for (const call of fetchMock.mock.calls) {
      expect(String(call[0])).not.toContain("code");
    }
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
