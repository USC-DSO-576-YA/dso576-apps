// Shared DB fan-out helpers. PostgREST caps every un-ranged select (default
// 1000 rows), so ANY table that can outgrow a class-worth of rows must be read
// through a .range() pagination loop — silent truncation here is a grading
// bug, not a perf nit. Both participation modules + class/sessions use these.

/** Split `items` into consecutive chunks of at most `size` (for .in() filters — long id lists overflow the URL/parse limits). */
export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Page size for .range() pagination loops (matches the PostgREST default cap). */
export const DB_PAGE_SIZE = 1000;

/**
 * Drain a paginated query: `page(from, to)` must issue a FRESH query for the
 * inclusive row window (i.e. `.range(from, to)` on a stable `.order()`), and
 * the loop runs until a short page signals the end. Throws on the first error.
 *
 * SNAPSHOT CONSISTENCY: each window is its own query, so a concurrent insert
 * between pages shifts the boundaries — without a guard the same row can land
 * in two windows (duplicate) or slip between them (skip). Duplicates corrupt
 * counts (e.g. 9/8 participation), so drained rows are DEDUPED by a unique
 * key: `keyOf(row)` (defaults to the row's `id` — pass a keyFn for composite
 * keys). Every caller must SELECT its key column. The residual SKIP risk is
 * accepted: a skipped row means a momentary undercount that the next poll
 * self-heals, unlike a duplicate which fabricates data.
 */
export async function fetchAllRows<T>(
  page: (
    from: number,
    to: number
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  keyOf: (row: T) => unknown = (row) => (row as { id?: unknown }).id
): Promise<T[]> {
  const out: T[] = [];
  const seen = new Set<unknown>();
  for (let from = 0; ; from += DB_PAGE_SIZE) {
    const { data, error } = await page(from, from + DB_PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    const rows = data ?? [];
    for (const row of rows) {
      const key = keyOf(row);
      if (key == null) {
        // A missing key would collapse every row into one — that's a caller
        // bug (key column not selected), never a tolerable degradation.
        throw new Error("fetchAllRows: row has no dedupe key — select the key column");
      }
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(row);
    }
    if (rows.length < DB_PAGE_SIZE) break;
  }
  return out;
}
