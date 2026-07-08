// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import SignInCard from "./SignInCard";

// The "I'm new — get my access code" signup form must mirror the setup
// pathway's AccountStep structure: a PROFESSOR dropdown then a SECTION dropdown
// scoped to that professor. This keeps a section option to just its meeting
// time and stops it from repeating the instructor name (the old single-select
// rendered `label` + ` — ${instructor_name}`, so "Yeganeh — Mon/Wed 11:00am —
// Yeganeh Alimohammadi"). Same raw createRoot/act harness as the other
// component tests; /api/sections is stubbed.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

const SECTIONS_BODY = {
  ok: true,
  instructors: [
    { id: "ps", name: "Peng Shi" },
    { id: "ya", name: "Yeganeh Alimohammadi" },
  ],
  sections: [
    {
      id: "mon_wed",
      label: "Peng — Mon/Wed 12:30pm",
      instructor_id: "ps",
      instructor_name: "Peng Shi",
      github_org: "USC-DSO-576-PS",
      meeting_days: "mon_wed",
      meeting_time: "12:30",
      enrollment_open: true,
    },
    {
      id: "ya_a",
      label: "Yeganeh — Mon/Wed 11:00am",
      instructor_id: "ya",
      instructor_name: "Yeganeh Alimohammadi",
      github_org: "USC-DSO-576-YA",
      meeting_days: "mon_wed",
      meeting_time: "11:00",
      enrollment_open: true,
    },
  ],
};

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
  fetchMock.mockResolvedValue(jsonResponse(200, SECTIONS_BODY));
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
});

const settle = () => act(async () => {});

const findButton = (text: string) =>
  [...host!.querySelectorAll("button")].find((b) => b.textContent!.includes(text))!;

async function enterNewMode() {
  await act(async () => root!.render(<SignInCard />));
  await act(async () => {
    findButton("new").dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  await settle(); // flush the /api/sections fetch
}

describe("SignInCard signup — setup-pathway structure", () => {
  it("shows a Professor dropdown then a Section dropdown (two selects)", async () => {
    await enterNewMode();
    expect(host!.querySelector("#signup-professor")).not.toBeNull();
    expect(host!.querySelector("#signup-section")).not.toBeNull();
    const profOptions = [...host!.querySelectorAll("#signup-professor option")].map(
      (o) => o.textContent
    );
    expect(profOptions).toContain("Peng Shi");
    expect(profOptions).toContain("Yeganeh Alimohammadi");
  });

  it("gates the Section dropdown until a professor is chosen", async () => {
    await enterNewMode();
    const section = host!.querySelector<HTMLSelectElement>("#signup-section")!;
    expect(section.disabled).toBe(true);
  });

  it("section options show the meeting time only — never the repeated instructor name", async () => {
    await enterNewMode();
    const prof = host!.querySelector<HTMLSelectElement>("#signup-professor")!;
    await act(async () => {
      prof.value = "ya";
      prof.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const sectionOptions = [...host!.querySelectorAll("#signup-section option")]
      .map((o) => o.textContent ?? "")
      .filter((t) => t.trim() && !t.includes("Choose"));
    // Only Yeganeh's section is offered, labelled by meeting time...
    expect(sectionOptions).toContain("Mon/Wed 11:00 am");
    // ...and the instructor name never appears in a section option.
    for (const t of sectionOptions) {
      expect(t).not.toContain("Yeganeh");
    }
  });
});
