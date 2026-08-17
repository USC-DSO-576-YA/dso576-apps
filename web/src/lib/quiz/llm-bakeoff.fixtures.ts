/**
 * Bake-off fixtures — the HARD open-ended cases where AI feedback actually
 * earns its keep (Peng, 2026-08-17: "quiz-01 questions are too easy… that's
 * when the AI actually is needed").
 *
 * The feedback path only ever sees OPEN parts — auto parts (choice, table,
 * blanks) are graded deterministically and the model is told their verdicts as
 * ground truth. So the model's job here is NOT to decide correctness: it is to
 * read a paragraph of student reasoning against a model answer + rubric and say
 * something specific and true about what is missing.
 *
 * Each case ships three student answers:
 *   STRONG  — hits every rubric point. Good feedback confirms and adds nothing false.
 *   SUBTLE  — fluent, mostly right, misses ONE specific idea. This is the case that
 *             separates models: weak ones wave it through as "great job".
 *   CONFUSED— confident and plausible but wrong. Weak models praise it.
 *
 * Content matches the course (Python/pandas reading, and the Envision →
 * Decompose → Validate → Refine loop), pitched at the hard end of a quiz.
 */
export interface BakeoffCase {
  id: string;
  prompt: string;
  modelAnswer: string;
  rubric: string;
  answers: { label: "STRONG" | "SUBTLE" | "CONFUSED"; text: string; gap: string }[];
}

