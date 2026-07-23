import type { ClientPartConfig, PartAnswer } from "@/lib/quiz/parts";

// Small pure helpers shared by the per-part components and QuestionCard's
// pre-commit "N cells empty" warning. Client-safe (parts.ts has no node deps).

/** Exact placeholder syntax — mirrors parts.ts BLANK_PLACEHOLDER_RE. */
export const BLANK_PLACEHOLDER_RE = /\{\{([A-Za-z0-9_]+)\}\}/g;

/** The blank ids a table/blanks part expects (other kinds: none). */
export function blankIdsOf(cfg: ClientPartConfig): string[] {
  if (cfg.kind === "table") {
    const ids: string[] = [];
    for (const row of cfg.rows) {
      for (const cell of row) {
        if ("blank" in cell) ids.push(cell.blank);
      }
    }
    return ids;
  }
  if (cfg.kind === "blanks") {
    return [...cfg.template.matchAll(BLANK_PLACEHOLDER_RE)].map((m) => m[1]);
  }
  return [];
}

/**
 * How many cells across all table/blanks parts are still empty (the
 * empty-cell convention: a missing or whitespace-only entry is unanswered —
 * it grades incorrect, and the UI warns before commit).
 */
export function emptyCellCount(
  parts: ClientPartConfig[],
  answers: Record<string, PartAnswer>
): number {
  let empty = 0;
  for (const cfg of parts) {
    const ids = blankIdsOf(cfg);
    if (ids.length === 0) continue;
    const ans = answers[cfg.id];
    const map =
      ans && typeof ans === "object" && !Array.isArray(ans)
        ? (ans as Record<string, string>)
        : {};
    for (const id of ids) {
      const v = map[id];
      if (typeof v !== "string" || v.trim() === "") empty += 1;
    }
  }
  return empty;
}
