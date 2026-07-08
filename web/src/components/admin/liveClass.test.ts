import { describe, it, expect } from "vitest";
import { fmtRemaining, defaultRunLabel, toPreviewField } from "./liveClass";
import type { QuestionField } from "@/lib/class/types";

// Pure Live-Class helpers, testable now that they live outside the component.

describe("fmtRemaining", () => {
  it("formats m:ss, rounding up to the next second", () => {
    expect(fmtRemaining(61_000)).toBe("1:01");
    expect(fmtRemaining(60_500)).toBe("1:01");
    expect(fmtRemaining(5_000)).toBe("0:05");
  });

  it("clamps at 0:00 once expired", () => {
    expect(fmtRemaining(0)).toBe("0:00");
    expect(fmtRemaining(-3_000)).toBe("0:00");
  });
});

describe("defaultRunLabel", () => {
  it("prefixes the slug with today's MM-DD", () => {
    const d = new Date();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    expect(defaultRunLabel("reflection")).toBe(`${mm}-${dd}-reflection`);
  });
});

describe("toPreviewField", () => {
  it("normalizes a text field (size only when short/long; required defaults false)", () => {
    const f = { id: "a", type: "text", label: "Answer", size: "weird" } as unknown as QuestionField;
    expect(toPreviewField(f)).toEqual({
      id: "a",
      type: "text",
      label: "Answer",
      required: false,
      size: null,
      choices: null,
    });
    expect(toPreviewField({ ...f, size: "long", required: true } as QuestionField).size).toBe("long");
  });

  it("keeps only id+text on MCQ choices (nothing extra leaks into the preview)", () => {
    const f = {
      id: "m",
      type: "mcq",
      label: "Pick one",
      required: true,
      choices: [{ id: "a", text: "Yes", correct: true }],
    } as unknown as QuestionField;
    expect(toPreviewField(f).choices).toEqual([{ id: "a", text: "Yes" }]);
  });
});