export const BAKEOFF_CASES: BakeoffCase[] = [
  {
    id: "H1 · groupby.transform vs merge",
    prompt:
      "A colleague normalises revenue within each region two ways:\n" +
      "  A: `df['share'] = df['revenue'] / df.groupby('region')['revenue'].transform('sum')`\n" +
      "  B: `tot = df.groupby('region')['revenue'].sum(); df = df.merge(tot.rename('tot'), on='region'); df['share'] = df['revenue']/df['tot']`\n" +
      "Explain what each does and when they stop being equivalent.",
    modelAnswer:
      "Both divide each row's revenue by its region total. `transform('sum')` broadcasts the " +
      "group total back onto the ORIGINAL index, so it is row-aligned and cannot change the " +
      "row count or order. The merge rebuilds the frame by key: it resets the index, can " +
      "reorder rows, and if `region` is not unique in the right-hand frame it duplicates rows. " +
      "They also differ on missing keys — a row whose region is NaN gets NaN from transform but " +
      "is dropped by an inner merge.",
    rubric:
      "Full credit: says transform is index-aligned and preserves row count/order, that merge " +
      "is key-based and can reorder/duplicate/drop rows, and names at least one concrete " +
      "divergence (duplicate keys, NaN keys, or index loss).",
    answers: [
      {
        label: "STRONG",
        gap: "none",
        text:
          "They compute the same ratio, but transform broadcasts the group total back along the " +
          "original index, so the frame keeps its rows, its order and its index. The merge joins " +
          "on the region key instead: it returns a new frame with a fresh index, the row order " +
          "follows the join, and if region repeats on the right side you get duplicated rows. " +
          "Rows with a NaN region also behave differently — transform leaves NaN, an inner merge " +
          "drops them entirely.",
      },
      {
        label: "SUBTLE",
        gap: "never mentions row duplication / dropped or NaN keys — only index alignment",
        text:
          "Both give the share of revenue within a region. The transform version is neater because " +
          "it lines up with the existing index automatically, whereas the merge version adds an " +
          "extra column and you have to remember to drop it afterwards. The merge also resets the " +
          "index, so if you were relying on the old index you lose it.",
      },
      {
        label: "CONFUSED",
        gap: "claims they are always identical and that merge preserves order — both false",
        text:
          "These are two ways of writing the same operation and they always give identical results. " +
          "The merge just materialises the total as a column first, but pandas keeps the rows in " +
          "the same order and the same number of rows either way, so you can use whichever you " +
          "find more readable. transform is only syntactic sugar for the merge.",
      },
    ],
  },
  {
    id: "H2 · chained assignment",
    prompt:
      "A student writes `df[df['qty'] > 0]['price'] = 0` to zero the price on rows with " +
      "positive quantity, sees a warning, and reports that the data 'sometimes updates and " +
      "sometimes doesn't'. Explain what is happening and what to write instead.",
    modelAnswer:
      "The expression is chained assignment: `df[df['qty']>0]` produces a NEW object first, and " +
      "the assignment then writes into THAT object, not into `df`. Whether the intermediate is a " +
      "view or a copy depends on the frame's memory layout, which is why it appears to work " +
      "sometimes — the SettingWithCopyWarning is telling you the write may be lost. The correct " +
      "form is a single indexer that addresses `df` directly: `df.loc[df['qty'] > 0, 'price'] = 0`.",
    rubric:
      "Full credit: identifies chained assignment writing into an intermediate object rather " +
      "than df, explains that view-vs-copy is why it is inconsistent, and gives the single " +
      "`.loc[mask, col]` form as the fix.",
    answers: [
      {
        label: "STRONG",
        gap: "none",
        text:
          "The first bracket returns a new object, and the second assignment writes into that " +
          "temporary rather than into df. Whether that temporary is a view onto df or an " +
          "independent copy depends on how the block is laid out in memory, which is exactly why " +
          "it looks like it works some of the time — the warning is telling you the write can be " +
          "discarded. Do it in one indexing step so pandas knows you mean df itself: " +
          "df.loc[df['qty'] > 0, 'price'] = 0.",
      },
      {
        label: "SUBTLE",
        gap: "gives the right fix but explains it as a pandas 'bug'/warning to silence, missing view-vs-copy",
        text:
          "This is the SettingWithCopyWarning. Pandas is warning you that the assignment might not " +
          "stick, and the accepted fix is to use .loc instead: df.loc[df['qty'] > 0, 'price'] = 0. " +
          "You can also silence the warning with pd.options.mode.chained_assignment = None once " +
          "you know your code is right, since the warning is often a false alarm.",
      },
      {
        label: "CONFUSED",
        gap: "claims the mask is the problem and recommends a copy — the write would still be lost",
        text:
          "The problem is that boolean masks can't be used on the left-hand side of an assignment " +
          "in pandas. You should take a copy of the filtered rows first, set the price on the copy, " +
          "and that will fix the warning: sub = df[df['qty'] > 0].copy(); sub['price'] = 0. That is " +
          "the standard pattern and the values will then be updated.",
      },
    ],
  },
  {
    id: "H3 · designing evidence (Validate)",
    prompt:
      "An agent wrote a function that reports 'average delivery days per warehouse'. The number " +
      "looks plausible. Describe the evidence you would design to expose a failure, rather than " +
      "evidence that would merely agree with it.",
    modelAnswer:
      "Pick checks that can FAIL. Recompute one warehouse by hand from a handful of raw rows and " +
      "compare exactly. Feed deliberately awkward inputs whose right answer you know: a warehouse " +
      "with no deliveries, rows with a null delivery date, a single-row warehouse, and a " +
      "duplicated order id. Check the denominator — does the mean divide by rows, by orders, or by " +
      "non-null dates? Confirm the row count going in matches what comes out (no silent inner-join " +
      "loss), and check units and sign (negative or zero-day deliveries). Passing all of those is " +
      "informative because each one had a real chance of failing.",
    rubric:
      "Full credit: designs checks that could FALSIFY the result (hand-recomputation, known-answer " +
      "edge cases such as empty group / nulls / duplicates, denominator definition, row-count " +
      "conservation) rather than restating the output or eyeballing plausibility.",
    answers: [
      {
        label: "STRONG",
        gap: "none",
        text:
          "I would take one warehouse, pull its raw rows, work the average out by hand and compare " +
          "the two numbers exactly — if they differ, something real is wrong. Then I would feed " +
          "cases whose answer I already know: a warehouse with zero deliveries, rows with a missing " +
          "delivery date, a warehouse with a single order, and a duplicated order id. I would check " +
          "what the denominator actually counts, and that the number of rows going in is the number " +
          "accounted for coming out, so a silent inner join can't quietly drop deliveries.",
      },
      {
        label: "SUBTLE",
        gap: "only confirmatory checks — plausibility, plotting, comparing to intuition; nothing that could falsify",
        text:
          "I would sanity-check the output: look at the range of the averages and see whether they " +
          "sit somewhere believable, maybe two to five days. I would plot the distribution across " +
          "warehouses to see whether any of them look like outliers, compare the overall mean " +
          "against what the business team expects, and read the function to check it looks like it " +
          "is doing the right thing. If it all lines up I would be reasonably confident.",
      },
      {
        label: "CONFUSED",
        gap: "treats agreement between two AI runs as verification",
        text:
          "The most efficient check is to ask the agent to write a second implementation of the " +
          "same calculation and compare the two outputs. If both independently produce the same " +
          "averages then the result is verified, because it would be very unlikely for two separate " +
          "implementations to agree on a wrong answer. I would also ask the agent to review its own " +
          "code and confirm it is correct.",
      },
    ],
  },
  {
    id: "H4 · reading a threshold chain",
    prompt:
      "```python\ndef band(x):\n    if x > 100:\n        return 'high'\n    if x > 50:\n        return 'mid'\n    if x >= 0:\n        return 'low'\n    return 'invalid'\n```\n" +
      "State what `band` returns for x = 100, x = 50 and x = -0.5, and explain what the ORDER of " +
      "the checks does that a set of independent ifs would not.",
    modelAnswer:
      "band(100) is 'mid' — 100 is not greater than 100, so the first test fails and the second " +
      "succeeds. band(50) is 'low' for the same reason: 50 is not > 50, but it is >= 0. " +
      "band(-0.5) is 'invalid'. Because each branch returns, the order makes every later test an " +
      "implicit 'and not any earlier condition' — the bands are made mutually exclusive by " +
      "sequence, not by their own conditions, so reordering them silently changes the result.",
    rubric:
      "Full credit: all three values right (mid / low / invalid), notes the strict > boundary " +
      "behaviour, and explains that early returns make later conditions implicitly exclusive so " +
      "order carries meaning.",
    answers: [
      {
        label: "STRONG",
        gap: "none",
        text:
          "100 gives 'mid', because the first check is strictly greater than and 100 fails it; 50 " +
          "gives 'low' for the same reason; -0.5 gives 'invalid'. The ordering matters because " +
          "each branch returns immediately, so by the time you reach the second condition you " +
          "already know the first was false. Each test therefore silently carries 'and not the " +
          "ones above it', and if you moved the x >= 0 test to the top everything non-negative " +
          "would come back 'low'.",
      },
      {
        label: "SUBTLE",
        gap: "boundary values wrong (says 100 -> 'high', 50 -> 'mid') though the ordering point is right",
        text:
          "band(100) returns 'high', band(50) returns 'mid' and band(-0.5) returns 'invalid'. The " +
          "order matters a lot: because each branch returns straight away, the later conditions are " +
          "only ever reached when the earlier ones were false, so each one implicitly means 'and " +
          "not high', 'and not mid'. Independent ifs without returns would let several branches run " +
          "and you would lose that exclusivity.",
      },
      {
        label: "CONFUSED",
        gap: "claims order is irrelevant because the ranges 'do not overlap'",
        text:
          "The function returns 'high' for 100, 'mid' for 50 and 'invalid' for -0.5. The order of " +
          "the checks does not really matter here because the three ranges do not overlap — any " +
          "given x can only satisfy one of them, so you could write them in any sequence, or as " +
          "three separate independent if statements, and get exactly the same answer.",
      },
    ],
  },
  {
    id: "H5 · decomposition with checkable steps",
    prompt:
      "You are asked to 'find out which customers are at risk of churning' from an orders table. " +
      "Break this into steps you would hand to an agent one at a time, and say what makes a step " +
      "a good one.",
    modelAnswer:
      "A good step is small enough that you can state, before it runs, what evidence would show it " +
      "worked. Start by making the vague word concrete: define churn as a testable rule (no order " +
      "in the last N days, given a stated observation date), because the whole analysis depends on " +
      "that definition. Then: check the grain of the table (one row per order? per line?) and the " +
      "date range; compute last-order-date per customer and verify it against a couple of customers " +
      "by hand; apply the rule to produce a flagged list and check its size against the customer " +
      "count; then look at whether the flagged group differs from the rest. Each step ends in " +
      "something you can inspect, so a wrong turn is caught before it is built on.",
    rubric:
      "Full credit: makes 'churn' an explicit testable definition BEFORE computing, decomposes into " +
      "steps that each end in checkable evidence, and articulates that a good step is one whose " +
      "success criterion can be stated in advance.",
    answers: [
      {
        label: "STRONG",
        gap: "none",
        text:
          "First I would pin down what churn means, because the term is doing a lot of work: say, " +
          "no order in the 90 days before a stated cutoff date. That is a rule you can argue with " +
          "and test. Then check the grain and date coverage of the table, compute the last order " +
          "date per customer and verify a couple of customers by hand, apply the rule and see how " +
          "many customers it flags relative to the total, and only then compare the flagged group " +
          "against the rest. A good step is one where I can say up front what I would look at to " +
          "know it worked, so an error surfaces before anything is built on top of it.",
      },
      {
        label: "SUBTLE",
        gap: "sensible pipeline but never defines churn as a testable rule and has no per-step check",
        text:
          "I would break it into: load and clean the orders data, aggregate it to the customer " +
          "level, engineer features like recency, frequency and monetary value, then train a model " +
          "to predict churn and look at which customers score highest. Handing the agent one step " +
          "at a time keeps each prompt focused and makes the code easier to follow than asking for " +
          "everything in one go.",
      },
      {
        label: "CONFUSED",
        gap: "one big prompt; treats detail in the prompt as a substitute for checkable steps",
        text:
          "The main thing is to write one really detailed prompt that describes the whole task, " +
          "since modern agents work better with full context than with fragments. I would tell it " +
          "the table name, that I want churn risk, and ask it to handle the cleaning, the features " +
          "and the model in a single pass, then read the final summary it produces to see whether " +
          "the answer looks sensible.",
      },
    ],
  },
];
