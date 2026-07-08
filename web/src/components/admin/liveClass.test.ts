import { describe, it, expect } from "vitest";
import {
  defaultRunLabel,
  toPreviewField,
  buildSessionDigest,
  mergeMonitor,
  type Monitor,
  type MonitorPayload,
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
      student_id: "s1",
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
          student_id: "s1",
          student_name: "Ada",
          responses: { interesting: "pandas joins", confusing: "  " },
          updated_at: "2026-07-07T17:00:00.000Z",
        }),
        sub({
          student_id: "s2",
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

  it("marks preview answers (shown, monitor treatment) but EXCLUDES them from the count", () => {
    const digest = buildSessionDigest({
      fields: [FIELDS[0]],
      submissions: [
        sub({ student_id: "s1", responses: { interesting: "real answer" } }),
        sub({
          student_id: "s-prev",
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

describe("mergeMonitor (the incremental submissions-poll merge)", () => {
  function sub(
    id: string,
    updated: string,
    over: Partial<Monitor["submissions"][number]> = {}
  ): Monitor["submissions"][number] {
    return {
      student_id: id,
      student_name: id,
      email: null,
      is_preview: false,
      responses: { response: `${id}@${updated}` },
      submitted: false,
      updated_at: updated,
      ...over,
    };
  }
  function payload(over: Partial<MonitorPayload> = {}): MonitorPayload {
    return {
      fields: [{ id: "response", type: "text", label: "Your response", choices: null, correct_choice: null }],
      section_id: "mon_wed",
      submissions: [],
      submitted_count: 0,
      non_submitters: [],
      roster_count: 10,
      incremental: false,
      cursor: null,
      total: 0,
      ...over,
    };
  }

  it("a full payload replaces outright", () => {
    const full = payload({ submissions: [sub("ada", "T1")], total: 1, cursor: "T1" });
    const prev = payload({ submissions: [sub("old", "T0")], total: 1 });
    expect(mergeMonitor(prev, full)).toEqual({ monitor: full, needsFull: false });
    expect(mergeMonitor(null, full).needsFull).toBe(false);
  });

  it("an incremental payload upserts changed rows by student_id, ordered by updated_at asc", () => {
    const prev = payload({
      submissions: [sub("ada", "2026-07-08T10:01:00Z"), sub("bea", "2026-07-08T10:02:00Z")],
      total: 2,
    });
    const inc = payload({
      incremental: true,
      cursor: "2026-07-08T10:03:00Z",
      total: 3,
      submitted_count: 3,
      // ada edited (newer row) + cid is brand new; bea unchanged (not re-sent).
      submissions: [sub("cid", "2026-07-08T10:03:00Z"), sub("ada", "2026-07-08T10:02:30Z")],
    });
    const { monitor, needsFull } = mergeMonitor(prev, inc);
    expect(needsFull).toBe(false);
    expect(monitor.submissions.map((s) => s.student_id)).toEqual(["bea", "ada", "cid"]);
    expect(monitor.submissions[1].responses.response).toBe("ada@2026-07-08T10:02:30Z");
    // Counts/non-submitters come from the payload (server-authoritative).
    expect(monitor.submitted_count).toBe(3);
  });

  it("re-sent boundary rows merge idempotently (GTE cursor)", () => {
    const prev = payload({ submissions: [sub("ada", "T1")], total: 1 });
    const inc = payload({ incremental: true, cursor: "T1", total: 1, submissions: [sub("ada", "T1")] });
    const { monitor, needsFull } = mergeMonitor(prev, inc);
    expect(needsFull).toBe(false);
    expect(monitor.submissions).toHaveLength(1);
  });

  it("flags needsFull when the merged size drifts from the server total (reset)", () => {
    const prev = payload({ submissions: [sub("ada", "T1"), sub("bea", "T2")], total: 2 });
    // Server now has only 1 row total (e.g. data reset) and nothing changed.
    const inc = payload({ incremental: true, cursor: "T2", total: 1, submissions: [sub("bea", "T2")] });
    expect(mergeMonitor(prev, inc).needsFull).toBe(true);
  });

  it("flags needsFull when incremental arrives with nothing to merge into", () => {
    const inc = payload({ incremental: true, cursor: "T1", total: 1, submissions: [] });
    expect(mergeMonitor(null, inc).needsFull).toBe(true);
  });
});
