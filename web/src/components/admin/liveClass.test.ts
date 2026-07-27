import { describe, it, expect } from "vitest";
import {
  defaultRunLabel,
  toPreviewField,
  buildSessionDigest,
  type Monitor,
} from "./liveClass";
import type { QuestionField } from "@/lib/class/types";

// Pure Live-Class helpers, testable now that they live outside the component.
// (fmtRemaining moved to @/components/shared/useServerClock with its tests.)

describe("defaultRunLabel", () => {
  it("prefixes the slug with today's MM-DD", () => {
    const d = new Date();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    expect(defaultRunLabel("reflection")).toBe(`${mm}-${dd}-reflection`);
  });
});

describe("buildSessionDigest (the Sessions-table reflection digest)", () => {
  function sub(
    over: Partial<Monitor["submissions"][number]> = {}
  ): Monitor["submissions"][number] {
    return {
      account_id: "s1",
      student_name: "Ada",
      email: null,
      is_preview: false,
      responses: {},
      submitted: true,
      updated_at: "2026-07-07T17:00:00.000Z",
      ...over,
    };
  }
  const FIELDS: Monitor["fields"] = [
    { id: "interesting", type: "text", label: "Most interesting", choices: null, correct_choice: null },
    { id: "confusing", type: "text", label: "Most confusing", choices: null, correct_choice: null },
    {
      id: "pick",
      type: "mcq",
      label: "Pick one",
      choices: [{ id: "a", text: "Yes" }],
      correct_choice: "a",
    },
  ];

  it("keeps only TEXT fields, sorts answers newest first, and drops blanks", () => {
    const digest = buildSessionDigest({
      fields: FIELDS,
      submissions: [
        sub({
          account_id: "s1",
          student_name: "Ada",
          responses: { interesting: "pandas joins", confusing: "  " },
          updated_at: "2026-07-07T17:00:00.000Z",
        }),
        sub({
          account_id: "s2",
          student_name: "Grace",
          responses: { interesting: "list comprehensions", pick: "a" },
          updated_at: "2026-07-07T17:05:00.000Z",
        }),
      ],
    });
    expect(digest.map((f) => f.id)).toEqual(["interesting", "confusing"]); // no MCQ
    expect(digest[0].answers.map((a) => a.student_name)).toEqual(["Grace", "Ada"]); // newest first
    expect(digest[1].answers).toEqual([]); // whitespace-only answer dropped
    expect(digest[1].count).toBe(0);
  });

  it("includes CODE fields (typed answers) alongside text, tagged with their type", () => {
    const digest = buildSessionDigest({
      fields: [
        FIELDS[0],
        { id: "draft", type: "code", label: "Your Python draft", choices: null, correct_choice: null },
        FIELDS[2], // mcq still excluded
      ],
      submissions: [
        sub({ responses: { interesting: "prose", draft: "def f(x):\n    return x", pick: "a" } }),
      ],
    });
    expect(digest.map((f) => f.id)).toEqual(["interesting", "draft"]);
    expect(digest.map((f) => f.type)).toEqual(["text", "code"]);
    expect(digest[1].answers[0].text).toBe("def f(x):\n    return x");
    expect(digest[1].count).toBe(1);
  });

  it("marks preview answers (shown, monitor treatment) but EXCLUDES them from the count", () => {
    const digest = buildSessionDigest({
      fields: [FIELDS[0]],
      submissions: [
        sub({ account_id: "s1", responses: { interesting: "real answer" } }),
        sub({
          account_id: "s-prev",
          student_name: "Peng (preview)",
          is_preview: true,
          responses: { interesting: "instructor testing" },
          updated_at: "2026-07-07T18:00:00.000Z",
        }),
      ],
    });
    expect(digest[0].answers).toHaveLength(2); // preview is shown…
    expect(digest[0].answers[0].is_preview).toBe(true);
    expect(digest[0].count).toBe(1); // …but never counted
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
