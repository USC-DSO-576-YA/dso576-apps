import { describe, it, expect, vi, beforeEach } from "vitest";

// hw/calendar tests: getCalendarForSection returns ONLY the section's rows,
// ordered by sort_order (the PK part — the syllabus has "—" and "Final" rows,
// so session_label can't order anything), with unit/note defaulted to "".

interface Row {
  [k: string]: unknown;
}

let rows: Row[] = [];

vi.mock("../db", () => ({
  getServiceClient: () => ({
    from: (table: string) => {
      if (table !== "calendar_sessions") throw new Error(`unexpected table ${table}`);
      const filters: [string, unknown][] = [];
      const orderBys: { col: string; asc: boolean }[] = [];
      const b = {
        select: () => b,
        eq: (col: string, val: unknown) => {
          filters.push([col, val]);
          return b;
        },
        order: (col: string, opts?: { ascending?: boolean }) => {
          orderBys.push({ col, asc: opts?.ascending !== false });
          return b;
        },
        then: (resolve: (v: { data: unknown; error: null }) => unknown) => {
          let hit = rows.filter((r) => filters.every(([c, v]) => r[c] === v));
          for (const { col, asc } of [...orderBys].reverse()) {
            hit = [...hit].sort((a, b2) => {
              const av = a[col] as number;
              const bv = b2[col] as number;
              return (av === bv ? 0 : av < bv ? -1 : 1) * (asc ? 1 : -1);
            });
          }
          return Promise.resolve(resolve({ data: hit, error: null }));
        },
      };
      return b;
    },
  }),
}));

import { getCalendarForSection } from "./calendar";

beforeEach(() => {
  rows = [
    // Deliberately stored OUT of order, mixed with another section's rows.
    { section_id: "mon_wed", sort_order: 3, session_label: "3", date_text: "Mon 8/31", unit: "Unit I: Envision & Read", note: "Quiz 1" },
    { section_id: "tue_thu", sort_order: 1, session_label: "1", date_text: "Tue 8/25", unit: "Unit I: Envision & Read", note: "" },
    { section_id: "mon_wed", sort_order: 1, session_label: "1", date_text: "Mon 8/24", unit: "Unit I: Envision & Read", note: "Pre-course survey due" },
    { section_id: "mon_wed", sort_order: 31, session_label: "Final", date_text: "Dec 9–16", unit: null, note: "Final exam window" },
    { section_id: "mon_wed", sort_order: 5, session_label: "—", date_text: "Mon 9/7", unit: "—", note: "Labor Day — no class" },
    { section_id: "mon_wed", sort_order: 2, session_label: "2", date_text: "Wed 8/26", unit: "Unit I: Envision & Read", note: null },
  ];
});

describe("getCalendarForSection", () => {
  it("returns only the section's rows, ordered by sort_order", async () => {
    const cal = await getCalendarForSection("mon_wed");
    expect(cal.map((r) => r.sort_order)).toEqual([1, 2, 3, 5, 31]);
    expect(cal.map((r) => r.session_label)).toEqual(["1", "2", "3", "—", "Final"]);
  });

  it("keeps the display strings intact and defaults unit/note to ''", async () => {
    const cal = await getCalendarForSection("mon_wed");
    expect(cal[0]).toEqual({
      sort_order: 1,
      session_label: "1",
      date_text: "Mon 8/24",
      unit: "Unit I: Envision & Read",
      note: "Pre-course survey due",
    });
    const final = cal.find((r) => r.session_label === "Final")!;
    expect(final.unit).toBe(""); // null → ""
    expect(cal.find((r) => r.sort_order === 2)!.note).toBe("");
  });

  it("empty section (e.g. debug) → [] (the §5d 'No calendar' state)", async () => {
    expect(await getCalendarForSection("debug")).toEqual([]);
  });
});
