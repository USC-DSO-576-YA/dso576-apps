import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { selectQuestions, randomPermutation, buildPoolOrder } from "./selection";
import type { BlueprintSlot, QuestionMeta } from "./types";

// Load the REAL demo blueprint so the test tracks the shipped config (PRD §7).
const here = path.dirname(fileURLToPath(import.meta.url));
const quiz01 = JSON.parse(
  readFileSync(path.join(here, "../../../../data/quiz-01.json"), "utf8")
);
const blueprint: BlueprintSlot[] = quiz01.blueprint;

// Build a pool with several distinct questions per stratum the blueprint uses,
// plus some decoys the selector must never pick.
function buildPool(perStratum = 4): QuestionMeta[] {
  const pool: QuestionMeta[] = [];
  let n = 0;
  const strata = new Set(
    blueprint.map((s) => `${s.type}|${s.topic_group}|${s.difficulty}`)
  );
  for (const key of strata) {
    const [type, topic_group, diff] = key.split("|");
    for (let i = 0; i < perStratum; i++) {
      pool.push({
        id: `Q${String(n++).padStart(4, "0")}`,
        type: type as QuestionMeta["type"],
        topic_group,
        difficulty: Number(diff),
      });
    }
  }
  // Decoys in unused strata.
  for (let i = 0; i < 10; i++) {
    pool.push({
      id: `D${String(i).padStart(4, "0")}`,
      type: "mcq",
      topic_group: "decoy-group",
      difficulty: 1,
    });
  }
  return pool;
}

const blueprintTypeCounts = () => {
  const c: Record<string, number> = {};
  for (const s of blueprint) c[s.type] = (c[s.type] ?? 0) + 1;
  return c;
};
const blueprintGroupCounts = () => {
  const c: Record<string, number> = {};
  for (const s of blueprint) c[s.topic_group] = (c[s.topic_group] ?? 0) + 1;
  return c;
};
const blueprintDifficultySum = () =>
  blueprint.reduce((sum, s) => sum + s.difficulty, 0);

describe("stratified selection invariants (PRD §7, §16)", () => {
  const pool = buildPool();

  it("difficulty sum is identical and equals 27 for the demo blueprint", () => {
    expect(blueprintDifficultySum()).toBe(27);
  });

  it("every random run yields equivalent structure & exact difficulty sum", () => {
    const byId = new Map(pool.map((q) => [q.id, q]));
    for (let run = 0; run < 300; run++) {
      const picks = selectQuestions(blueprint, pool);

      // one question per slot, contiguous 1..N
      expect(picks).toHaveLength(blueprint.length);
      expect(picks.map((p) => p.slot_index).sort((a, b) => a - b)).toEqual(
        blueprint.map((s) => s.slot).sort((a, b) => a - b)
      );

      // no duplicate question within the attempt
      const ids = picks.map((p) => p.question_id);
      expect(new Set(ids).size).toBe(ids.length);

      const chosen = picks.map((p) => byId.get(p.question_id)!);

      // type counts match
      const typeCounts: Record<string, number> = {};
      const groupCounts: Record<string, number> = {};
      let diffSum = 0;
      for (const q of chosen) {
        typeCounts[q.type] = (typeCounts[q.type] ?? 0) + 1;
        groupCounts[q.topic_group] = (groupCounts[q.topic_group] ?? 0) + 1;
        diffSum += q.difficulty;
      }
      expect(typeCounts).toEqual(blueprintTypeCounts());
      expect(groupCounts).toEqual(blueprintGroupCounts());
      expect(diffSum).toBe(blueprintDifficultySum());

      // never picks a decoy
      expect(chosen.every((q) => q.topic_group !== "decoy-group")).toBe(true);
    }
  });

  it("a stratum used by two slots yields two distinct questions", () => {
    // slots 1 and 5 both use mcq/mcq-predict-output/2 in the demo blueprint.
    for (let run = 0; run < 50; run++) {
      const picks = selectQuestions(blueprint, pool);
      const s1 = picks.find((p) => p.slot_index === 1)!;
      const s5 = picks.find((p) => p.slot_index === 5)!;
      expect(s1.question_id).not.toBe(s5.question_id);
    }
  });

  it("throws when a slot's stratum is completely empty (no widening target)", () => {
    const sparse: QuestionMeta[] = [
      { id: "X1", type: "mcq", topic_group: "mcq-predict-output", difficulty: 2 },
    ];
    expect(() => selectQuestions(blueprint, sparse)).toThrow();
  });

  it("randomPermutation keeps the same elements", () => {
    const arr = [1, 2, 3, 4, 5];
    const p = randomPermutation(arr);
    expect(p.sort()).toEqual(arr);
  });
});

describe("buildPoolOrder: full-pool, homework-first (v2)", () => {
  const pool = buildPool(4);

  it("orders the entire pool, homework first, no dups, contiguous indices", () => {
    const ordered = buildPoolOrder(blueprint, pool);
    // The whole pool is persisted (homework + the rest), each question once.
    expect(ordered).toHaveLength(pool.length);
    expect(new Set(ordered.map((o) => o.question_id)).size).toBe(pool.length);
    expect(ordered.map((o) => o.order_index)).toEqual(
      ordered.map((_, i) => i)
    );

    const homework = ordered.filter((o) => o.is_homework);
    expect(homework).toHaveLength(blueprint.length); // == required_count
    // is_homework is purely positional.
    expect(homework.every((o) => o.order_index < blueprint.length)).toBe(true);
    expect(
      ordered.filter((o) => !o.is_homework).every((o) => o.order_index >= blueprint.length)
    ).toBe(true);
  });

  it("homework set satisfies the blueprint strata (delegates to selectQuestions)", () => {
    const byId = new Map(pool.map((q) => [q.id, q]));
    const ordered = buildPoolOrder(blueprint, pool);
    const homework = ordered
      .filter((o) => o.is_homework)
      .map((o) => byId.get(o.question_id)!);
    const groupCounts: Record<string, number> = {};
    for (const q of homework)
      groupCounts[q.topic_group] = (groupCounts[q.topic_group] ?? 0) + 1;
    expect(groupCounts).toEqual(blueprintGroupCounts());
  });

  it("MCQs sort ahead of short-answer within the homework block", () => {
    const byId = new Map(pool.map((q) => [q.id, q]));
    const ordered = buildPoolOrder(blueprint, pool).filter((o) => o.is_homework);
    const types = ordered.map((o) => byId.get(o.question_id)!.type);
    const lastMcq = types.lastIndexOf("mcq");
    const firstShort = types.indexOf("short_answer");
    if (lastMcq >= 0 && firstShort >= 0) {
      expect(lastMcq).toBeLessThan(firstShort);
    }
  });
});
