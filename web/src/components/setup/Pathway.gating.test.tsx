import { describe, expect, it } from "vitest";
import { getStages } from "@/content/stages";
import type { Stage } from "@/content/types";
import type { OS } from "@/content/site";

// The chapter-gating rule, tested against the real content rather than the
// component — the trap it guards is a CONTENT × RULE interaction, and mounting
// Pathway would need a router, /api/auth/me and localStorage to say anything.
//
// The rule (Pathway.tsx `firstIncomplete` / `isUnlocked`): required chapters up
// to and including the first INCOMPLETE ONE THAT HAS ESSENTIAL STEPS are
// unlocked. A chapter with no essential steps is transparent to gating.
//
// What shipped before 2026-08-17: gating used `stageComplete`, which for an
// essential-less chapter falls back to a synthetic `__ack` key written only by
// that chapter's own "Next" button. So a student who read chapter 4 ("Claim
// your free student AI benefits"), took its own advice to skip it because they
// were off campus, and scrolled down, found chapter 5 locked behind a 🔒 with
// no checkbox anywhere that would unlock it. Three chapters are essential-less
// (orientation, github-education, course-material), so this was reachable three
// times over.
const ESSENTIAL_LESS = ["orientation", "github-education", "course-material"];

/** Mirror of Pathway.tsx's helpers, kept deliberately literal. */
const essentialOf = (s: Stage) => s.steps.filter((st) => st.essential);
const hasEssentials = (s: Stage) => essentialOf(s).length > 0;

/** Indexes unlocked when `done` holds the given step keys. Mirrors isUnlocked. */
function unlockedIndexes(stages: Stage[], done: Set<string>): number[] {
  const stageComplete = (s: Stage) =>
    hasEssentials(s)
      ? essentialOf(s).every((st) => done.has(`${s.id}/${st.id}`))
      : done.has(`${s.id}/__ack`);
  const i = stages.findIndex((s) => !s.optional && hasEssentials(s) && !stageComplete(s));
  const firstIncomplete = i === -1 ? stages.length : i;
  return stages.map((_, idx) => idx).filter((idx) => idx <= firstIncomplete);
}

describe("chapter gating never dead-ends a student", () => {
  const oses: OS[] = ["mac", "windows", "linux"];

  it.each(oses)("the chapters that gate are exactly the ones with checkboxes (%s)", (os) => {
    const stages = getStages(os);
    const without = stages.filter((s) => !hasEssentials(s)).map((s) => s.id);
    expect(without.sort()).toEqual([...ESSENTIAL_LESS].sort());
  });

  it.each(oses)(
    "skipping the free-offer chapter entirely still unlocks the next one (%s)",
    (os) => {
      const stages = getStages(os);
      const idx = (id: string) => stages.findIndex((s) => s.id === id);
      // A student who has done everything up to and including chapter 3, and
      // then skipped chapter 4 without pressing its Next button.
      const done = new Set<string>();
      for (const s of stages.slice(0, idx("github-education"))) {
        for (const st of essentialOf(s)) done.add(`${s.id}/${st.id}`);
      }
      const unlocked = unlockedIndexes(stages, done);
      expect(unlocked).toContain(idx("github-education"));
      expect(unlocked, "chapter 5 must not be locked behind a chapter with no checkboxes").toContain(
        idx("core-software")
      );
    }
  );

  it.each(oses)("a chapter that DOES have checkboxes still gates the next one (%s)", (os) => {
    const stages = getStages(os);
    const idx = (id: string) => stages.findIndex((s) => s.id === id);
    // Nothing done at all: the install chapter must still be locked, or the
    // step-by-step flow stops being step-by-step.
    const unlocked = unlockedIndexes(stages, new Set());
    expect(unlocked).not.toContain(idx("core-software"));
    expect(unlocked).not.toContain(idx("verify"));
    // ...and the first chapter that asks for something is reachable.
    expect(unlocked).toContain(idx("terminal"));
  });

  it.each(oses)("every gating chapter is satisfiable — no unreachable checkbox (%s)", (os) => {
    // Every essential step must be something a student can tick from the page
    // (a real step on THIS OS). An id in ESSENTIAL_IDS that matches no step
    // here would be harmless; one that matches a step no student can complete
    // would lock the guide permanently, which is what happened when GitHub
    // Education's "apply" step — which requires being on campus — was essential.
    const stages = getStages(os);
    const done = new Set<string>();
    for (const s of stages) for (const st of essentialOf(s)) done.add(`${s.id}/${st.id}`);
    expect(unlockedIndexes(stages, done).length).toBe(stages.length);
  });
});
