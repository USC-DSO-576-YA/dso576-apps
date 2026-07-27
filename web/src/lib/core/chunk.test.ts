import { describe, it, expect, vi } from "vitest";
import { chunk, fetchAllRows, DB_PAGE_SIZE } from "./chunk";

describe("chunk", () => {
  it("splits into consecutive chunks of at most size", () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunk([1, 2], 5)).toEqual([[1, 2]]);
  });

  it("empty input → no chunks", () => {
    expect(chunk([], 3)).toEqual([]);
  });
});

describe("fetchAllRows (the anti-truncation .range() loop)", () => {
  it("drains multiple full pages until a short page", async () => {
    // 2.5 "pages" of rows: the loop must issue 3 range windows and return all.
    const total = DB_PAGE_SIZE * 2 + 500;
    const all = Array.from({ length: total }, (_, i) => ({ id: i }));
    const windows: [number, number][] = [];
    const page = vi.fn(async (from: number, to: number) => {
      windows.push([from, to]);
      return { data: all.slice(from, to + 1), error: null };
    });

    const rows = await fetchAllRows(page);
    expect(rows).toHaveLength(total);
    expect(rows[total - 1]).toEqual({ id: total - 1 });
    expect(windows).toEqual([
      [0, DB_PAGE_SIZE - 1],
      [DB_PAGE_SIZE, DB_PAGE_SIZE * 2 - 1],
      [DB_PAGE_SIZE * 2, DB_PAGE_SIZE * 3 - 1],
    ]);
  });

  it("an exactly-full single page fetches one extra (empty) page and stops", async () => {
    const all = Array.from({ length: DB_PAGE_SIZE }, (_, i) => ({ id: i }));
    const page = vi.fn(async (from: number, to: number) => ({
      data: all.slice(from, to + 1),
      error: null,
    }));
    const rows = await fetchAllRows(page);
    expect(rows).toHaveLength(DB_PAGE_SIZE);
    expect(page).toHaveBeenCalledTimes(2);
  });

  it("empty result → one page, empty array", async () => {
    const page = vi.fn(async () => ({ data: [], error: null }));
    expect(await fetchAllRows(page)).toEqual([]);
    expect(page).toHaveBeenCalledTimes(1);
  });

  it("null data is treated as an empty page (PostgREST quirk)", async () => {
    const page = vi.fn(async () => ({ data: null, error: null }));
    expect(await fetchAllRows(page)).toEqual([]);
  });

  it("throws on the first error", async () => {
    const page = vi.fn(async () => ({ data: null, error: { message: "boom" } }));
    await expect(fetchAllRows(page)).rejects.toThrow("boom");
  });

  // Snapshot-consistency guard: a concurrent insert between pages shifts the
  // window boundaries, so the same row can be served by two windows. The drain
  // must dedupe by the unique key instead of double-counting it. (The mirror
  // failure — a SKIPPED row — is documented as acceptable: the next poll
  // self-heals, and an undercount never fabricates data the way a duplicate
  // does.)
  it("dedupes a row served twice across a page boundary (concurrent-insert shift)", async () => {
    const pageOne = Array.from({ length: DB_PAGE_SIZE }, (_, i) => ({ id: i }));
    // An insert before window 2 shifted everything down: the second window
    // re-serves the last row of window 1 before the genuinely-new rows.
    const pageTwo = [{ id: DB_PAGE_SIZE - 1 }, { id: DB_PAGE_SIZE }, { id: DB_PAGE_SIZE + 1 }];
    const page = vi.fn(async (from: number) => ({
      data: from === 0 ? pageOne : pageTwo,
      error: null,
    }));

    const rows = await fetchAllRows(page);
    expect(rows).toHaveLength(DB_PAGE_SIZE + 2); // NOT +3 — the repeat is dropped
    const ids = rows.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("a keyFn handles composite keys (rows without a usable id column)", async () => {
    const page = vi.fn(async () => ({
      data: [
        { session_id: "s1", account_id: "a" },
        { session_id: "s1", account_id: "b" },
        { session_id: "s1", account_id: "a" }, // duplicate composite key
      ],
      error: null,
    }));
    const rows = await fetchAllRows(page, (r) => `${r.session_id}:${r.account_id}`);
    expect(rows).toHaveLength(2);
  });

  it("throws when a row lacks the dedupe key (caller forgot to select it)", async () => {
    const page = vi.fn(async () => ({ data: [{ session_id: "s1" }], error: null }));
    await expect(fetchAllRows(page)).rejects.toThrow(/dedupe key/);
  });
});
