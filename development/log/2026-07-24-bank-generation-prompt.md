# 2026-07-24 — Bank-expansion generation prompt (reviewed)

## What

`docs/QUIZ_BANK_GENERATION.md`: the parameterized prompt Peng hands to a
content agent to grow a module's *finalized* samples into a full practice
bank of fundamentally new questions, seed-ready for the parts model.
Pointers wired into `docs/OVERVIEW.md` (Bank expansion routing row),
`docs/OPERATIONS.md` §16 (handoff paragraph now defers workflow to the
new doc; cutover step hardened: DB purge + file-strip must be one atomic
commit, and the stale-route tripwire never fires under `--dry-run`), and
the `QUIZ_BANK_SPEC.md` intro.

## How it was built

Drafted, then audited by three independent review agents (clarity/
robustness — grounded in the live data files; pedagogy/anti-memorization
— grounded in course_pacing.md's Appendix standards and the samples'
design notes; operational failure modes — grounded in the seeder/schema/
cutover mechanics), findings folded into v2, then re-verified by all
three (all findings RESOLVED; their verification-pass nits patched).

## Key design points

- Skill-first: route→skill map + negative-scope list + misconception
  inventory derived from taught contrasts, binding gate, cheapest-
  strategy probe.
- Route-conditional domain policy (neutral identifiers on mechanics
  traces per the course's own anti-leak rule; rotating load-bearing
  domains on interpretation routes only).
- Bank-level anti-memorization: inert-feature rule, distributional cue
  audit (P(trap | present)), slot manifest as a revisable coverage
  budget, numeric-signature (not scalar) uniqueness, name pools.
- Correctness: executed key asserts mandatory, independent reverse pass
  from the final JSON, executed distractors, rubric discrimination test,
  per-question verification transcripts + low-confidence list.
- Hard boundaries on the live hybrid file: never touch existing
  questions (cache/re-grade consequences stated), never mint legacy
  sources/routes, mechanical edit procedure + immutability proof.
- **Capability-request escalation** (per Peng): a question shape the app
  can't represent is set aside with a self-contained implementation
  prompt for the maintainers — never force-fitted or silently dropped.
- Ownership: content agent is dry-run-only, no DATABASE_URL; Peng
  reviews the 12-section report, seeds, previews.
- "Recommended tooling" backlog recorded (verify_bank.py, seeder
  immutability guard, given-cell leak lint, bank stats script,
  legacy-namespace guard).

Docs-only change: no code, no tests affected, no deploy needed.
Commits: `8395f80` (+ this log).
