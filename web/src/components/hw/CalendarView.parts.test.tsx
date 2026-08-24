// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { CalendarHeader } from "./CalendarView";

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

describe("CalendarHeader", () => {
  it("links the student's published syllabus in a new tab", async () => {
    await act(async () =>
      root!.render(
        <CalendarHeader syllabusUrl="/syllabi/dso576-fall-2026-section-16315.pdf" />
      )
    );

    const syllabus = Array.from(host!.querySelectorAll("a")).find((link) =>
      link.textContent?.includes("Course syllabus")
    );
    expect(syllabus?.getAttribute("href")).toBe(
      "/syllabi/dso576-fall-2026-section-16315.pdf"
    );
    expect(syllabus?.getAttribute("target")).toBe("_blank");
    expect(syllabus?.getAttribute("rel")).toContain("noreferrer");
    expect(syllabus?.textContent).toContain("opens in a new tab");
  });

  it("omits the syllabus action for an unpublished section", async () => {
    await act(async () => root!.render(<CalendarHeader syllabusUrl={null} />));
    expect(host!.textContent).not.toContain("Course syllabus");
    expect(host!.textContent).toContain("This week’s homework");
  });
});
