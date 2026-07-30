# 2026-07-30 — 01-Q01(a): dead precedence trap replaced with a live one

**What.** `data/quiz-01.json` item `01-Q01` (same `source` id — the normal
revision path, no row delete): line 2 of the specimen changed from
`bonus = (cost < 10) * 3 ** 2` to `bonus = (cost < 10) + 3 ** 2`.

**Why.** The old shape advertised `**`-outranks-`*` but could not test it:
`True * 3 ** 2` and `(True * 3) ** 2` are both `9` (and with `False`, both
`0`), so the misreading landed on the correct answer. With `+`, the naive
left-to-right reading `(True + 3) ** 2` = `16` differs from the correct
`True + 9` = `10` — the trap now discriminates (design principle 1 of
`course_contents/modules/01-onboard/01-quiz-samples.md`).

**Cascade (verified by execution, 25/25 harness assertions).**
- (a): `s3_val` `9` → `10` (`int`); explanation now names the naive `16`.
- (b): `t1_val` `["4.5","4.50"]` → `["5.0","5.00"]` (`float`);
  `t3_val` `["12.5","12.50"]` → `["13.0","13.00"]` (`float`); explanation
  recomputed (`8 + 5.0` → `13.0`, `13.0 + False` → `13.0`).
- Rubric: the "wrote `12` for `score`" grading note is now `13`.
- (c) unchanged; difficulty stays 4; teaching goals unchanged
  (bool-as-number, cross-type `==`, `/` → `float`, exact value + type).

**Checks.** `seed_questions.py --dry-run --module quiz-01` green against both
the default data dir and `../../course_contents/modules/01-onboard`
(51 questions, 12 routes, required_count=2). Both `quiz-01.json` copies kept
byte-identical. Cue audit: new values `10`/`5.0`/`13.0`/`16` collide with no
route-02 item (the co-drawn slot); the only `10`/`5.0` echoes are in
routes 07/08 (draw count 0). The samples doc's Q01 exemplar was rewritten to
match and its dead-trap annotation removed.
