# Round 2 — Whiteboard Python Coding: Sample Problems (2026)

**Audience:** interviewer running a live, **no-AI** session.
**Candidates:** Master of Science in Business Analytics (MSBA) graduates.
**Bar:** top-company internship, **medium floor** — nothing trivial.

---

## How to use this set

- The candidate writes Python **without AI assistance**, on a whiteboard or shared doc. Every
  problem is solvable on paper with **common Python/pandas primitives** (~10–25 lines) and is
  dry-runnable against the small sample I/O provided.
- **What you are grading is Python**, not SQL or statistics. A problem may *involve* a join, a
  rate, or a weighted average, but the discriminating skill is the candidate's **Python
  reasoning**: correct grain/denominator, dedup, edge cases, complexity. Where a formula is
  needed it is **given in the problem** — the test is implementing it correctly.
- Each problem ships with **sample input/output**, an **ideal answer**, **likely bad answers**,
  a **rubric**, and **follow-up probes**. The sample I/O defines behavior by illustration; use it
  to make the candidate dry-run their own code.
- **Accurate time/space complexity is a basic, required-to-pass signal** (not a flourish).
  Offering **multiple solutions with trade-offs** is an *advanced* signal.
- Don't over-penalize a minor syntax slip if intent is clear and the candidate self-corrects.
  **Do** penalize silent semantic errors: Cartesian joins, wrong denominators, dropped nulls,
  dates-as-strings, accidental O(n·m).
- pandas idioms and equivalent plain-Python solutions are **both fully acceptable** unless a
  problem says otherwise. All reference solutions below were executed and produce exactly the
  stated expected output.
- **Scope note:** this round asks the candidate to *write* code from a spec. Reading and
  validating *given* code is deliberately **Round 1's** job — its absence here is a
  division-of-labor choice, not an omission.

### Coverage map

| # | Problem | Difficulty | Topic / skill | Industry |
|---|---|---|---|---|
| 1 | Revenue by first-purchase cohort | medium-hard | groupby + date cohort + denominator | Finance / Retail |
| 2 | Latest status from event log | medium | dedup-by-latest, tie-break | Consulting / SaaS |
| 3 | Campaign efficiency (spend ⨝ conversions) | medium-hard | left join, missing matches, rate denominator | Marketing |
| 4 | Rolling 7-day unique active users | hard | time window + unique count + inclusive boundary | Entertainment |
| 5 | Sessionization with inactivity gap | medium-hard | shift/diff + cumsum window logic | Streaming |
| 6 | Duplicate-transaction detection | hard | composite key + time-proximity, sort | Finance / Insurance |
| 7 | Readmission within 30 days | hard | per-entity lag, date intervals, dedup | Health care |
| 8 | Top-k categories with tie-breaks | medium | counting + deterministic sort | Marketing |
| 9 | Running balance + first threshold crossing (unsorted) | medium | sort + prefix sum, loop invariant | Finance |
| 10 | Longest consecutive-day engagement streak (churn flag) | medium-hard | set/sorted traversal, sequence logic | Sports |
| 11 | Match refunds to purchases | medium-hard | hashing to beat O(n·m), baseline-vs-better | Supply chain / Retail |
| 12 | Weighted-average margin by category | medium-hard | one-to-many join + weighted denominator | Consulting / Retail |
| 13 | Ordered funnel completion | hard | per-user ordered-event progression, denominator | B2B SaaS |
| 14 | Reconcile ledger vs. bank streams | hard | two-pointer / sorted-stream tolerance match | Banking |
| 15 | Latest lab before a visit (no leakage) | hard | backward as-of join, future-data exclusion | Health care |
| 16 | Plays log → wide genre × month matrix | medium-hard | pivot/reshape + missing-cell fill + agg grain | Entertainment / Streaming |
| 17 | Expected-vs-shipped SKU reconciliation | medium | set intersection / difference / union | Supply chain |
| 18 | Normalize messy vendor names then dedup spend | medium-hard | string normalize/parse + group | Consulting / Retail |
| 19 | Referral reachable-set (how many recruited downstream) | hard | shallow graph BFS/DFS on edge list | Telecom |
| 20 | Peak concurrent streaming sessions | medium-hard | interval sweep / max-overlap, half-open boundary | Gaming |
| 21 | Top-2 products per region | medium | groupby + rank-within-group + tie-break | E-commerce |
| 22 | Cohort retention triangle (month-0..N grid) | medium-hard | cohort offset + pivot + cohort denominator | Education |
| 23 | Max peak-to-trough revenue drawdown | medium-hard | running extremum + drawdown scan | Energy |
| 24 | Median time-to-resolution per team | medium-hard | grouped median via supplied formula | Aviation |
| 25 | Hourly active users with zero-fill | medium | time-bucketing + reindex gap-fill | Logistics |
| 26 | Wide month matrix → long tidy rows | medium | melt/unpivot + drop empties | Retail |
| 27 | Customers with no orders (anti-join) | medium | left merge + `indicator`, left_only filter | SaaS |
| 28 | Forward-fill sensor readings within group | medium | grouped `ffill`, no cross-entity bleed | IoT / Manufacturing |
| 29 | Rank reps with ties (min vs. dense) | medium | `rank(method=...)`, tie semantics | Sales |
| 30 | Running account balance per account | medium | grouped `cumsum`, per-entity order | Finance |
| 31 | Detect missing days in a date sequence | medium | full `date_range` minus observed | Operations |
| 32 | First/last price per ticker + change | medium | grouped first/last, delta | Finance / Markets |
| 33 | Explode a list-of-items column | medium | `explode` + drop empty lists | E-commerce |
| 34 | Safe CTR with zero-impression guard | medium | vectorized `np.where` div-by-zero | Advertising |
| 35 | Channel share of regional spend | medium | `groupby.transform` percent-of-group | Marketing |
| 36 | Fix a fan-out join double-count | medium-hard | aggregate-to-grain before joining | Retail |
| 37 | Golden record by source priority | medium-hard | priority + recency dedup, tie-break | CRM / Data eng |
| 38 | Parse `key=value;` log strings | medium | string split → dict → columns | Observability |
| 39 | Bucket ages into labeled bands | medium | `pd.cut` with right-open bins, labels | Insurance |
| 40 | Product co-occurrence pairs per basket | medium-hard | within-group self-pairing, `combinations` | Retail |
| 41 | Daily sales resampled to weekly | medium | `resample("W-MON")` bucket sum | E-commerce |
| 42 | Churn flag from a monthly event log | medium-hard | next-period absence per entity | Subscription |
| 43 | Reconcile two systems cell-by-cell | medium | keyed merge + value mismatch diff | Finance / Audit |
| 44 | Flag outliers by per-group IQR | medium-hard | grouped quartiles, 1.5·IQR fence | Quality |
| 45 | Map messy categories to canonical | medium | normalize + dict lookup | Government / Data eng |
| 46 | Minutes since previous event per user | medium | grouped `diff` on datetime | Product analytics |
| 47 | Most-frequent choice per region (mode) | medium | grouped mode with alpha tie-break | Polling |
| 48 | Cumulative distinct users by day | medium-hard | running set / monotonic nunique | Growth |
| 49 | Month-over-month % change per product | medium | grouped `pct_change`, first-period NaN | Retail |
| 50 | Flatten a nested dict column | medium | `json_normalize` nested keys | API / Data eng |
| 51 | Sort tickets by custom priority order | medium | ordered `Categorical` sort | Support |
| 52 | Nearest quote to each trade (±tol) | hard | `merge_asof` nearest + tolerance | Trading |
| 53 | Parse free-text order strings into fields | medium-hard | regex `str.extract` named groups + count unparsed | E-commerce / Retail |
| 54 | Normalize messy currency column, then sum | medium-hard | clean→`fullmatch`→float before sum, flag unparsed | Finance / Accounting |
| 55 | Validate vs. coerce a phone field | medium | regex `fullmatch` shape rule, flag invalid | Telecom / CRM |
| 56 | Coerce a mixed-format date column | medium | `to_datetime(errors='coerce')` + surface NaT | Operations / Logistics |
| 57 | Extract all hashtags, explode, count | medium | regex `str.findall` + `explode` + group-count | Social media / Marketing |
| 58 | Extract first bracketed tag (greedy trap) | medium-hard | regex precision: lazy `.*?` / char class `[^\]]*` | Observability / DevOps |

**Mix:** 29 medium, 21 medium-hard, 8 hard (58 total) · joins, dates, and
duplicates/missing each appear in many problems · explicit denominator reasoning in P1, P3, P12,
P13, P22 (plus P21's tie discipline) · baseline-vs-optimized in P4, P11, and P14 · as-of /
future-leakage reasoning in P15 (backward) and P52 (nearest) · reshape/pivot in P16, P22, and P26 ·
set algebra in P17 · string normalization in P18 and P45 · shallow graph traversal in P19 ·
interval/overlap sweep in P20 · top-k-within-group in P21 · running extremum/drawdown in P23 ·
grouped median (supplied formula) in P24 · resample/gap-fill in P25 and P41 · **regex
extraction/parsing in P53–P58** — capture-group field extraction (P53), currency cleaning before sum
(P54), `fullmatch` validate-vs-coerce (P55), `to_datetime` coercion (P56), `findall`+`explode` (P57),
and greedy-vs-lazy precision (P58), unified by the discipline that **rows not matching the pattern are
counted/surfaced, never silently dropped** (distinct from the `.strip/.lower/.map` normalization of
P18/P45). Problems 26–52 are weighted toward the medium floor (grouped
ffill/cumsum/diff/pct_change/transform, melt, explode, anti-join, `pd.cut`, `merge_asof`,
mode/IQR/co-occurrence aggregations).

---

## Problem 1 — Monthly revenue by first-purchase cohort

**Difficulty:** medium-hard · **Topic:** groupby, date extraction, cohort denominator · **Industry:** Finance / Retail

### Problem
A subscription retailer wants revenue broken out by **acquisition cohort**. A customer's cohort
is the **calendar month of their first-ever order**. For each `(cohort_month, order_month)` pair,
report total `revenue`. Months are `YYYY-MM` strings. **Sort** by `cohort_month` then
`order_month` ascending.

**Input — `orders`:**

| order_id | customer_id | order_date | amount |
|---|---|---|---|
| 1 | C1 | 2025-01-05 | 100.0 |
| 2 | C1 | 2025-02-10 | 50.0 |
| 3 | C2 | 2025-01-20 | 200.0 |
| 4 | C2 | 2025-03-02 | 80.0 |
| 5 | C3 | 2025-02-15 | 300.0 |
| 6 | C3 | 2025-02-28 | 40.0 |

C1 and C2 first ordered in Jan → cohort `2025-01`. C3 first ordered in Feb → cohort `2025-02`.

**Expected output** (columns `cohort_month, order_month, revenue`):

| cohort_month | order_month | revenue |
|---|---|---|
| 2025-01 | 2025-01 | 300.0 |
| 2025-01 | 2025-02 | 50.0 |
| 2025-01 | 2025-03 | 80.0 |
| 2025-02 | 2025-02 | 340.0 |

*Edge cases baked in:* C3's two same-month orders sum into one cell (340.0); the cohort is keyed
to first order, so C1's February order lands under the **January** cohort.

### Ideal answer
```python
o = orders.copy()
o["order_date"] = pd.to_datetime(o["order_date"])
o["order_month"] = o["order_date"].dt.to_period("M").astype(str)
# cohort = month of each customer's FIRST order, broadcast back per row
first = o.groupby("customer_id")["order_date"].transform("min")
o["cohort_month"] = first.dt.to_period("M").astype(str)
result = (o.groupby(["cohort_month", "order_month"])["amount"]
            .sum().reset_index(name="revenue")
            .sort_values(["cohort_month", "order_month"]).reset_index(drop=True))
```
**Reasoning.** Grain of the output is `(cohort_month, order_month)`. The cohort is a
**per-customer** attribute computed by `transform("min")` (broadcasts the min back to every row
without collapsing it) — *not* the month of the current order. Complexity O(n log n) (the
groupby/sort); fine for realistic order volumes.

### Likely bad answers
- **Cohort = current order month** (forgetting "first order"): C1's Feb order would wrongly form a
  Feb cohort. This is the core semantic trap.
- Parsing months by **string-slicing `order_date[:7]`** — works here but breaks on any non-ISO
  format and signals dates-as-strings thinking.
- Computing cohort with a `merge` back onto a `groupby().min()` table but on the **wrong key**, or
  an inner merge that silently drops customers.

### Rubric
- **Communication:** restates "cohort = first-order month" in business terms.
- **Problem Solving:** separates per-customer cohort assignment from the pair-level aggregation.
- **Technical Competency:** correct `transform`/broadcast; clean groupby-sum.
- **Testing:** checks that a customer's later-month order stays in the original cohort.
- **Data semantics:** entity-level cohort vs. event-level order month.
- **Complexity:** names O(n log n); no quadratic scan over customers.

### Grading notes & probes
- "What is the cohort of a customer's *second* order? Show me on C1."
- "If a customer had two orders in the same month their first time out, how many cohorts do they
  belong to?" (one)
- "How would you also report cohort *size* (number of customers) as a retention denominator?"

---

## Problem 2 — Latest status from an append-only event log

**Difficulty:** medium · **Topic:** dedup-by-latest, tie-break · **Industry:** Consulting / SaaS

### Problem
A ticketing system stores an **append-only** log of status changes. Produce the **current status**
of each ticket: the row with the **latest timestamp** per `ticket_id`. **Tie-break:** if two rows
share the same timestamp, the one appearing **later in the input** wins (it was written last).
Output `ticket_id, status, ts`, sorted by `ticket_id`.

**Input — `events`:**

| ticket_id | status | ts |
|---|---|---|
| T1 | open | 2025-05-01 09:00 |
| T1 | pending | 2025-05-01 11:00 |
| T1 | closed | 2025-05-02 08:00 |
| T2 | open | 2025-05-01 10:00 |
| T3 | open | 2025-05-03 07:00 |
| T3 | escalated | 2025-05-03 07:00 |

T3 has a **timestamp tie** — `escalated` is later in the input, so it wins.

**Expected output:**

| ticket_id | status | ts |
|---|---|---|
| T1 | closed | 2025-05-02 08:00 |
| T2 | open | 2025-05-01 10:00 |
| T3 | escalated | 2025-05-03 07:00 |

### Ideal answer
```python
e = events.copy()
e["ts"] = pd.to_datetime(e["ts"])
e["seq"] = range(len(e))                      # preserve input order as tiebreak
e = e.sort_values(["ticket_id", "ts", "seq"]) # later input row sorts last
result = (e.groupby("ticket_id").tail(1)[["ticket_id", "status", "ts"]]
            .sort_values("ticket_id").reset_index(drop=True))
```
**Reasoning.** "Latest per key" = sort by `(key, ts)` then take the last per group. The tie rule is
**load-bearing** and the candidate must make it explicit; an unstable approach gives a
nondeterministic answer on T3. Plain-Python: one dict pass keeping the max `(ts, seq)` per ticket —
O(n), no sort needed.

### Likely bad answers
- `drop_duplicates("ticket_id", keep="last")` **without sorting** — keeps whatever row happened to
  be last in arbitrary order, not the latest timestamp.
- **Dates as strings:** sorting `ts` lexically works only because the format is ISO; the candidate
  should not rely on that, and it breaks for `5/1/2025`-style input.
- Ignoring the tie entirely → nondeterministic T3.

### Rubric
- **Communication:** surfaces the tie-break question before coding.
- **Problem Solving:** recognizes "latest per key" as a sort-then-take-last (or max-reduce) pattern.
- **Technical Competency:** correct stable tie-handling (`seq` column or stable sort).
- **Testing:** dry-runs T3 to confirm `escalated` wins.
- **Data semantics:** parses timestamps; does not treat them as strings.
- **Complexity:** O(n log n) sort, or O(n) dict reduce; can state both.

### Grading notes & probes
- "Walk me through T3 — which row wins and why?"
- "Could you do this in one pass without sorting?" (dict of max `(ts, seq)`)
- "What if a ticket appears with no events — should it be in the output?" (no rows → absent)

---

## Problem 3 — Campaign efficiency: spend joined to conversions

**Difficulty:** medium-hard · **Topic:** left join, missing matches, rate denominator · **Industry:** Marketing

### Problem
You have a `spend` table (one row per campaign) and a `conversions` table (only campaigns that had
at least one conversion). Produce, for **every** campaign in `spend`, its `conversions`
(0 if absent) and `cost_per_conversion = spend / conversions`. If a campaign has **0 conversions**,
report `cost_per_conversion` as **null** (not 0, not infinity). Sort by `campaign_id`.

**Input — `spend`:**

| campaign_id | spend |
|---|---|
| A | 1000.0 |
| B | 500.0 |
| C | 250.0 |
| D | 0.0 |

**Input — `conversions`:**

| campaign_id | conversions |
|---|---|
| A | 40 |
| B | 10 |
| D | 5 |

C is in `spend` but **not** in `conversions` (→ 0). D has conversions but **0 spend** (→ cost 0.0).

**Expected output** (columns `campaign_id, spend, conversions, cost_per_conversion`):

| campaign_id | spend | conversions | cost_per_conversion |
|---|---|---|---|
| A | 1000.0 | 40 | 25.0 |
| B | 500.0 | 10 | 50.0 |
| C | 250.0 | 0 | *null* |
| D | 0.0 | 5 | 0.0 |

### Ideal answer
```python
m = spend.merge(conversions, on="campaign_id", how="left")   # keep all spend rows
m["conversions"] = m["conversions"].fillna(0).astype(int)    # missing match -> 0
m["cost_per_conversion"] = np.where(m["conversions"] > 0,
                                    m["spend"] / m["conversions"],
                                    np.nan)                   # avoid /0
result = m.sort_values("campaign_id").reset_index(drop=True)
```
**Reasoning.** The denominator is **conversions**, and the join must be **left** (keep all
campaigns, including C with no conversions). The candidate must (a) decide missing match → **fill
0**, and (b) guard division by zero → **report null**, not crash or produce `inf`.

### Likely bad answers
- **Inner join** → drops campaign C entirely (silent loss of a zero-conversion campaign — the most
  important campaign to flag).
- `spend / conversions` **without the zero guard** → `inf`/`NaN`-from-`0/0` or a
  `ZeroDivisionError` in plain Python.
- Filling missing conversions but then computing cost as `0` for C, implying it was free — wrong
  business meaning.

### Rubric
- **Communication:** states the denominator and the missing-match policy up front.
- **Problem Solving:** chooses left join deliberately; plans the 0-guard.
- **Technical Competency:** correct `fillna`/`np.where`; clean types.
- **Testing:** checks C (no conversions) and D (zero spend) explicitly.
- **Data semantics:** keep-all-left + drop-vs-fill decision; denominator discipline.
- **Complexity:** O(n + m) hash-merge; not nested lookups.

### Grading notes & probes
- "What's the denominator for cost-per-conversion — and what happens when it's zero?"
- "Is your join keeping campaign C? Show me." (tests inner-vs-left awareness)
- "Could `conversions` have duplicate `campaign_id` rows? What would that do to the join?"
- *(attribution extension)* "Now attribute each conversion to its **first** channel touch within
  the prior 7 days, labeling no-eligible-touch conversions `unattributed`. What's the denominator
  for attributed-conversion rate — attributed conversions, or all conversions?" (all conversions;
  the unattributed ones must stay in the denominator. Watch for an inner join silently dropping
  them.)

---

## Problem 4 — Rolling 7-day unique active users per segment

**Difficulty:** hard · **Topic:** time window + unique count + inclusive boundary · **Industry:** Entertainment

### Problem
For each `segment`, and for **each date on which that segment had any activity**, report the number
of **distinct users** active in the **inclusive 7-day window `[date - 6 days, date]`**. A user
active twice on the same day counts once. Output `segment, date, active_users`, sorted by
`segment` then `date`. (`date` as `YYYY-MM-DD`.)

**Input — `activity`:**

| segment | user_id | date |
|---|---|---|
| free | u1 | 2025-04-01 |
| free | u1 | 2025-04-03 |
| free | u2 | 2025-04-03 |
| free | u3 | 2025-04-09 |
| paid | u4 | 2025-04-02 |
| paid | u4 | 2025-04-05 |

**Expected output:**

| segment | date | active_users |
|---|---|---|
| free | 2025-04-01 | 1 |
| free | 2025-04-03 | 2 |
| free | 2025-04-09 | 3 |
| paid | 2025-04-02 | 1 |
| paid | 2025-04-05 | 1 |

*Boundary check (the crux):* on `free / 2025-04-09`, the window is `[2025-04-03, 2025-04-09]`. u1
and u2 (active 04-03, the **inclusive lower edge**) and u3 (04-09) → **3** distinct. If the window
were treated as exclusive or as "last 7 calendar days = [04-02, 04-08]", you'd get a different
answer. *De-dup check:* u1 active on 04-01 and 04-03 counts once on 04-03.

### Ideal answer (baseline, explicit and correct)
```python
a = activity.copy()
a["date"] = pd.to_datetime(a["date"])
rows = []
for seg, g in a.groupby("segment"):
    for d in sorted(g["date"].unique()):
        lo = d - pd.Timedelta(days=6)                       # inclusive 7-day window
        win = g[(g["date"] >= lo) & (g["date"] <= d)]
        rows.append({"segment": seg,
                     "date": pd.Timestamp(d).strftime("%Y-%m-%d"),
                     "active_users": win["user_id"].nunique()})
result = pd.DataFrame(rows).sort_values(["segment", "date"]).reset_index(drop=True)
```
**Reasoning.** Distinct-user-per-window is **not** a simple `rolling().sum()` — rolling sums of
counts double-count returning users. The correct primitive is **`nunique` over the date window**.
The baseline above is O(D · n_seg) per segment; acceptable at this scale and easy to dry-run.

**Better at scale.** Mention that for large data you'd sort by date per segment and slide a
two-pointer window maintaining a `Counter` of user→in-window count, adding/removing users as the
window advances → O(n log n). The interviewer should accept the baseline but reward the candidate
who can describe the optimization.

### Likely bad answers
- **`rolling("7D").sum()` on a user-event count** — double-counts users active on multiple days in
  the window; produces event counts, not unique-user counts.
- **Off-by-one window:** using `date - 7 days` (8-day span) or an exclusive lower edge → wrong
  number on 04-09.
- Not de-duplicating within a day → u1's two 04-03 rows inflate the count.

### Rubric
- **Communication:** clarifies window inclusivity *before* coding.
- **Problem Solving:** recognizes unique-count ≠ rolling-sum; per-segment isolation.
- **Technical Competency:** correct `nunique` window; correct boundary arithmetic.
- **Testing:** verifies the 04-09 boundary and the within-day dedup.
- **Data semantics:** unique users vs. events; inclusive boundary stated.
- **Complexity:** states baseline cost and can sketch the sliding-window improvement (advanced).

### Grading notes & probes
- "Is 04-03 inside the window for 04-09? Show me the endpoints."
- "Why can't you use a rolling sum here?"
- "100M rows, 50 segments — what's your cost, and how would you cut it?"

---

## Problem 5 — Sessionization with a 30-minute inactivity gap

**Difficulty:** medium-hard · **Topic:** shift/diff + cumsum window logic · **Industry:** Streaming

### Problem
Given page hits per user, group them into **sessions**: consecutive hits by the same user belong to
the same session unless the gap from the previous hit **exceeds 30 minutes**, which starts a new
session. For each session report `user_id, session_id, hits, duration_min` (minutes from first to
last hit in the session). Order by `user_id` then session start. `session_id` may be any
deterministic per-user label — **accept any consistent labeling** (the table uses the `u1_s1`-style
for concreteness; a `0/1/2` counter or a tuple key is equally fine).

**Input — `hits`:**

| user_id | ts |
|---|---|
| u1 | 2025-06-01 10:00 |
| u1 | 2025-06-01 10:20 |
| u1 | 2025-06-01 11:05 |
| u2 | 2025-06-01 09:00 |
| u2 | 2025-06-01 09:10 |
| u1 | 2025-06-01 11:15 |

u1: 10:00→10:20 (20 min ≤ 30, same session); 10:20→11:05 (45 min > 30, **new session**);
11:05→11:15 (same session). So u1 has session 1 = {10:00, 10:20} and session 2 = {11:05, 11:15}.

**Expected output:**

| user_id | session_id | hits | duration_min |
|---|---|---|---|
| u1 | u1_s1 | 2 | 20.0 |
| u1 | u1_s2 | 2 | 10.0 |
| u2 | u2_s1 | 2 | 10.0 |

### Ideal answer
```python
h = hits.copy()
h["ts"] = pd.to_datetime(h["ts"])
h = h.sort_values(["user_id", "ts"]).reset_index(drop=True)
gap = h.groupby("user_id")["ts"].diff()
new_session = gap.isna() | (gap > pd.Timedelta(minutes=30))   # first hit OR big gap
h["sess_no"] = new_session.groupby(h["user_id"]).cumsum().astype(int)
h["session_id"] = h["user_id"] + "_s" + h["sess_no"].astype(str)
result = (h.groupby(["user_id", "session_id"])
            .agg(hits=("ts", "size"), start=("ts", "min"), end=("ts", "max"))
            .reset_index().sort_values(["user_id", "start"]))
result["duration_min"] = (result["end"] - result["start"]).dt.total_seconds() / 60
result = result[["user_id", "session_id", "hits", "duration_min"]].reset_index(drop=True)
```
**Reasoning.** The classic **shift/diff + cumulative-sum-of-flags** pattern: a boolean "new session"
flag per row, then a per-user `cumsum` turns the flags into a session counter. Two subtleties: (1)
**sort within user by time first** (input is interleaved — u1's last hit comes after u2's), and (2)
the gap is measured **to the previous hit of the same user** (`groupby(...).diff()`), not globally.
Boundary rule: gap **strictly greater than** 30 minutes splits.

### Likely bad answers
- `ts.diff()` **without grouping by user** — measures gaps across users, fabricating spurious splits.
- Not **re-sorting** the interleaved input by `(user, ts)` first → wrong gaps and wrong session order.
- An `iterrows` loop tracking "last timestamp" — works but is the avoidable O(n) row-loop the round
  watches for; acceptable if the candidate reaches the vectorized version when prompted.

### Rubric
- **Communication:** states the gap rule (>30, strict) and that hits are sorted per user.
- **Problem Solving:** identifies the diff+cumsum sessionization idiom.
- **Technical Competency:** correct per-user grouping on both `diff` and `cumsum`.
- **Testing:** verifies u1's 45-min gap splits but 20-min does not.
- **Data semantics:** per-entity ordering; gap to previous *same-user* hit.
- **Complexity:** O(n log n) sort-dominated.

### Grading notes & probes
- "Exactly 30 minutes — same session or new?" (per the rule, same; `>` is strict)
- "Your input is interleaved across users — does that affect your diff?"
- "How would a single-hit session show up?" (hits=1, duration_min=0.0)

---

## Problem 6 — Duplicate-transaction detection

**Difficulty:** hard · **Topic:** composite key + time-proximity, sort · **Industry:** Finance / Insurance

### Problem
Flag **duplicate charges**: a transaction is a duplicate if an **earlier** transaction exists with
the **same `card`, `merchant`, and `amount`** within **2 minutes (≤ 120 s) before it**. Return the
`txn_id`s that are duplicates, sorted ascending. (Only the later charge in a near-pair is the
duplicate; the first is legitimate.)

**Input — `txns`:**

| txn_id | card | merchant | amount | ts |
|---|---|---|---|---|
| 1 | X | M1 | 20.0 | 2025-07-01 12:00:00 |
| 2 | X | M1 | 20.0 | 2025-07-01 12:01:00 |
| 3 | X | M1 | 20.0 | 2025-07-01 12:10:00 |
| 4 | Y | M2 | 50.0 | 2025-07-01 12:00:30 |
| 5 | Y | M2 | 50.0 | 2025-07-01 12:01:00 |
| 6 | X | M1 | 99.0 | 2025-07-01 12:00:30 |

txn 2 is within 1 min of txn 1 (same card/merchant/amount) → **dup**. txn 3 is 9 min after txn 2 →
**not** a dup. txn 5 is 30 s after txn 4 → **dup**. txn 6 has a different amount → not a dup.

**Expected output** (`txn_id`):

| txn_id |
|---|
| 2 |
| 5 |

### Ideal answer
```python
t = txns.copy()
t["ts"] = pd.to_datetime(t["ts"])
t = t.sort_values(["card", "merchant", "amount", "ts"]).reset_index(drop=True)
prev = t.groupby(["card", "merchant", "amount"])["ts"].shift()      # prior charge in group
t["is_duplicate"] = ((t["ts"] - prev) <= pd.Timedelta(minutes=2)).fillna(False)
result = t.loc[t["is_duplicate"], ["txn_id"]].sort_values("txn_id").reset_index(drop=True)
```
**Reasoning.** The identity is a **composite key** `(card, merchant, amount)`; within each key,
sort by time and compare each charge to its **immediate predecessor** (`shift`). The 2-minute
proximity is on the **gap to the previous charge**, so 3 is correctly cleared (its predecessor 2 is
9 min away) even though 1, 2, 3 share a key. Comparing to the *first* charge of the group instead
of the previous one would be a different — and here wrong — rule.

### Likely bad answers
- **Cartesian / nested double-loop** over all pairs, O(n²), checking every pair for proximity —
  correct-ish but doesn't scale and usually mishandles "earlier only" direction.
- Grouping on key but comparing to the **group's first** timestamp rather than the **previous** one
  → would wrongly flag txn 3.
- Dropping `amount` from the key (matching on card+merchant only) → flags the $99 charge.
- Treating `ts` as a string → can't compute the 2-minute difference.

### Rubric
- **Communication:** restates the dup rule and which row gets flagged.
- **Problem Solving:** composite key + sorted within-group lag.
- **Technical Competency:** correct `groupby(...).shift()` and timedelta compare.
- **Testing:** verifies 3 is cleared and 6 (diff amount) is not flagged.
- **Data semantics:** composite identity; "earlier within 2 min" directionality.
- **Complexity:** O(n log n) sort vs. the naive O(n²) pairwise — should name both.

### Grading notes & probes
- "txn 3 shares the key with 1 and 2 — why isn't it a duplicate?"
- "What's your complexity? What would the brute-force pairwise cost?"
- "If a chain of 4 charges fired 90 s apart each, how many do you flag?" (the last three)

---

## Problem 7 — Readmission within 30 days

**Difficulty:** hard · **Topic:** per-entity lag, date intervals, dedup · **Industry:** Health care

### Problem
For each patient, a **readmission** is an admission whose `admit` date is **0–30 days after the
patient's previous discharge** (inclusive on both ends: `0 ≤ days ≤ 30`). Report, per patient,
`had_readmission` = whether they had **at least one** readmission. Sort by `patient_id`.

**Input — `admissions`:**

| patient_id | admit | discharge |
|---|---|---|
| P1 | 2025-01-01 | 2025-01-05 |
| P1 | 2025-01-20 | 2025-01-25 |
| P1 | 2025-03-30 | 2025-04-02 |
| P2 | 2025-02-01 | 2025-02-03 |
| P2 | 2025-04-01 | 2025-04-05 |
| P3 | 2025-05-01 | 2025-05-02 |

P1: 2nd admit (Jan 20) is 15 days after 1st discharge (Jan 05) → readmission. 3rd admit (Mar 30) is
64 days after 2nd discharge (Jan 25) → not. P2: 57 days apart → not. P3: single admission → not.

**Expected output:**

| patient_id | had_readmission |
|---|---|
| P1 | True |
| P2 | False |
| P3 | False |

### Ideal answer
```python
ad = admissions.copy()
ad["admit"] = pd.to_datetime(ad["admit"]); ad["discharge"] = pd.to_datetime(ad["discharge"])
ad = ad.sort_values(["patient_id", "admit"]).reset_index(drop=True)
prev_dis = ad.groupby("patient_id")["discharge"].shift()      # previous discharge, same patient
days = (ad["admit"] - prev_dis).dt.days
ad["is_readmission"] = ((days >= 0) & (days <= 30)).fillna(False)
result = (ad.groupby("patient_id")["is_readmission"].any()
            .reset_index(name="had_readmission").sort_values("patient_id").reset_index(drop=True))
```
**Reasoning.** Two-stage: (1) **per-patient** lag of the previous *discharge* against the current
*admit* (`groupby(patient).shift()`), guarding the first admission (`NaT` → False); (2) collapse to
patient level with `.any()`. The interval is **discharge→next admit**, inclusive `[0, 30]`; the
candidate must clarify the boundary and that the **first** admission of each patient can never be a
readmission. A single-row patient (P3) and a too-far gap (P2) are the edge cases.

### Likely bad answers
- `shift()` **without grouping by patient** → P2's first admit compares against P1's last discharge,
  fabricating cross-patient readmissions.
- Measuring **admit-to-admit** instead of **discharge-to-next-admit** → wrong day counts.
- Not handling the first admission's `NaT` → error or accidental `True`.
- Treating dates as strings → can't subtract to get days.

### Rubric
- **Communication:** clarifies the interval endpoints (discharge→admit, inclusive 0–30).
- **Problem Solving:** per-patient lag then entity-level reduce.
- **Technical Competency:** grouped `shift`, `dt.days`, `.any()`.
- **Testing:** verifies P3 (single) and P2 (gap > 30) are False.
- **Data semantics:** per-entity ordering; first-row guard; inclusive boundary.
- **Complexity:** O(n log n).

### Grading notes & probes
- "Can a patient's first admission ever be a readmission? How does your code ensure that?"
- "Is exactly 30 days a readmission? Exactly 0?" (both yes here)
- "How would you instead count *how many* readmissions each patient had?" (`.sum()`)

---

## Problem 8 — Top-k categories with tie-breaks

**Difficulty:** medium · **Topic:** counting + deterministic sort · **Industry:** Marketing

### Problem
Given a list of product records, return the **top 2 categories by product count**. **Tie-break:** on
equal counts, order **alphabetically by category name (ascending)**. Return a list of
`(category, count)` pairs in rank order. Plain Python (no pandas needed).

**Input — `records`:**
```python
[{"product":"a","category":"books"}, {"product":"b","category":"books"},
 {"product":"c","category":"toys"},  {"product":"d","category":"toys"},
 {"product":"e","category":"games"}, {"product":"f","category":"music"}]
```
Counts: books=2, toys=2, games=1, music=1. books and toys **tie at 2** → alphabetical → books first.

**Expected output:**
```python
[("books", 2), ("toys", 2)]
```

### Ideal answer
```python
from collections import Counter
cnt = Counter(r["category"] for r in records)
ranked = sorted(cnt.items(), key=lambda kv: (-kv[1], kv[0]))  # count desc, name asc
result = ranked[:2]
```
**Reasoning.** Count with a dict/`Counter` (O(n)), then sort items by a **compound key**: `-count`
for descending frequency, `name` for the ascending alphabetical tie-break. The explicit tie-break
is the whole point — `Counter.most_common(2)` does **not** define tie order and is
nondeterministic here.

### Likely bad answers
- **`Counter(...).most_common(2)`** with no tie-break → may return `("toys", 2)` first; fails the
  stated convention.
- Sorting by count only (`key=lambda kv: -kv[1]`) → relies on Python's stable sort + insertion order,
  which is **not** the requested alphabetical rule.
- Repeated `list.count()` per category → O(n·k) scan instead of one counting pass.

### Rubric
- **Communication:** asks/states the tie-break rule before coding.
- **Problem Solving:** count-then-sort with a compound key.
- **Technical Competency:** correct `(-count, name)` sort key.
- **Testing:** verifies books precedes toys on the tie.
- **Data semantics:** deterministic ranking.
- **Complexity:** O(n) count + O(c log c) sort over distinct categories.

### Grading notes & probes
- "Two categories tie — which comes first and why?"
- "Why not `most_common`?" (undefined tie order)
- "Top-k where k is large relative to categories — does your code still hold?" (slice is safe)

---

## Problem 9 — Running balance and first threshold crossing (unsorted input)

**Difficulty:** medium · **Topic:** sort + prefix sum, loop invariant · **Industry:** Finance

### Problem
Given a list of daily cash deltas **that may arrive out of day order**, find the **first day** (in
chronological order) on which the running balance drops **strictly below a threshold `T`**, starting
from a balance of 0. Return **both the crossing day and the running balance at that day** as a tuple
`(day, balance)`. If the balance never goes below `T`, return `None`. Plain Python. Use `T = 0` for
the sample.

**Input — `deltas`** (note: **not** sorted by day):
```python
[{"day":3,"delta":-50}, {"day":1,"delta":100}, {"day":5,"delta":200},
 {"day":2,"delta":-30}, {"day":4,"delta":-40}]
```
Sorted by day, running balance is: d1=100, d2=70, d3=20, **d4=-20** (< 0), d5=180. First day the
balance crosses below `T=0` is **day 4**, at balance **-20**.

**Expected output:** `(4, -20)`

### Ideal answer
```python
T = 0
ordered = sorted(deltas, key=lambda r: r["day"])   # input is NOT pre-sorted — sort first
balance, result = 0, None
for r in ordered:
    balance += r["delta"]
    if balance < T:                                 # strict crossing of the threshold
        result = (r["day"], balance)
        break                                       # first crossing only
```
**Reasoning.** Two things make this more than a trivial accumulation. (1) The input is **out of
order**, so the candidate must **sort by day first** — running a prefix sum over the raw list gives
a wrong, order-dependent answer. (2) The output is **both** the crossing day **and the deficit
amount** at that day, so the candidate must capture the running total at the crossing, not just the
day. A single left-to-right pass maintains one running total and returns on the **first** violation
of `balance >= T`. O(n log n) for the sort, then O(n)/O(1) for the scan.

### Likely bad answers
- **Not sorting** — scanning the raw, out-of-order list produces a wrong crossing day (the central
  trap now that the input is unsorted).
- Returning **only the day** (not the balance), or the **last** negative day / **all** negative days,
  instead of the first crossing with its amount.
- Recomputing the prefix sum from scratch at each day (`sum(...[:i])`) → O(n²).
- Comparing `<= T` when the rule is strictly `< T` (boundary error if a balance lands exactly on `T`).

### Rubric
- **Communication:** states the invariant, the strict `< T` boundary, and that the input must be sorted.
- **Problem Solving:** sort-then-single-pass accumulation; early exit; captures the amount at crossing.
- **Technical Competency:** correct sort key, clean running total, correct `break`, returns the tuple.
- **Testing:** checks the never-below-`T` case returns `None`; dry-runs that the unsorted input is reordered.
- **Data semantics:** chronological ordering enforced (not assumed); deficit amount reported alongside the day.
- **Complexity:** O(n log n) sort + O(n) scan; recognizes the naive re-sum is O(n²).

### Grading notes & probes
- "Your input isn't in day order — does your code handle that? Show me where you sort."
- "What if the balance hits exactly `T` — does that count?" (no, strict `<`)
- "What if it never crosses?" (`None`)
- "How would the answer change for an arbitrary `T`, say -10?" (crossing moves to day 5? walk it: d4=-20 < -10, so still day 4 at -20)

---

## Problem 10 — Longest consecutive-day engagement streak (churn signal)

**Difficulty:** medium-hard · **Topic:** set/sorted traversal, sequence logic · **Industry:** Sports

### Problem
A fitness app tracks the days each athlete opened the app. **Engagement streak** — the longest run
of consecutive calendar days active — is a retention metric: athletes whose best streak falls below
a threshold get flagged for a **churn-risk** outreach. Given a list of active dates for one athlete
(possibly with **duplicates** and **out of order**), return the length of the **longest run of
consecutive calendar days**. Plain Python.

**Input — `active_dates`:**
```python
["2025-08-01","2025-08-02","2025-08-03","2025-08-05","2025-08-06","2025-08-02"]
```
Distinct sorted: 08-01, 08-02, 08-03, (gap), 08-05, 08-06. Longest consecutive run = 08-01..08-03 =
**3** (08-02 duplicate collapses; the 08-05/08-06 run is length 2).

**Expected output:** `3`

### Ideal answer
```python
from datetime import date
ds = sorted({date.fromisoformat(x) for x in active_dates})   # dedup + order
best = cur = 1 if ds else 0
for i in range(1, len(ds)):
    if (ds[i] - ds[i-1]).days == 1:
        cur += 1
        best = max(best, cur)
    else:
        cur = 1
result = best
```
**Reasoning.** Three moves the candidate must get right: (1) **dedup** with a set (the duplicate
08-02 must not extend or break the run), (2) **sort as dates**, not strings, and (3) a linear scan
counting consecutive `+1`-day steps, resetting on any gap. O(n log n) for the sort, O(n) scan.
Empty input → 0; single day → 1.

### Likely bad answers
- **Not deduplicating** → the repeated 08-02 either inflates the count or breaks adjacency logic.
- Comparing date **strings** for "consecutive" → `"2025-08-09"` vs `"2025-08-10"` can't be reasoned
  about lexically; only subtracting real dates gives the day difference.
- Forgetting to **sort** → adjacency check is meaningless on unordered input.
- Off-by-one in the reset (setting `cur = 0` instead of `1` on a gap).

### Rubric
- **Communication:** flags duplicates and ordering as things to handle first.
- **Problem Solving:** dedup → sort → linear adjacency scan.
- **Technical Competency:** correct date diff; correct streak reset.
- **Testing:** verifies the duplicate collapses and the longer run wins.
- **Data semantics:** dates as dates; dedup decision.
- **Complexity:** O(n log n).

### Grading notes & probes
- "What does the duplicate 08-02 do to your count?"
- "Why subtract dates instead of comparing the strings?"
- "Empty input? Single day?" (0 and 1)

---

## Problem 11 — Match refunds to purchases (beat O(n·m))

**Difficulty:** medium-hard · **Topic:** hashing to beat O(n·m), baseline-vs-better · **Industry:** Supply chain / Retail

### Problem
Each refund references an `order_id`. For every refund, attach the **customer** of the matching
purchase. If the referenced order **doesn't exist**, report the customer as `None` (keep the refund
in the output — don't drop it). Return a list of `{"refund_id", "matched_customer"}`, sorted by
`refund_id`. There may be many refunds and many purchases.

**Input — `purchases`:**
```python
[{"order_id":"O1","customer":"c1","amount":100},
 {"order_id":"O2","customer":"c2","amount":50},
 {"order_id":"O3","customer":"c1","amount":75}]
```
**Input — `refunds`:**
```python
[{"refund_id":"R1","order_id":"O2","amount":50},
 {"refund_id":"R2","order_id":"O3","amount":75},
 {"refund_id":"R3","order_id":"O9","amount":10}]    # O9 doesn't exist
```

**Expected output:**
```python
[{"refund_id":"R1","matched_customer":"c2"},
 {"refund_id":"R2","matched_customer":"c1"},
 {"refund_id":"R3","matched_customer":None}]
```

### Ideal answer
**Baseline (the trap):** for each refund, linearly scan `purchases` to find the order → **O(n·m)**.

**Better:** build a **dict index** `order_id → purchase` once, then look up each refund in O(1):
```python
index = {p["order_id"]: p for p in purchases}          # O(m) build
result = []
for r in refunds:                                       # O(n) lookups
    p = index.get(r["order_id"])                        # missing -> None, not KeyError
    result.append({"refund_id": r["refund_id"],
                   "matched_customer": p["customer"] if p else None})
result.sort(key=lambda x: x["refund_id"])
```
**Reasoning.** Total **O(n + m)** instead of O(n·m). Two judgment calls: use `.get()` (or
membership test) so a **missing order yields `None`** rather than crashing, and **keep** the
unmatched refund (a left-join semantics decision). If `order_id` could repeat in purchases, the
candidate should note the index would need to hold a **list** per key and define which match to use.

### Likely bad answers
- **Nested loop** scanning all purchases per refund → O(n·m); the round explicitly watches for this.
- `index[r["order_id"]]` with **bracket access** → `KeyError` on the missing O9 instead of `None`.
- **Silently dropping** unmatched refunds (R3 disappears) → wrong row count, the classic silent loss.
- pandas inner-merge instead of left → also drops R3.

### Rubric
- **Communication:** names the O(n·m) baseline and why hashing beats it.
- **Problem Solving:** index-once-then-lookup; missing-key policy.
- **Technical Competency:** dict build + `.get`; stable final sort.
- **Testing:** verifies R3 (missing order) stays with `None`.
- **Data semantics:** keep-unmatched (left-join) decision; duplicate-key awareness.
- **Complexity:** explicitly contrasts O(n·m) vs O(n+m) — the **advanced** signal here.

### Grading notes & probes
- "What's the cost of the nested-loop version? Yours?"
- "What happens to a refund whose order doesn't exist?"
- "If an `order_id` appeared twice in purchases, what does your index do?"

---

## Problem 12 — Weighted-average margin by category

**Difficulty:** medium-hard · **Topic:** one-to-many join + weighted denominator · **Industry:** Consulting / Retail

### Problem
You have per-SKU `units` sold and a `catalog` giving each SKU's `category` and per-unit `margin`.
Compute, per category, the **units-weighted average margin**, using the supplied formula:

> `weighted_margin[cat] = Σ(units × margin) / Σ(units)` over the SKUs in that category.

If a category's total units is **0**, report its `weighted_margin` as **null** (avoid divide-by-zero).
Output `category, weighted_margin`, sorted by `category`.

**Input — `sales`:**

| sku | units |
|---|---|
| s1 | 10 |
| s2 | 5 |
| s3 | 20 |
| s4 | 0 |

**Input — `catalog`:**

| sku | category | margin |
|---|---|---|
| s1 | A | 0.5 |
| s2 | A | 0.1 |
| s3 | B | 0.2 |
| s4 | B | 0.9 |

Category A: (10·0.5 + 5·0.1)/(10+5) = 5.5/15 = **0.3667**. Category B: (20·0.2 + 0·0.9)/(20+0) =
4.0/20 = **0.2** — note s4's high 0.9 margin contributes **nothing** because it sold 0 units.

**Expected output** (rounded to 4 dp for readability):

| category | weighted_margin |
|---|---|
| A | 0.3667 |
| B | 0.2000 |

*(The table shows values rounded to 4 dp; A's raw value is `5.5/15 = 0.3666…`, i.e. `0.3667` rounded.
Don't penalize a candidate who reports the unrounded float — rounding is presentational.)*

### Ideal answer
```python
m = sales.merge(catalog, on="sku", how="left")              # one row per SKU; key unique both sides
m["wm"] = m["units"] * m["margin"]
agg = m.groupby("category").agg(num=("wm", "sum"), den=("units", "sum")).reset_index()
agg["weighted_margin"] = np.where(agg["den"] > 0, agg["num"] / agg["den"], np.nan)
result = agg[["category", "weighted_margin"]].sort_values("category").reset_index(drop=True)
```
**Reasoning.** The headline trap is the **denominator**: a units-weighted average is
`Σ(units·margin) / Σ(units)`, **not** the plain `mean(margin)` per category — which would give A =
(0.5+0.1)/2 = 0.30 and B = (0.2+0.9)/2 = 0.55, both wrong. s4 shows why weighting matters: a
high-margin SKU that didn't sell must not move the average. The 0-units guard prevents a divide-by-
zero if an entire category sold nothing. Verify the join key (`sku`) is **unique on both sides** so
the merge doesn't multiply rows.

### Likely bad answers
- **Unweighted `groupby("category")["margin"].mean()`** → ignores units; the single most common error.
- Weighting but then **`mean(units·margin)`** (dividing by SKU count, not total units) → wrong
  denominator.
- Letting a zero-units category divide by zero → `inf`/`NaN`-from-`0/0`.
- A one-to-many join if `sku` weren't unique → silent row multiplication inflating the sums.

### Rubric
- **Communication:** restates "units-weighted, not simple, average."
- **Problem Solving:** numerator/denominator split per category.
- **Technical Competency:** correct merge + grouped weighted ratio.
- **Testing:** verifies s4 (0 units) contributes nothing; checks the zero-denominator guard.
- **Data semantics:** weighting denominator; join-key uniqueness; missing-match policy.
- **Complexity:** O(n + m) hash-merge + groupby.

### Grading notes & probes
- "What's the denominator — SKU count or total units? Show me on category A."
- "s4 has a 0.9 margin but 0 units — does it move B's average? Why not?"
- "Is `sku` unique in the catalog? What if it weren't?"

---

## Problem 13 — Ordered funnel completion

**Difficulty:** hard · **Topic:** per-user ordered-event progression, distinct-user denominator · **Industry:** B2B SaaS

### Problem
A product tracks a signup funnel with four ordered steps: `visit → signup → activate → purchase`. A
user **completes** a step only if that event occurs **after** the user completed the previous step
(in real timestamp order). Out-of-order events don't count: a `signup` that happens *before* the
user's first `visit` does **not** complete the signup step. Repeated events after the first valid
completion are ignored. Report, per step, the number of **distinct users** who completed it and the
**conversion rate from the original visit population** (`users / visitors`). Only users with at
least one `visit` count toward the denominator. **Tie-break:** if two events for the same user share
a timestamp, process them in funnel order `visit, signup, activate, purchase`. Output rows in funnel
order with columns `step, users, rate_from_visit` (rate rounded to 3 dp).

**Input — `events`:**
```python
[{"user_id":"u1","event":"visit","ts":"2026-04-01 09:00"},
 {"user_id":"u1","event":"signup","ts":"2026-04-01 09:05"},
 {"user_id":"u1","event":"activate","ts":"2026-04-01 09:06"},
 {"user_id":"u1","event":"purchase","ts":"2026-04-01 09:10"},
 {"user_id":"u2","event":"signup","ts":"2026-04-01 08:00"},   # signup BEFORE visit
 {"user_id":"u2","event":"visit","ts":"2026-04-01 09:00"},
 {"user_id":"u2","event":"activate","ts":"2026-04-01 09:10"}, # activate w/o valid signup
 {"user_id":"u3","event":"visit","ts":"2026-04-01 10:00"},
 {"user_id":"u3","event":"signup","ts":"2026-04-01 10:00"},   # same-ts tie: visit before signup
 {"user_id":"u4","event":"purchase","ts":"2026-04-01 11:00"}] # no visit → not in denominator
```
u1 completes all four. u2 visits, but its only `signup` is *before* the visit so signup never
completes — and `activate` therefore can't complete either. u3 visits then signs up (tie resolved
visit-first). u4 has no visit, so it's excluded entirely. Visitors = {u1, u2, u3} = 3.

**Expected output** (columns `step, users, rate_from_visit`):
```python
[{"step":"visit",    "users":3, "rate_from_visit":1.000},
 {"step":"signup",   "users":2, "rate_from_visit":0.667},
 {"step":"activate", "users":1, "rate_from_visit":0.333},
 {"step":"purchase", "users":1, "rate_from_visit":0.333}]
```

### Ideal answer
```python
from datetime import datetime

steps = ["visit", "signup", "activate", "purchase"]
order = {s: i for i, s in enumerate(steps)}
rows = [{**e, "dt": datetime.strptime(e["ts"], "%Y-%m-%d %H:%M")}
        for e in events if e["event"] in order]
rows.sort(key=lambda r: (r["user_id"], r["dt"], order[r["event"]]))   # tie -> funnel order

progress = {}                                   # user -> next step index expected
completed = {s: set() for s in steps}           # distinct completers per step
for r in rows:
    u = r["user_id"]; expected = progress.get(u, 0)
    if order[r["event"]] == expected:           # only the next expected step advances
        completed[r["event"]].add(u)
        progress[u] = expected + 1
denom = len(completed["visit"])
result = [{"step": s, "users": len(completed[s]),
           "rate_from_visit": round(len(completed[s]) / denom, 3) if denom else 0.0}
          for s in steps]
```
**Reasoning.** The funnel is **ordered and stateful per user**: track each user's next-expected step
and only advance when the next step's event arrives in time order. Two semantic traps: (1) the
denominator is the **original visit population**, not "users who reached the previous step" — so
every rate divides by `visitors`, giving a true cumulative funnel; (2) an event only counts if it
**follows the prior completed step in time**, which is why u2's pre-visit signup is void. Sort is
O(n log n); the scan is O(n).

### Likely bad answers
- **Counting any `signup` event** regardless of whether a valid `visit` preceded it → u2 wrongly
  completes signup, the central ordering trap.
- **Event counts instead of distinct users** → repeated events inflate the numerator.
- Computing each rate **step-to-step** (÷ previous step) while the prompt asks for ÷ visit — a
  different, unstated metric.
- Letting `activate` count for u2 even though signup never validly completed (skipping a step).
- Not sorting by `(user, ts, funnel-order)` → nondeterministic on the u3 timestamp tie.

### Rubric
- **Communication:** states ordered-funnel semantics and that the denominator is the visit population.
- **Problem Solving:** per-user progress pointer; advance only on the next expected step.
- **Technical Competency:** sort with compound key, dict state, sets for distinct users, safe division.
- **Testing:** verifies u2 (pre-visit signup voids the branch) and u4 (no visit → excluded).
- **Data semantics:** event-grain vs. user-grain; out-of-order and repeated events ignored.
- **Complexity:** O(n log n) sort, O(u) memory; can note a single streaming pass if pre-sorted.

### Grading notes & probes
- "Why does u2 not complete signup — and why does that block activate too?"
- "What's the denominator for the purchase rate — purchasers' visitors, or all visitors?"
- "How would the numbers change if I asked for step-to-step conversion instead?"
- "What if there are zero visits — what does your rate return?" (0.0, guarded division)

---

## Problem 14 — Reconcile ledger payments against bank transactions

**Difficulty:** hard · **Topic:** two-pointer / sorted-stream matching with tolerance + one-use constraint · **Industry:** Banking

### Problem
A treasury team reconciles **internal ledger** payments against **bank** transactions. Both lists
arrive **sorted by timestamp ascending**. A ledger row matches a bank row iff: (a) `amount` is
**equal**, (b) their timestamps are **within 2 minutes inclusive** (`|Δ| ≤ 120 s`), and (c)
**neither row has already been matched** (each bank row is used **at most once**). Process ledger
rows in timestamp order (tie-break `ledger_id`); when several bank rows are eligible for a ledger
row, pick the **earliest bank timestamp**, then the **smallest `bank_id`**. Return three results:
`matches` (list of `{ledger_id, bank_id}` in processing order), `unmatched_ledger_ids`, and
`unmatched_bank_ids`.

**Input — `ledger`:**
```python
[{"ledger_id":"l1","ts":"2026-07-01 09:00","amount":100},
 {"ledger_id":"l2","ts":"2026-07-01 09:03","amount":50},
 {"ledger_id":"l3","ts":"2026-07-01 09:10","amount":100},
 {"ledger_id":"l4","ts":"2026-07-01 09:12","amount":25}]
```
**Input — `bank`:**
```python
[{"bank_id":"b1","ts":"2026-07-01 09:01","amount":100},
 {"bank_id":"b2","ts":"2026-07-01 09:04","amount":50},
 {"bank_id":"b3","ts":"2026-07-01 09:08","amount":100},
 {"bank_id":"b4","ts":"2026-07-01 09:13","amount":30}]
```
l1↔b1 (1 min, $100). l2↔b2 (1 min, $50). l3 ($100, 09:10): b1 is taken, b3 is 09:08 — 2 min away,
inclusive → l3↔b3. l4 ($25) has no $25 bank row → unmatched; b4 ($30) → unmatched.

**Expected output:**
```python
matches = [{"ledger_id":"l1","bank_id":"b1"},
           {"ledger_id":"l2","bank_id":"b2"},
           {"ledger_id":"l3","bank_id":"b3"}]
unmatched_ledger_ids = ["l4"]
unmatched_bank_ids   = ["b4"]
```

### Ideal answer
**Baseline (the trap):** for each ledger row, scan all unused bank rows for an amount+window match →
**O(n·m)**; fine for the whiteboard sample, poor at scale.

**Better — sorted streams + amount-keyed queues:**
```python
from datetime import datetime, timedelta
from collections import defaultdict, deque

def prep(rows, id_col):
    return sorted(({**r, "dt": datetime.strptime(r["ts"], "%Y-%m-%d %H:%M")} for r in rows),
                  key=lambda r: (r["dt"], r[id_col]))

led, bnk = prep(ledger, "ledger_id"), prep(bank, "bank_id")
queues = defaultdict(deque)            # amount -> bank rows admitted so far, in ts order
j, used = 0, set()
matches, unmatched_ledger = [], []
for l in led:
    lo, hi = l["dt"] - timedelta(minutes=2), l["dt"] + timedelta(minutes=2)
    while j < len(bnk) and bnk[j]["dt"] <= hi:          # admit all bank rows up to window top
        queues[bnk[j]["amount"]].append(bnk[j]); j += 1
    q = queues[l["amount"]]
    while q and (q[0]["dt"] < lo or q[0]["bank_id"] in used):  # drop too-early / already-used
        q.popleft()
    if q:
        b = q.popleft(); used.add(b["bank_id"])
        matches.append({"ledger_id": l["ledger_id"], "bank_id": b["bank_id"]})
    else:
        unmatched_ledger.append(l["ledger_id"])
unmatched_bank = [b["bank_id"] for b in bnk if b["bank_id"] not in used]
result = (matches, unmatched_ledger, unmatched_bank)
```
**Reasoning.** This is the **sorted-stream / two-pointer** pattern with three interacting
constraints: equal amount, ≤ 2-min window, and **one-use** per bank row. Because both streams are
time-sorted, a single forward pointer `j` admits bank rows as the ledger time advances; per-amount
queues let the earliest eligible same-amount bank row pop in O(1), satisfying the tie-break
naturally. The window is **inclusive** at ±2 min and the **one-use** set is what makes l3 reach back
to b3 instead of re-grabbing b1. Total **O((n+m) log(n+m))** for the sort, or **O(n+m)** if inputs
are already sorted — versus the O(n·m) brute force.

> **Grading the baseline vs. the optimization.** The **O(n·m) brute force** — for each ledger row,
> scan the unused bank rows for an amount-equal, in-window match, honoring the one-use constraint and
> the earliest-ts/smallest-id tie-break, and auditing **both** unmatched sides — is a **FULL pass on
> paper**. It is correct and the natural whiteboard solution at this scale. The queue-based O(n+m)
> sorted-stream version is an **advanced-only** signal (reward it, don't require it). Don't dock a
> candidate who gives a correct brute force and *names* its O(n·m) cost.

### Likely bad answers
- **Matching one bank row to multiple ledger rows** (no `used` set) → double-counts reconciliations.
- **Amount-only matching**, ignoring the 2-minute window → spurious matches across distant times.
- Choosing the **nearest** bank row rather than the **earliest eligible** one → violates the stated
  tie-break (could pick b3 over an earlier equally-valid row, or vice-versa).
- **Dropping** unmatched ledger/bank rows instead of reporting them — reconciliation's whole point is
  the exceptions.
- Claiming O(n) while running a nested scan over all bank rows for every ledger row.

### Rubric
- **Communication:** restates all three match constraints and the one-use rule before coding.
- **Problem Solving:** exploits the pre-sorted streams; picks earliest-eligible per tie-break.
- **Technical Competency:** datetime parsing, forward pointer, queue/dict bookkeeping, used-set.
- **Testing:** checks the exact 2-min boundary (b3↔l3), the no-amount-match (l4), and the leftover bank (b4).
- **Data semantics:** preserves unmatched rows on **both** sides for audit; one-use integrity.
- **Complexity:** contrasts O(n·m) baseline with O(n+m) sorted-stream — the advanced signal here.

### Grading notes & probes
- "What's your baseline cost, and what does the sorted structure buy you?"
- "Why can a bank row only be matched once — show me where your code enforces it."
- "If two bank rows tie on amount and both fall in the window, which wins and why?"
- "What if the inputs weren't pre-sorted — what changes in your complexity?"

---

## Problem 15 — Latest lab before a visit (no future leakage)

**Difficulty:** hard · **Topic:** backward as-of join, future-data exclusion, missing-match · **Industry:** Health care

### Problem
Attach to each appointment the patient's **most recent A1C lab** taken **at or before** the
appointment time and **no more than 90 days earlier** (inclusive). A lab taken **after** the
appointment must never be used — that would be **future leakage**. If no eligible lab exists, report
`lab_ts = None` and `a1c_value = None` (keep the appointment row). **Tie-break:** if two eligible
labs share the latest timestamp, take the one with the **larger `lab_id`** (descending). Output one
row per appointment, sorted by `appt_id`, columns `appt_id, patient_id, lab_ts, a1c_value`
(`lab_ts` formatted `YYYY-MM-DD HH:MM`).

**Input — `appointments`:**
```python
[{"appt_id":"a1","patient_id":"p1","appt_ts":"2026-05-01 09:00"},
 {"appt_id":"a2","patient_id":"p1","appt_ts":"2026-08-01 09:00"},
 {"appt_id":"a3","patient_id":"p2","appt_ts":"2026-05-10 10:00"},
 {"appt_id":"a4","patient_id":"p3","appt_ts":"2026-05-10 10:00"}]   # p3 has no labs
```
**Input — `labs`:**
```python
[{"lab_id":"l1","patient_id":"p1","lab_ts":"2026-02-01 09:00","a1c_value":7.1}, # eligible but older
 {"lab_id":"l2","patient_id":"p1","lab_ts":"2026-04-20 08:00","a1c_value":6.8}, # latest eligible, a1
 {"lab_id":"l3","patient_id":"p1","lab_ts":"2026-08-01 09:30","a1c_value":6.5}, # AFTER a2 (leak)
 {"lab_id":"l4","patient_id":"p2","lab_ts":"2026-05-10 10:00","a1c_value":8.0}, # ts tie w/ l5
 {"lab_id":"l5","patient_id":"p2","lab_ts":"2026-05-10 10:00","a1c_value":7.9}]
```
a1 (May 1): both l1 (Feb 1, 89 days before — inside the 90-day window) and l2 (Apr 20) are eligible;
l2 is the **more recent**, so it wins → **6.8**. a2 (Aug 1 09:00): l3 is Aug 1 **09:30**, i.e.
*after* the appointment → excluded as leakage; no other eligible lab → **None**. a3: l4 and l5 tie at
exactly the appt time; larger `lab_id` `l5` wins → **7.9**. a4: p3 has no labs → **None**.

**Expected output:**

| appt_id | patient_id | lab_ts | a1c_value |
|---|---|---|---|
| a1 | p1 | 2026-04-20 08:00 | 6.8 |
| a2 | p1 | *None* | *None* |
| a3 | p2 | 2026-05-10 10:00 | 7.9 |
| a4 | p3 | *None* | *None* |

### Ideal answer
```python
a = appointments.copy(); l = labs.copy()
a["appt_ts"] = pd.to_datetime(a["appt_ts"]); l["lab_ts"] = pd.to_datetime(l["lab_ts"])
joined = a.merge(l, on="patient_id", how="left")                 # appointment grain preserved
eligible = joined[joined["lab_ts"].notna()
    & (joined["lab_ts"] <= joined["appt_ts"])                    # at/before — no future leakage
    & (joined["lab_ts"] >= joined["appt_ts"] - pd.Timedelta(days=90))].copy()
eligible = eligible.sort_values(["appt_id", "lab_ts", "lab_id"],
                                ascending=[True, False, False])   # latest ts, then larger lab_id
latest = eligible.drop_duplicates("appt_id", keep="first")[["appt_id", "lab_ts", "a1c_value"]]
out = a[["appt_id", "patient_id"]].merge(latest, on="appt_id", how="left")
out["lab_ts"] = out["lab_ts"].dt.strftime("%Y-%m-%d %H:%M")
result = out.sort_values("appt_id").reset_index(drop=True)
# Footnote, NOT graded: to literally render NaN/NaT as None in the report (pandas keeps NaN on
# float/object columns), append `.astype(object).where(pd.notna(out), None)`. This is a cosmetic
# dtype quirk — accept NaN and None as equivalent "no eligible lab" markers.
```
**Reasoning.** This is a **backward as-of join**: per appointment, the answer is the *latest* lab in
the window `[appt − 90d, appt]`. The output grain is the **appointment**, so the merge is **left**
(a4 with no labs must survive) and unmatched appointments report a missing value, not vanish. The
crux — and the real hard core to grade — is the **leakage guard** `lab_ts <= appt_ts`: l3 (30
minutes *after* a2) is a future value and must be excluded; using a patient's overall latest lab
would silently leak it. The descending sort on `(lab_ts, lab_id)` plus `drop_duplicates(keep="first")`
implements "latest, tie to larger id." Baseline is O(a·l) per-appointment scans; the join/sort is
O((a+l) log(a+l)).

**Do not grade the NaN→None dtype coercion as a failure.** A candidate who leaves `NaN`/`NaT` in the
missing cells (instead of literal `None`) has solved the problem — accept `NaN`/`None` as equivalent
"no eligible lab" markers. The `astype(object).where(...)` cast is a presentational pandas quirk
(see footnote above), **not** part of the graded logic.

### Likely bad answers
- **Using each patient's overall latest lab** → grabs l3 for a2, leaking a post-appointment value
  (the headline error this problem is built to catch).
- **Inner join** → drops a4 (no labs) silently instead of reporting `None`.
- Comparing **calendar months** or date strings for the 90-day window instead of real datetime diffs.
- No deterministic tie-break on the l4/l5 timestamp tie → nondeterministic a3.
  *(Note: leaving `NaN`/`NaT` rather than literal `None` in the missing cells is **not** a bad
  answer here — it is an accepted equivalent; see the reasoning above.)*

### Rubric
- **Communication:** states the at/before leakage rule and the 90-day inclusive window up front.
- **Problem Solving:** appointment grain preserved; latest-in-window selected per appointment.
- **Technical Competency:** left merge, boolean window filter, descending sort + dedup. (NaN→None
  coercion is a non-penalized footnote, not a graded item.)
- **Testing:** verifies l3 excluded (leakage), a4 → None (missing), l5 wins the a3 tie.
- **Data semantics:** future-data exclusion; report-missing vs. drop; deterministic tie-break.
- **Complexity:** notes join expansion and O(a·l) baseline; can sketch per-patient sorted search.

### Grading notes & probes
- "Why is lab l3 excluded for a2 — what would happen to your model if you used it?" (leakage)
- "a4's patient has no labs — is a4 in your output? With what values?"
- "Two labs tie at the appointment instant — which wins, and is your rule deterministic?"
- "At hundreds of labs per patient, how would you avoid the full cross-join?"

---

## Problem 16 — Plays log → wide genre × month listening matrix

**Difficulty:** medium-hard · **Topic:** pivot/reshape + missing-cell fill + aggregation grain · **Industry:** Entertainment / Streaming

### Problem
A music-streaming team has a **long** event log: one row per play, with the track's `genre`, the
`play_date`, and `minutes` listened. Reshape it into a **wide matrix**: one **row per genre**, one
**column per calendar month** (`YYYY-MM`), each cell holding the **total minutes** listened for that
genre in that month. A genre with **no plays in a given month** must show **0** (not a blank / NaN) —
the matrix has to be dense so it can feed a dashboard. Include the `genre` column; sort rows by
`genre` ascending, and put month columns in ascending month order.

**Input — `plays`:**

| play_id | genre | play_date | minutes |
|---|---|---|---|
| 1 | pop | 2025-01-05 | 30 |
| 2 | pop | 2025-01-20 | 10 |
| 3 | rock | 2025-02-02 | 25 |
| 4 | jazz | 2025-01-15 | 40 |
| 5 | pop | 2025-02-10 | 15 |
| 6 | rock | 2025-03-01 | 50 |

Genres: jazz, pop, rock. Months: 2025-01, 2025-02, 2025-03. Note pop's two January plays **sum**
into one cell (40); jazz only ever plays in January, so its Feb/Mar cells must be **filled 0**; rock
never plays in January (→ 0).

**Expected output** (columns `genre, 2025-01, 2025-02, 2025-03`):

| genre | 2025-01 | 2025-02 | 2025-03 |
|---|---|---|---|
| jazz | 40 | 0 | 0 |
| pop | 40 | 15 | 0 |
| rock | 0 | 25 | 50 |

### Ideal answer
```python
p = plays.copy()
p["month"] = pd.to_datetime(p["play_date"]).dt.to_period("M").astype(str)
wide = (p.pivot_table(index="genre", columns="month", values="minutes",
                      aggfunc="sum", fill_value=0)      # SUM at (genre, month) grain; missing -> 0
          .reset_index()
          .sort_values("genre").reset_index(drop=True))
wide.columns.name = None                                # drop the 'month' axis label
result = wide
```
**Reasoning.** Three things must be right. (1) The **aggregation grain** is `(genre, month)` and the
aggregator is **sum** — pop's two January plays collapse to a single 40-minute cell, so the candidate
must aggregate *before* (or *while*) pivoting, not pivot raw rows. (2) **Missing genre×month cells
get filled 0** (`fill_value=0`) — the dashboard needs a dense matrix, and a blank/NaN cell is the
classic reshape miss. (3) Months come from **parsed dates** (`to_period("M")`), not string slicing.
Equivalent plain approach: `groupby(["genre","month"]).sum()` then `.unstack(fill_value=0)`.
Complexity O(n) to bucket + O(g·m) to densify.

### Likely bad answers
- **`pivot` instead of `pivot_table`** (or `aggfunc` omitted) — raises/duplicates because pop has two
  January rows; the candidate must aggregate-then-reshape.
- **Forgetting `fill_value=0`** → NaN cells for jazz-Feb, rock-Jan; a downstream sum or plot then
  breaks or misreports. The headline reshape error.
- **Wrong grain** — pivoting on `play_date` (daily) instead of month, producing one column per day.
- String-slicing the month (`play_date[:7]`) → dates-as-strings; breaks on non-ISO input.

### Rubric
- **Communication:** restates the target shape (rows=genre, cols=month, cell=total minutes) and the fill rule.
- **Problem Solving:** aggregate at `(genre, month)` then reshape; plans the missing-cell fill.
- **Technical Competency:** correct `pivot_table`/`unstack` with `aggfunc="sum"` and `fill_value=0`.
- **Testing:** verifies pop's two Jan plays sum to 40 and jazz-Feb / rock-Jan show 0.
- **Data semantics:** long→wide grain; dense-matrix fill decision; month from parsed dates.
- **Complexity:** O(n) aggregate + O(g·m) densify; no row-by-row Python pivot loop.

### Grading notes & probes
- "Pop has two January plays — what's in the pop/2025-01 cell, and why?"
- "Jazz never plays in February — what does that cell show, and how does your code guarantee it?"
- "What changes if I want **average** minutes per play instead of total?" (`aggfunc="mean"`)
- "How would you go back from this wide matrix to the long form?" (`melt`)

---

## Problem 17 — Expected-vs-shipped SKU reconciliation (set algebra)

**Difficulty:** medium · **Topic:** set intersection / difference / union · **Industry:** Supply chain

### Problem
A warehouse has an **expected** pick list for the week (the SKUs that *should* ship) and an
**actual** shipped log (the SKUs that *did* ship — possibly with **duplicate** lines for the same
SKU). Report three lists, each **sorted ascending**: `missing` = SKUs expected but **not** shipped,
`unexpected` = SKUs shipped but **not** expected, and `fulfilled` = SKUs that were both expected and
shipped. Plain Python.

**Input:**
```python
expected = ["SKU1", "SKU2", "SKU3", "SKU4"]
actual   = ["SKU2", "SKU3", "SKU5", "SKU3"]   # SKU3 appears twice; SKU5 is unexpected
```
SKU1 and SKU4 were expected but never shipped → `missing`. SKU5 shipped but wasn't expected →
`unexpected`. SKU2 and SKU3 are in both → `fulfilled` (SKU3's duplicate line collapses to one).

**Expected output:**
```python
missing    = ["SKU1", "SKU4"]
unexpected = ["SKU5"]
fulfilled  = ["SKU2", "SKU3"]
```

### Ideal answer
```python
E, A = set(expected), set(actual)          # dedup both sides up front
missing    = sorted(E - A)                 # expected but not shipped  (set difference)
unexpected = sorted(A - E)                 # shipped but not expected  (reverse difference)
fulfilled  = sorted(E & A)                 # in both                   (intersection)
result = (missing, unexpected, fulfilled)
```
**Reasoning.** This is **set algebra**: `E - A`, `A - E`, and `E & A` answer the three questions
directly and in **O(n + m)**. Building sets first also handles the **duplicate** SKU3 line for free —
membership, not count, is what matters here, so SKU3 appears once in `fulfilled`. The two
differences are **directional** (`E - A ≠ A - E`); swapping them mislabels missing vs. unexpected.
Final lists are sorted for a deterministic report.

### Likely bad answers
- **Nested-loop membership** (`for s in expected: if s in actual: ...`) with `actual` left as a list
  → O(n·m) and easy to get the direction wrong; the set form is both faster and clearer.
- **Confusing the two differences** — reporting `A - E` as "missing" — a directional slip that
  inverts the business meaning.
- **Not deduping** → SKU3 reported twice in `fulfilled`, or duplicate-driven miscounts if they count
  instead of test membership.
- Forgetting to **sort** → nondeterministic list order (sets are unordered).

### Rubric
- **Communication:** restates the three questions and which difference direction means what.
- **Problem Solving:** maps each output to a set operation; dedups before comparing.
- **Technical Competency:** correct `-`, `&`, sorted output; sets built once.
- **Testing:** verifies SKU3's duplicate collapses and the two differences aren't swapped.
- **Data semantics:** membership vs. count; directional difference; dedup decision.
- **Complexity:** O(n + m) with sets vs. O(n·m) nested-loop membership.

### Grading notes & probes
- "Which set operation gives 'shipped but shouldn't have been'? Show me the direction."
- "SKU3 shipped twice — does it appear twice anywhere in your output? Why not?"
- "If I also wanted the **total set of SKUs touched this week**, expected or shipped?" (`E | A`, union)
- "What's your cost if `actual` stays a list and you test membership in it?" (O(n·m))

---

## Problem 18 — Normalize messy vendor names, then dedup spend

**Difficulty:** medium-hard · **Topic:** string normalize/parse + group-and-sum · **Industry:** Consulting / Retail

### Problem
A consulting team is rolling up vendor spend, but the `raw_vendor` field is **dirty**: inconsistent
**casing**, **leading/trailing whitespace**, and **internal multiple spaces** mean the *same* vendor
appears under several spellings. **Normalize** each name — strip outer whitespace, lowercase, and
**collapse runs of internal whitespace to a single space** — then report **total spend per
normalized vendor**. Output columns `vendor, total_spend`, sorted by `vendor` ascending.

**Input — `rows`:**

| raw_vendor | spend |
|---|---|
| `"  Acme Corp "` | 100.0 |
| `"ACME CORP"` | 50.0 |
| `"acme   corp"` | 25.0 |
| `"Globex"` | 80.0 |
| `"globex "` | 20.0 |
| `"Initech"` | 40.0 |

The first three rows are **all** `"acme corp"` after normalization (outer spaces stripped, lowercased,
the triple internal space in row 3 collapsed) → they sum to **175.0**. `"Globex"` and `"globex "`
both normalize to `"globex"` → **100.0**. `"Initech"` → `"initech"` → **40.0**.

**Expected output:**

| vendor | total_spend |
|---|---|
| acme corp | 175.0 |
| globex | 100.0 |
| initech | 40.0 |

### Ideal answer
```python
def norm(s):
    return " ".join(s.lower().split())      # lower + strip outer + collapse internal whitespace

r = rows.copy()
r["vendor"] = r["raw_vendor"].map(norm)
result = (r.groupby("vendor")["spend"].sum()
            .reset_index(name="total_spend")
            .sort_values("vendor").reset_index(drop=True))
```
**Reasoning.** The discriminating skill is the **normalization before grouping** — without it,
`"  Acme Corp "`, `"ACME CORP"`, and `"acme   corp"` group as three distinct vendors and the rollup
is wrong. The idiom `" ".join(s.lower().split())` does all three cleanups at once: `.split()` with no
argument splits on **any** run of whitespace and drops empties, so it strips outer *and* collapses
internal spaces; `.lower()` unifies casing. Only after normalizing is the `groupby`-sum meaningful.
Complexity O(n) over rows (string ops are on short names).

### Likely bad answers
- **Grouping on `raw_vendor` directly** — three "Acme" spellings stay separate; the headline error,
  silently fragmenting the spend rollup.
- **`.strip().lower()` only** (no internal-whitespace collapse) → `"acme   corp"` (triple space)
  stays distinct from `"acme corp"`; row 3's 25.0 splits off into its own group.
- **`.replace("  ", " ")` once** — collapses doubles but not triples/longer runs (a 3-space gap
  becomes a 2-space gap); `split()/join` is the robust fix.
- Title-casing or other lossy normalization that merges genuinely different vendors.

### Rubric
- **Communication:** names the three defects (case, outer ws, internal ws) and the normalize-then-group plan.
- **Problem Solving:** normalize **before** aggregating; picks a robust whitespace-collapse idiom.
- **Technical Competency:** correct `" ".join(s.lower().split())` (or regex `\s+`); clean groupby-sum.
- **Testing:** verifies the three Acme spellings collapse to 175.0 and the triple-space row joins them.
- **Data semantics:** dedup-via-normalization; consistent canonical key before grouping.
- **Complexity:** O(n) normalize + O(n) hash-group; no nested name comparisons.

### Grading notes & probes
- "Row 3 has three spaces between the words — does `.strip()` fix that? What does?"
- "Walk me through why all three Acme rows land in one group."
- "Vendor codes sometimes carry a suffix like `acme-corp-US`. How would you parse off the region before grouping?" (split on `-`, keep the stem)
- "Is title-casing a safe normalization?" (risky — can merge or fail to merge depending on data; lowercase is the safe canonical)

---

## Problem 19 — How many people did a referral spread to (reachable downstream set)

**Difficulty:** hard · **Topic:** shallow graph traversal (BFS/DFS on an edge list) · **Industry:** Telecom

### Problem
A mobile carrier runs a friend-referral program. Each row of `referrals` says **`referrer`** invited
**`referred`** (a directed edge). Given a starting subscriber `root`, report **how many distinct
subscribers are reachable downstream** of `root` through one or more referral hops — i.e. the people
`root` recruited, the people *they* recruited, and so on. **Exclude `root` itself.** The graph may
have **multiple paths to the same person** (count them once) and **disconnected components** (people
in another referral tree are not reachable). Return the sorted list of reachable subscriber IDs and
the count. Plain Python.

**Input — `referrals`:**
```python
[{"referrer":"A","referred":"B"},
 {"referrer":"A","referred":"C"},
 {"referrer":"B","referred":"D"},
 {"referrer":"C","referred":"D"},   # D reachable via TWO paths -> count once
 {"referrer":"D","referred":"E"},
 {"referrer":"F","referred":"G"}]   # separate tree -> not reachable from A
root = "A"
```
A invited B and C; B and C both invited D (two paths, but D counts **once**); D invited E. F→G is a
separate referral tree, unreachable from A.

**Expected output:**
```python
reachable = ["B", "C", "D", "E"]   # sorted; root "A" excluded
count = 4
```

### Ideal answer
```python
from collections import defaultdict, deque

adj = defaultdict(list)
for e in referrals:
    adj[e["referrer"]].append(e["referred"])

seen = {root}
q = deque([root])
while q:
    node = q.popleft()
    for nxt in adj[node]:
        if nxt not in seen:        # the visited-set is what dedups multi-path nodes
            seen.add(nxt)
            q.append(nxt)
reachable = sorted(seen - {root})
count = len(reachable)
```
**Reasoning.** Build an **adjacency list** from the edge rows once (O(E)), then do a **BFS/DFS** with
a **visited set**. The visited set is load-bearing twice: it prevents **re-visiting D** (reached via
both B and C) and it makes the traversal terminate even if the data had a **cycle**. Excluding `root`
from the final answer is a stated-grain decision. DFS (recursion or an explicit stack) is equally
acceptable. Complexity **O(V + E)** — linear in the graph.

### Likely bad answers
- **One hop only** — returning just `root`'s direct invitees (`B, C`) and forgetting the transitive
  recruits (`D, E`). The central "downstream of any depth" miss.
- **No visited set** → D enqueued twice (double-counted), and any cycle in real data would loop
  forever.
- **Counting edges, not distinct people** → D counted twice because two edges point to it.
- Scanning the whole edge list once per frontier node (`O(V·E)`) instead of pre-building adjacency.
- Treating the graph as **undirected** → walking *up* from B back to A, inflating the set.

### Rubric
- **Communication:** restates "reachable at any depth, root excluded, count once."
- **Problem Solving:** edge list → adjacency → BFS/DFS with a visited set.
- **Technical Competency:** correct adjacency build; `seen` set dedup; queue/stack traversal.
- **Testing:** verifies D (two paths) counts once and F/G (other tree) are excluded.
- **Data semantics:** directed edges; transitive reachability; distinct-node count.
- **Complexity:** names O(V + E); avoids the O(V·E) repeated-scan trap.

### Grading notes & probes
- "D is reached from both B and C — how does your code count it once?"
- "What if the referral data had a cycle (A→B→A)? Does your code terminate?" (yes, visited set)
- "Is F reachable from A? Why not?" (separate component)
- "Now report the **depth** of each reachable person (hops from root)." (BFS level — track distance
  on enqueue)

---

## Problem 20 — Peak concurrent streaming sessions

**Difficulty:** medium-hard · **Topic:** interval sweep / maximum overlap, half-open boundary · **Industry:** Gaming

### Problem
A cloud-gaming platform needs to size its server fleet. Given streaming `sessions` each with a
`start` and `end` timestamp, report the **maximum number of sessions that were ever live at the same
instant** (the peak concurrency). Treat each session as occupying the **half-open** interval
`[start, end)` — a session that **ends exactly when another starts does not overlap** it (the server
frees up at `end`). Return a single integer. Timestamps are `YYYY-MM-DD HH:MM`.

**Input — `sessions`:**
```python
[{"session_id":"s1","start":"2026-03-01 10:00","end":"2026-03-01 10:30"},
 {"session_id":"s2","start":"2026-03-01 10:15","end":"2026-03-01 10:45"},
 {"session_id":"s3","start":"2026-03-01 10:20","end":"2026-03-01 10:25"},
 {"session_id":"s4","start":"2026-03-01 10:45","end":"2026-03-01 11:00"},
 {"session_id":"s5","start":"2026-03-01 11:00","end":"2026-03-01 11:10"}]
```
During `10:20–10:25`, s1, s2, and s3 are **all** live → 3 concurrent. s4 starts exactly when s2 ends
(10:45) — **half-open**, so they do **not** overlap. s5 starts when s4 ends (11:00) — also no overlap.

**Expected output:** `3`

### Ideal answer
```python
import pandas as pd

events = []
for s in sessions:
    events.append((pd.to_datetime(s["start"]), 1))    # +1 on start
    events.append((pd.to_datetime(s["end"]),  -1))    # -1 on end
# at equal timestamps process ends (-1) BEFORE starts (+1): half-open [start, end)
events.sort(key=lambda x: (x[0], x[1]))
cur = peak = 0
for _, delta in events:
    cur += delta
    peak = max(peak, cur)
result = peak
```
**Reasoning.** The classic **sweep-line / +1-−1 events** pattern: explode each interval into a
`+1` start event and a `−1` end event, sort by time, and track the running count, recording its
maximum. The **half-open boundary is the crux**: at a tie between an end and a start at the same
instant, the **end must be processed first** (so s4 at 10:45 does not stack on s2). Sorting the
`(time, delta)` tuples puts `−1` before `+1` automatically because `−1 < +1`. Complexity
**O(n log n)** for the sort. (An interval-tree or per-minute bucketing would also work but is heavier
than needed.)

### Likely bad answers
- **Counting `len(sessions)`** or the number of distinct start times — ignores actual overlap.
- **O(n²) pairwise overlap** check of every interval against every other — correct but doesn't scale,
  and easy to get the boundary wrong.
- **Wrong tie order** — processing `+1` before `−1` at equal times → s4 wrongly stacks on s2,
  reporting closed-interval `[start, end]` semantics when the problem says half-open.
- Comparing timestamps as **strings** — works only for ISO format; signals dates-as-strings.

### Rubric
- **Communication:** clarifies the half-open `[start, end)` boundary *before* coding.
- **Problem Solving:** sweep-line +1/−1 events; running max.
- **Technical Competency:** correct event sort with the end-before-start tie rule.
- **Testing:** verifies the 10:20–10:25 triple-overlap and the s2/s4 boundary non-overlap.
- **Data semantics:** half-open interval; "concurrent" = overlapping live intervals.
- **Complexity:** O(n log n) sweep vs. O(n²) pairwise — should name both.

### Grading notes & probes
- "s4 starts exactly when s2 ends — do they overlap? Show me your tie rule."
- "What's your complexity, and what would the brute-force pairwise check cost?"
- "How would you also report the **time window** when the peak occurred?" (track the interval between
  the event that hit the peak and the next event)
- "What if `end < start` in a dirty row — what should happen?" (flag/validate; a negative interval is bad data)

---

## Problem 21 — Top-2 products per region

**Difficulty:** medium · **Topic:** groupby + rank-within-group + tie-break · **Industry:** E-commerce

### Problem
An e-commerce team wants the **two best-selling products in each region** by `units`. Within a
region, rank products by `units` **descending**; **tie-break** on equal units by `product` name
**ascending**. Return at most the **top 2 per region** (a region with only one product returns just
that one). Output columns `region, product, units`, sorted by `region` ascending then by the
within-region rank (units desc, product asc).

**Input — `sales`:**

| region | product | units |
|---|---|---|
| West | P1 | 100 |
| West | P2 | 100 |
| West | P3 | 50 |
| East | P4 | 80 |
| East | P5 | 30 |
| East | P6 | 30 |
| North | P7 | 10 |

West: P1 and P2 **tie at 100** → alphabetical → P1, P2 (P3 drops off). East: P4 (80), then P5 and P6
**tie at 30** → alphabetical → P5 wins the 2nd slot, P6 drops. North: only P7.

**Expected output** (columns `region, product, units`):

| region | product | units |
|---|---|---|
| East | P4 | 80 |
| East | P5 | 30 |
| North | P7 | 10 |
| West | P1 | 100 |
| West | P2 | 100 |

### Ideal answer
```python
s = sales.sort_values(["region", "units", "product"],
                      ascending=[True, False, True])     # region asc; within: units desc, name asc
result = s.groupby("region").head(2).reset_index(drop=True)
```
**Reasoning.** The whole problem is **rank-within-group**: sort by the **compound key**
`(region asc, units desc, product asc)` so that, *within* each region, the rows are already in
rank order, then `groupby("region").head(2)` slices the top 2 per group. The **explicit tie-break
on `product`** is load-bearing — without it the 2nd East slot (P5 vs P6) and the West order are
nondeterministic. `head(2)` naturally returns just one row for North (a single-product region).
Plain-Python equivalent: bucket rows per region into a dict, sort each list by `(-units, product)`,
take `[:2]`. Complexity O(n log n).

### Likely bad answers
- **`nlargest(2, "units")` per group with no tie-break** → arbitrary winner between P5 and P6, and
  arbitrary West order; fails the stated convention.
- **Global top-2** (across all regions) instead of per-region — answers a different question.
- `groupby("region")["units"].rank()` with **default tie method** (`average`) producing fractional
  ranks that then mis-filter the ties.
- Sorting by `units` only and trusting stable-sort/insertion order for the tie — not the requested
  alphabetical rule.

### Rubric
- **Communication:** states the within-region rank and the `product`-ascending tie-break before coding.
- **Problem Solving:** sort by compound key → `groupby().head(2)` (rank-within-group idiom).
- **Technical Competency:** correct `ascending=[...]` per column; clean group slice.
- **Testing:** verifies West's P1/P2 tie order and East's P5-over-P6 tie resolution; North returns one row.
- **Data semantics:** per-group ranking; deterministic tie-break; ≤2 (not exactly 2) rows.
- **Complexity:** O(n log n) sort; no per-group nested scan.

### Grading notes & probes
- "P5 and P6 both sold 30 in East — which makes the top 2 and why?"
- "North has only one product — how many rows does it contribute?"
- "How would top-**k** for a parameterized k change your code?" (`head(k)`)
- "What if I wanted ties to **both** make the cut (so West returns 3 rows)?" (rank with `method='min'`, keep rank ≤ 2)

---

## Problem 22 — Cohort retention triangle (month-0..N grid)

**Difficulty:** medium-hard · **Topic:** cohort offset + pivot + cohort denominator · **Industry:** Education

### Problem
An online-learning platform wants a **retention triangle**. Each learner belongs to a **signup
cohort** (their `signup_month`). For each cohort and each **month offset** `k = 0, 1, 2, …` (months
since signup), report the **fraction of the cohort that was active** in that offset month —
`active_users(cohort, k) / cohort_size(cohort)`. The **denominator is the full cohort size** (count
once per learner), held constant across all offsets. Offset 0 is the signup month itself. A learner
active **multiple times** in a month counts once for that month. **Ignore** any activity *before*
signup (negative offset). Build a wide grid: one **row per `signup_month`**, one **column per offset
`k`**, cells = retention fraction rounded to **3 dp**, **missing cohort×offset cells filled 0.0**.
Sort rows by `signup_month`, columns by ascending offset. Months are `YYYY-MM`.

**Input — `activity`** (one row per learner-active-month):

| user_id | signup_month | active_month |
|---|---|---|
| u1 | 2025-01 | 2025-01 |
| u1 | 2025-01 | 2025-02 |
| u2 | 2025-01 | 2025-01 |
| u2 | 2025-01 | 2025-03 |
| u3 | 2025-02 | 2025-02 |
| u3 | 2025-02 | 2025-03 |
| u4 | 2025-02 | 2025-02 |

Cohort `2025-01` has **2** learners (u1, u2). Offset 0 (Jan): both active → 2/2 = **1.0**. Offset 1
(Feb): only u1 → **0.5**. Offset 2 (Mar): only u2 → **0.5**. Cohort `2025-02` has **2** learners
(u3, u4). Offset 0 (Feb): both → **1.0**. Offset 1 (Mar): only u3 → **0.5**. Offset 2: none → **0.0**.

**Expected output** (columns `signup_month, 0, 1, 2`):

| signup_month | 0 | 1 | 2 |
|---|---|---|---|
| 2025-01 | 1.0 | 0.5 | 0.5 |
| 2025-02 | 1.0 | 0.5 | 0.0 |

### Ideal answer
```python
a = activity.copy()
sp = pd.to_datetime(a["signup_month"], format="%Y-%m").dt.to_period("M")
ap = pd.to_datetime(a["active_month"], format="%Y-%m").dt.to_period("M")
a["offset"] = (ap - sp).apply(lambda x: x.n)          # whole-month offset from signup
a = a[a["offset"] >= 0]                                # drop pre-signup activity
size = a.groupby("signup_month")["user_id"].nunique()  # cohort size = distinct learners
act = (a.groupby(["signup_month", "offset"])["user_id"].nunique()
         .reset_index(name="active"))
act["retention"] = act.apply(
    lambda r: round(r["active"] / size[r["signup_month"]], 3), axis=1)
grid = (act.pivot_table(index="signup_month", columns="offset",
                        values="retention", fill_value=0.0)
           .reset_index())
grid.columns.name = None
result = grid
```
**Reasoning.** Three load-bearing decisions. (1) **Offset = active_month − signup_month in whole
months** (use period subtraction, not day math); a learner's signup month is offset 0. (2) The
**denominator is the cohort size — distinct learners, counted once** — and is the **same across every
offset** (it does *not* shrink to "who was active last month"); this is the defining property of a
retention triangle and the most common place to go wrong. (3) **Distinct-active per cell** (`nunique`)
so a learner active twice in a month isn't double-counted, then **pivot with `fill_value=0.0`** so
empty cohort×offset cells are dense `0.0`, not NaN. Complexity O(n) to bucket + O(cohorts·offsets) to
densify.

### Likely bad answers
- **Denominator = previous offset's active count** (step-to-step retention) instead of the constant
  cohort size → a different metric; the headline trap.
- **Counting activity rows, not distinct learners** → a learner active twice inflates the numerator.
- **Not filling 0.0** → NaN in cohort 2025-02's offset-2 cell; the dashboard then misreports.
- Computing the offset by **string math** on `YYYY-MM` (e.g. subtracting the slices) instead of real
  period/date arithmetic — breaks across year boundaries (Dec→Jan).
- Including **pre-signup** activity (negative offset) in the grid.

### Rubric
- **Communication:** states that the denominator is the fixed cohort size and offset 0 is the signup month.
- **Problem Solving:** offset via period diff → distinct-active per cell → pivot with fill.
- **Technical Competency:** period subtraction, `nunique`, `pivot_table(fill_value=0.0)`.
- **Testing:** verifies cohort 2025-01 offsets 1.0/0.5/0.5 and the 2025-02 offset-2 zero cell.
- **Data semantics:** cohort denominator constant across offsets; distinct learners; dense grid.
- **Complexity:** O(n) bucket + O(cohorts·offsets) densify; no per-cohort row loop.

### Grading notes & probes
- "What's the denominator for cohort 2025-01 at offset 2 — the 2 original learners, or whoever was
  active at offset 1?" (the 2 original learners)
- "A learner logged in 5 times in March — how many does that add to the numerator?" (one)
- "Why use period subtraction instead of slicing the `YYYY-MM` strings?" (year boundaries)
- "How would you add a **cohort-size** column to the triangle for context?" (`size` series, joined on signup_month)

---

## Problem 23 — Maximum peak-to-trough revenue drawdown

**Difficulty:** medium-hard · **Topic:** running extremum + drawdown scan · **Industry:** Energy

### Problem
An energy trading desk tracks a daily **cumulative P&L** series and wants the **maximum drawdown** —
the largest **peak-to-trough drop**, where the trough must come **on or after** the peak. Formally,
over the time-ordered series of `value`s, report `max over j of ( running_max(values[0..j]) -
values[j] )` — the worst decline from any prior running high to a later point. Return a single number
(`0.0` if the series only ever rises). Input may arrive **out of day order**; sort by `day` first.

**Input — `series`:**

| day | value |
|---|---|
| 2026-01-01 | 100.0 |
| 2026-01-02 | 120.0 |
| 2026-01-03 | 90.0 |
| 2026-01-04 | 110.0 |
| 2026-01-05 | 70.0 |
| 2026-01-06 | 130.0 |

Running peak hits **120** on Jan 2. The deepest later trough is **70** on Jan 5 →
drawdown `120 − 70 = 50`. The Jan-3 dip to 90 is only a 30 drop from the 120 peak; the final rise to
130 sets a new high but contributes no drawdown. **Max drawdown = 50.0.**

**Expected output:** `50.0`

### Ideal answer
```python
s = series.sort_values("day").reset_index(drop=True)    # enforce chronological order
running_max = float("-inf")
max_dd = 0.0
for v in s["value"]:
    running_max = max(running_max, v)                   # highest peak seen so far
    max_dd = max(max_dd, running_max - v)               # drop from that peak to here
result = max_dd
```
**Reasoning.** A **single left-to-right pass** maintaining the **running maximum** seen so far; at
each point the candidate drawdown is `running_max − value`, and the answer is the max of those. The
key insight is that the trough must be **on or after** the peak — which the running-max-then-subtract
order guarantees (you only ever subtract from a peak at or before the current point). Two subtleties:
**sort by day first** (input is unordered), and the series can only ever rise → drawdown `0.0`.
Complexity **O(n)** after the O(n log n) sort. Vectorized pandas equivalent:
`(s["value"].cummax() - s["value"]).max()`.

### Likely bad answers
- **`max(values) − min(values)`** ignoring order → would pair the global min with the global max even
  if the min came *first*; wrong because the trough must follow the peak.
- **Not sorting** the out-of-order input → a wrong running-max sequence and wrong answer.
- **O(n²)** nested loop scanning every (peak, later-trough) pair — correct but unnecessary; should
  reach the single-pass running-max.
- Forgetting the **non-decreasing series → 0.0** case (initializing `max_dd` to `-inf` and returning it).

### Rubric
- **Communication:** states "trough on/after peak" and that the input must be sorted by day.
- **Problem Solving:** single-pass running-max minus current; or `cummax`-based vectorization.
- **Technical Competency:** correct running-max update order; correct `0.0` floor.
- **Testing:** verifies the peak (120) / trough (70) pairing and that a monotone-rising series → 0.0.
- **Data semantics:** chronological ordering enforced; directional peak→trough.
- **Complexity:** O(n) scan (O(n log n) with the sort); recognizes the naive O(n²) pairing.

### Grading notes & probes
- "Why isn't the answer `max − min` of the whole series? Show me with the Jan-5 value."
- "Your input isn't in day order — where do you sort?"
- "What if P&L only ever rises?" (0.0)
- "Now also report the **peak day and trough day** of the max drawdown." (track the arg at each new max-dd)

---

## Problem 24 — Median time-to-resolution per team

**Difficulty:** medium-hard · **Topic:** grouped median via a supplied formula · **Industry:** Aviation

### Problem
An airline's IT ops wants the **median resolution time** per support `team` (the median is robust to
a few very slow tickets that would skew the mean). Implement the median **from the supplied
definition** — do **not** call a built-in median:

> For a list of `n` values **sorted ascending**: if `n` is **odd**, the median is the **middle**
> value; if `n` is **even**, it is the **average of the two middle** values.

Compute the median `hours` per `team`. Output columns `team, median_hours`, sorted by `team`
ascending.

**Input — `tickets`:**

| team | ticket | hours |
|---|---|---|
| alpha | t1 | 2.0 |
| alpha | t2 | 4.0 |
| alpha | t3 | 6.0 |
| beta | t4 | 10.0 |
| beta | t5 | 20.0 |
| beta | t6 | 30.0 |
| beta | t7 | 40.0 |
| gamma | t8 | 5.0 |

`alpha` has **3** tickets (odd) → middle of `[2,4,6]` = **4.0**. `beta` has **4** (even) → average of
the two middle of `[10,20,30,40]` = `(20+30)/2` = **25.0**. `gamma` has **1** → **5.0**.

**Expected output:**

| team | median_hours |
|---|---|
| alpha | 4.0 |
| beta | 25.0 |
| gamma | 5.0 |

### Ideal answer
```python
def median(vals):
    v = sorted(vals)                       # the formula assumes a SORTED list
    n = len(v)
    mid = n // 2
    if n % 2 == 1:                         # odd -> single middle element
        return float(v[mid])
    return (v[mid - 1] + v[mid]) / 2.0     # even -> mean of the two middle elements

result = (tickets.groupby("team")["hours"]
                 .apply(lambda x: median(list(x)))
                 .reset_index(name="median_hours")
                 .sort_values("team").reset_index(drop=True))
```
**Reasoning.** The graded skill is **implementing the supplied median correctly at the right grain**.
Two things must be right: (1) **sort within each group before indexing** — the formula is defined on a
sorted list, and a group's `hours` arrive unsorted; (2) the **even/odd split** with correct integer
indices — for even `n`, `mid = n//2` gives the upper-middle, so the pair is `v[mid-1], v[mid]`. Wiring
it per group with `groupby().apply` keeps the median **per team** (the grain). A single-element group
(`gamma`) and an even group (`beta`) are the edge cases. Complexity O(n log n) (dominated by the
per-group sorts).

### Likely bad answers
- **Forgetting to sort** the group's values before taking the "middle" → returns an arbitrary element,
  not the median (works only if input happened to be sorted).
- **Off-by-one on even `n`** — averaging `v[mid]` and `v[mid+1]`, or using `v[n//2]` alone for even
  groups → wrong beta median.
- **Computing the mean** instead of the median (defeats the robustness motivation) — or calling
  `.median()` when the task is to implement the formula.
- **Mixing the grain** — one global median over all tickets instead of per team.
- Integer-dividing the even-case average (`//`) and truncating, e.g. returning 25 vs 25.0 incorrectly
  when the two middles average to a non-integer.

### Rubric
- **Communication:** restates the odd/even rule and that the per-group values must be sorted.
- **Problem Solving:** per-group median via the supplied formula; correct grain.
- **Technical Competency:** correct sort, integer index math, even-case averaging, float result.
- **Testing:** verifies alpha (odd→4.0), beta (even→25.0), gamma (single→5.0).
- **Data semantics:** median vs. mean (robustness); per-team grain.
- **Complexity:** O(n log n) from per-group sorts.

### Grading notes & probes
- "beta has 4 tickets — which two values do you average, and what are their indices?"
- "Why sort inside the function — what if a team's hours arrive unordered?"
- "Why might the desk prefer median over mean here?" (robust to a few very slow tickets)
- "How would you extend this to an arbitrary **percentile**, say p90?" (supply the percentile-rank
  formula; interpolate between the two bracketing sorted values)

---

## Problem 25 — Hourly active users with zero-filled empty hours

**Difficulty:** medium · **Topic:** time-bucketing + reindex gap-fill · **Industry:** Logistics

### Problem
A logistics dispatch dashboard needs an **hourly activity curve**. Given driver app `events` with a
timestamp, bucket them into **fixed clock hours** (floor each timestamp to the top of its hour) and
report the number of **distinct drivers active** in each hour. Crucially, **hours with no events must
still appear with a count of 0** — the curve has to be continuous from the **first** active hour to
the **last** active hour, so an empty hour in the middle shows `0`, not a gap. A driver active
multiple times within an hour counts **once**. Output columns `hour, active_users` (hour formatted
`YYYY-MM-DD HH:MM`), sorted by `hour` ascending.

**Input — `events`:**

| user_id | ts |
|---|---|
| u1 | 2026-02-01 08:05 |
| u2 | 2026-02-01 08:50 |
| u1 | 2026-02-01 08:55 |
| u3 | 2026-02-01 10:10 |
| u4 | 2026-02-01 11:00 |

Hour `08:00`: u1 (twice) and u2 → **2** distinct. Hour `09:00`: **no events** → must appear as **0**.
Hour `10:00`: u3 → **1**. Hour `11:00`: u4 → **1**.

**Expected output** (columns `hour, active_users`):

| hour | active_users |
|---|---|
| 2026-02-01 08:00 | 2 |
| 2026-02-01 09:00 | 0 |
| 2026-02-01 10:00 | 1 |
| 2026-02-01 11:00 | 1 |

### Ideal answer
```python
e = events.copy()
e["ts"] = pd.to_datetime(e["ts"])
e["hour"] = e["ts"].dt.floor("h")                       # bucket to the top of the hour
counts = e.groupby("hour")["user_id"].nunique()         # distinct drivers per hour
full = pd.date_range(e["hour"].min(), e["hour"].max(), freq="h")  # every hour, no gaps
out = counts.reindex(full, fill_value=0).reset_index()  # empty hours -> 0
out.columns = ["hour", "active_users"]
out["hour"] = out["hour"].dt.strftime("%Y-%m-%d %H:%M")
result = out
```
**Reasoning.** Two distinct moves. (1) **Bucket** by flooring the timestamp to the hour (`dt.floor("h")`)
and count **distinct** drivers (`nunique`, so u1's two 08:xx events count once). (2) **Densify the time
axis**: the natural groupby only emits hours that *had* events, so 09:00 would be missing — build a
complete `date_range` at hourly frequency from the min to the max active hour and **`reindex(...,
fill_value=0)`** to insert the empty hours as 0. The empty middle hour is the whole point; a candidate
who returns only the three non-empty hours has missed the gap-fill. Complexity O(n) to bucket + O(H)
to densify over the H hours spanned.

### Likely bad answers
- **No reindex / gap-fill** → 09:00 is simply absent; the dashboard curve has a hole and a line chart
  interpolates a wrong value. The headline miss.
- **Counting events, not distinct drivers** → u1's two 08:xx events make the 08:00 bucket read 3.
- **Wrong bucket** — grouping by the raw minute-level timestamp (no floor) → one bucket per event
  instead of per hour.
- Using `.resample("h").size()` (event count) instead of `nunique` — counts events, not unique drivers
  (though `resample("h")["user_id"].nunique()` *is* a valid alternative that also zero-fills the gap).
- Filling with `NaN` instead of `0`, or forgetting to floor and reindexing on minute keys.

### Rubric
- **Communication:** states the floor-to-hour bucketing and that empty interior hours must show 0.
- **Problem Solving:** bucket + distinct count, then reindex over a complete hourly range.
- **Technical Competency:** `dt.floor("h")`, `nunique`, `date_range` + `reindex(fill_value=0)` (or `resample`).
- **Testing:** verifies the 09:00 zero-fill and that u1's two events count once in 08:00.
- **Data semantics:** unique drivers vs. events; dense continuous time axis.
- **Complexity:** O(n) bucket + O(H) densify over the spanned hours.

### Grading notes & probes
- "There are no events at 09:00 — does it appear in your output? With what value, and how?"
- "u1 has two events in the 8 o'clock hour — does the 08:00 count read 2 or 3?" (2, distinct)
- "Could you do this with `resample`?" (yes: `resample('h')['user_id'].nunique()` zero-fills the gap)
- "What if you needed the curve to start at midnight even if the first event is at 08:00?" (anchor the
  `date_range` start at the day floor, not the first active hour)

---

## Problem 26 — Wide month matrix back to long tidy rows

**Difficulty:** medium · **Topic:** melt/unpivot + drop empty cells · **Industry:** Retail

### Problem
A dashboard handed you a **wide** revenue matrix: one row per `store`, one column per month
(`YYYY-MM`), each cell the revenue for that store-month. A `0` means **no revenue** that month and
should **not** become a row. Reshape it back to a **long/tidy** form with columns
`store, month, revenue`, **one row per non-zero store-month**, sorted by `store` then `month`.

**Input — `wide`:**

| store | 2025-01 | 2025-02 | 2025-03 |
|---|---|---|---|
| A | 100 | 150 | 0 |
| B | 200 | 0 | 300 |

A has no March revenue (0 → dropped); B has no February revenue (0 → dropped).

**Expected output** (columns `store, month, revenue`):

| store | month | revenue |
|---|---|---|
| A | 2025-01 | 100 |
| A | 2025-02 | 150 |
| B | 2025-01 | 200 |
| B | 2025-03 | 300 |

### Ideal answer
```python
m = wide.melt(id_vars="store", var_name="month", value_name="revenue")  # wide -> long
m = m[m["revenue"] != 0]                                                 # drop empty cells
result = m.sort_values(["store", "month"]).reset_index(drop=True)
```
**Reasoning.** This is the **inverse of a pivot**: `melt` with `id_vars="store"` stacks every month
column into `(month, revenue)` pairs. The only judgment call is the **drop-zero** rule — a wide
matrix is dense (every cell present), but the tidy form should carry only the months that actually
had revenue, so the `0` cells are filtered out *after* melting. Note `0` (no revenue) is treated as
"no row," distinct from a genuine `NaN` (which `melt` would also carry). O(rows × months).

### Likely bad answers
- **Hand-looping the columns** (`for col in wide.columns[1:]: ...`) to rebuild rows — works but
  reinvents `melt`; watch for off-by-one on which columns are id vs. value.
- **Forgetting to drop the zeros** → A-March and B-Feb leak in as 0-revenue rows, inflating the
  tidy table the prompt says to keep non-zero.
- **Hard-coding the month column names** instead of using `id_vars` + all-others-melt → breaks when a
  new month column appears.

### Rubric
- **Communication:** restates wide→long and the drop-zero rule before coding.
- **Problem Solving:** recognizes `melt` as the pivot inverse; plans the filter step.
- **Technical Competency:** correct `id_vars`/`var_name`/`value_name`; clean filter and sort.
- **Testing:** verifies A-March / B-Feb are absent and the four non-zero rows remain.
- **Data semantics:** dense-wide vs. sparse-tidy; 0 = no-row decision.
- **Complexity:** O(rows · months); no nested Python rebuild.

### Grading notes & probes
- "A has a 0 in March — does it appear in your tidy output? Why not?"
- "How would you go the other direction, tidy back to wide?" (`pivot_table`)
- "What if a cell were `NaN` instead of `0` — same treatment?" (decide: usually also drop; state it)

---

## Problem 27 — Customers with no orders (anti-join)

**Difficulty:** medium · **Topic:** left merge + `indicator`, `left_only` filter · **Industry:** SaaS

### Problem
You have a `customers` table and an `orders` table. Find the customers who have **never placed an
order** — the rows in `customers` with **no match** in `orders`. Return `customer_id, name`, each
customer **once**, sorted by `customer_id`.

**Input — `customers`:**

| customer_id | name |
|---|---|
| c1 | Ann |
| c2 | Bob |
| c3 | Cy |
| c4 | Dee |

**Input — `orders`:**

| order_id | customer_id |
|---|---|
| 1 | c1 |
| 2 | c1 |
| 3 | c3 |

c1 ordered twice, c3 once. c2 and c4 never ordered.

**Expected output:**

| customer_id | name |
|---|---|
| c2 | Bob |
| c4 | Dee |

### Ideal answer
```python
merged = customers.merge(orders, on="customer_id", how="left", indicator=True)
no_orders = (merged[merged["_merge"] == "left_only"][["customer_id", "name"]]
               .drop_duplicates()                       # guard if customers itself had dups
               .sort_values("customer_id").reset_index(drop=True))
result = no_orders
```
**Reasoning.** An **anti-join**: left-merge with `indicator=True`, then keep rows tagged
**`left_only`** (present in customers, absent from orders). Two subtleties: c1 has **two** orders, so
a naive merge fans out — but those rows are `both`, not `left_only`, so the filter is unaffected; and
because the match could in principle multiply rows, a defensive `drop_duplicates` keeps each
no-order customer once. Equivalent: `customers[~customers["customer_id"].isin(orders["customer_id"])]`.
O(n + m) hash-merge.

### Likely bad answers
- **Inner join then "diff"** by hand — over-complicated and error-prone; the indicator/`isin` form is direct.
- **`isin` against the wrong column** or forgetting the `~` (negation) → returns the customers who
  *did* order, the inverted answer.
- Not deduping when a customer legitimately appears in `orders` many times (only matters for the
  `isin` variant if `customers` has dups) → repeated rows.

### Rubric
- **Communication:** names this as an anti-join (present-here-absent-there).
- **Problem Solving:** left-merge + `indicator`, or `~isin`.
- **Technical Competency:** correct `left_only` filter / negation; clean projection.
- **Testing:** verifies c2 and c4 appear; c1 (multi-order) and c3 do not.
- **Data semantics:** keep-unmatched-left; one row per customer.
- **Complexity:** O(n + m).

### Grading notes & probes
- "c1 has two orders — does the fan-out affect your no-order list? Why not?"
- "Show me the `isin` one-liner version."
- "Now the reverse: orders whose customer isn't in the customers table." (right/anti the other way)

---

## Problem 28 — Forward-fill sensor readings within each sensor

**Difficulty:** medium · **Topic:** grouped `ffill`, no cross-entity bleed · **Industry:** IoT / Manufacturing

### Problem
A sensor feed has occasional **missing readings** (`NaN`). Carry the **last known reading forward**
to fill each gap — but **only within the same `sensor`**: a sensor's first reading must never be
filled from a *different* sensor's value. Rows are given per sensor and date; sort by `sensor, ts`
first. Leave a leading `NaN` (a sensor whose first reading is missing) as `NaN`. Output
`sensor, ts, reading`.

**Input — `readings`:**

| sensor | ts | reading |
|---|---|---|
| s1 | 2025-01-01 | 10.0 |
| s1 | 2025-01-02 | *NaN* |
| s1 | 2025-01-03 | 12.0 |
| s2 | 2025-01-01 | *NaN* |
| s2 | 2025-01-02 | 5.0 |

s1's Jan-02 gap fills forward to **10.0**. s2's **leading** NaN has nothing before it **within s2**,
so it stays `NaN` — crucially it must **not** pick up s1's 12.0.

**Expected output:**

| sensor | ts | reading |
|---|---|---|
| s1 | 2025-01-01 | 10.0 |
| s1 | 2025-01-02 | 10.0 |
| s1 | 2025-01-03 | 12.0 |
| s2 | 2025-01-01 | *NaN* |
| s2 | 2025-01-02 | 5.0 |

### Ideal answer
```python
r = readings.sort_values(["sensor", "ts"]).copy()
r["reading"] = r.groupby("sensor")["reading"].ffill()      # fill forward WITHIN each sensor
result = r.reset_index(drop=True)
```
**Reasoning.** The load-bearing word is **within**: a plain `df["reading"].ffill()` would let s1's
last value bleed across the sensor boundary into s2's leading NaN. **`groupby("sensor").ffill()`**
resets the carry at each group, so s2's leading gap stays `NaN`. Sorting by `(sensor, ts)` first
guarantees "last known" means chronologically previous. O(n log n) for the sort, O(n) fill.

### Likely bad answers
- **Global `ffill()`** with no grouping → s2's Jan-01 NaN wrongly inherits s1's 12.0 — the headline
  cross-entity bleed.
- **`fillna(0)`** or `fillna(mean)` → fabricates a reading instead of carrying the last real one.
- Not **sorting** first → "forward" fills in arbitrary row order, carrying the wrong value.
- Using `bfill` (backfill) → pulls a *future* reading backward, the opposite of "last known."

### Rubric
- **Communication:** states "fill within sensor, leading NaN stays" before coding.
- **Problem Solving:** grouped ffill after a per-entity sort.
- **Technical Competency:** correct `groupby(...).ffill()`; no global fill.
- **Testing:** verifies s1's gap → 10.0 and s2's leading NaN stays NaN (not 12.0).
- **Data semantics:** per-entity carry; leading-gap policy; forward vs. backward.
- **Complexity:** O(n log n) sort + O(n) fill.

### Grading notes & probes
- "s2 starts with a missing reading — what should it be, and how do you stop s1 leaking in?"
- "Forward or backward fill — which does 'last known' mean?"
- "What if you wanted to fill *and* cap the carry to 1 day (don't fill a 5-day gap)?" (limit + gap logic)

---

## Problem 29 — Rank reps with ties: min vs. dense

**Difficulty:** medium · **Topic:** `rank(method=...)`, tie semantics · **Industry:** Sales

### Problem
Rank sales reps by `amount` **descending** (highest = rank 1). Equal amounts **tie**. Produce **two**
rank columns to show you understand tie semantics: `rank_min` (ties share the **lowest** rank and the
next distinct value **skips** — 1,1,3,…) and `rank_dense` (ties share a rank but the next value is the
**next integer**, no gaps — 1,1,2,…). Ranks are integers. Keep input order.

**Input — `sales`:**

| rep | amount |
|---|---|
| r1 | 100 |
| r2 | 100 |
| r3 | 90 |
| r4 | 80 |
| r5 | 80 |

r1 & r2 tie at 100; r4 & r5 tie at 80.

**Expected output:**

| rep | amount | rank_min | rank_dense |
|---|---|---|---|
| r1 | 100 | 1 | 1 |
| r2 | 100 | 1 | 1 |
| r3 | 90 | 3 | 2 |
| r4 | 80 | 4 | 3 |
| r5 | 80 | 4 | 3 |

### Ideal answer
```python
s = sales.copy()
s["rank_min"]   = s["amount"].rank(method="min",   ascending=False).astype(int)
s["rank_dense"] = s["amount"].rank(method="dense", ascending=False).astype(int)
result = s
```
**Reasoning.** The discriminating knowledge is **tie methods**. `method="min"` gives tied rows the
**minimum** of the positions they'd occupy and then **skips** (so after two 1's, the next is 3, a
competition/"1224" ranking). `method="dense"` also ties but advances by **one distinct value** (no
gaps — 1,1,2). The default `method="average"` would yield fractional ranks (r1,r2 → 1.5) and is
almost never what a "rank" report wants. `ascending=False` makes the largest amount rank 1. O(n log n).

### Likely bad answers
- **Default `rank()`** (`method="average"`) → 1.5 for the tied pair; not an integer rank.
- **`ascending=True`** → ranks the *smallest* amount as 1, inverting the leaderboard.
- Hand-rolling ranks with a sort + counter but **mishandling the tie** (incrementing through ties, so
  r2 gets rank 2 instead of 1).
- Confusing `min` and `dense` semantics (claiming `min` gives 1,1,2).

### Rubric
- **Communication:** distinguishes min vs. dense tie behavior up front.
- **Problem Solving:** maps each requested ranking to the correct `method`.
- **Technical Competency:** correct `method` + `ascending=False`; integer cast.
- **Testing:** verifies the gap after the 100-tie (3 vs 2) and that both 80's tie.
- **Data semantics:** competition vs. dense ranking; descending leaderboard.
- **Complexity:** O(n log n).

### Grading notes & probes
- "After the two reps tied at 100, what's the next rank under each method, and why differ?"
- "What does the default `rank()` return for the tie?" (1.5 — average)
- "Which ranking would you use to award 'top 3' prizes fairly?" (depends; discuss skip vs. dense)

---

## Problem 30 — Running account balance per account

**Difficulty:** medium · **Topic:** grouped `cumsum`, per-entity order · **Industry:** Finance

### Problem
Given dated `delta`s per `account`, compute the **running balance** after each transaction —
a cumulative sum **within each account**, in date order, starting from 0. One account's running
total must never include another account's deltas. Sort by `account, day` first. Output
`account, day, delta, balance`.

**Input — `tx`:**

| account | day | delta |
|---|---|---|
| a1 | 2025-01-01 | 100 |
| a1 | 2025-01-02 | -30 |
| a1 | 2025-01-03 | 50 |
| a2 | 2025-01-01 | 200 |
| a2 | 2025-01-02 | -50 |

a1: 100 → 70 → 120. a2 (separate running total): 200 → 150.

**Expected output:**

| account | day | delta | balance |
|---|---|---|---|
| a1 | 2025-01-01 | 100 | 100 |
| a1 | 2025-01-02 | -30 | 70 |
| a1 | 2025-01-03 | 50 | 120 |
| a2 | 2025-01-01 | 200 | 200 |
| a2 | 2025-01-02 | -50 | 150 |

### Ideal answer
```python
t = tx.sort_values(["account", "day"]).copy()
t["balance"] = t.groupby("account")["delta"].cumsum()      # cumulative WITHIN each account
result = t.reset_index(drop=True)
```
**Reasoning.** A grouped **`cumsum`**: the cumulative sum **resets per account** so a2's running
total starts fresh at 200, not at a1's ending 120. The per-entity **sort by date** is required so the
cumulative order is chronological. A global `tx["delta"].cumsum()` would chain a2 onto a1's tail — the
classic cross-entity error. O(n log n) sort + O(n) scan.

### Likely bad answers
- **Global `cumsum()`** with no grouping → a2's first balance reads 320 (carries a1's 120) instead of 200.
- **Not sorting** by date first → running total accumulates in arbitrary order, wrong intermediate balances.
- An `iterrows` loop tracking a single `running` variable that doesn't reset at the account boundary.

### Rubric
- **Communication:** states "per-account, in date order, reset each account."
- **Problem Solving:** grouped cumsum after a per-entity sort.
- **Technical Competency:** correct `groupby(...).cumsum()`.
- **Testing:** verifies a2 starts at 200 (doesn't inherit a1's 120).
- **Data semantics:** per-entity running total; chronological order.
- **Complexity:** O(n log n) sort + O(n).

### Grading notes & probes
- "What's a2's first balance — 200 or 320? Show me why."
- "Where does your sort matter for the running total?"
- "How would you report only the *final* balance per account?" (`groupby.last` after cumsum, or `sum`)

---

## Problem 31 — Detect missing days in a date sequence

**Difficulty:** medium · **Topic:** full `date_range` minus observed dates · **Industry:** Operations

### Problem
A daily ETL job should write **one record per calendar day**. Given the sorted list of dates it
**did** write, find the **missing days** — every calendar date between the **first** and **last**
observed date that has **no record**. Return the missing dates as `YYYY-MM-DD` strings, sorted
ascending. (Don't report days before the first or after the last observed date.)

**Input — `dates`:** `["2025-03-01","2025-03-02","2025-03-04","2025-03-05","2025-03-08"]`

The span is Mar 1 → Mar 8. Present: 1,2,4,5,8. Missing inside the span: **Mar 3, Mar 6, Mar 7**.

**Expected output:** `["2025-03-03","2025-03-06","2025-03-07"]`

### Ideal answer
```python
d = pd.to_datetime(pd.Series(dates)).sort_values()
full = pd.date_range(d.min(), d.max(), freq="D")          # every calendar day in the span
missing = sorted(set(full) - set(d))                      # set difference
result = [x.strftime("%Y-%m-%d") for x in missing]
```
**Reasoning.** Build the **complete** day axis with `date_range(min, max, freq="D")`, then subtract
the **observed** set — what's left is the gaps. Bounding by `min`/`max` enforces "inside the span
only." The dates must be **real datetimes**, not strings, so the range and the diff are meaningful.
O(D) over the span. (Equivalent: `full.difference(pd.DatetimeIndex(d))`.)

### Likely bad answers
- **Diffing consecutive dates** and only reporting a single gap flag (not enumerating each missing
  day) → tells you *that* there's a gap, not *which* days; the prompt wants the days.
- **String comparison / string range** — you can't `date_range` over strings; lexical math on
  `YYYY-MM-DD` won't enumerate calendar days across month ends.
- Including days **before the first / after the last** observed date by hard-coding a month range.

### Rubric
- **Communication:** states "missing days strictly inside the observed span."
- **Problem Solving:** full range minus observed set.
- **Technical Competency:** `date_range(freq="D")`, set/`difference`, parse to datetime.
- **Testing:** verifies 3 missing days; no out-of-span dates leak in.
- **Data semantics:** dense calendar axis; span-bounded.
- **Complexity:** O(D) over the spanned days.

### Grading notes & probes
- "Why bound by min and max — what would happen otherwise?"
- "Could you do this by diffing adjacent dates instead?" (yes, but must enumerate each missing day in a >1 gap)
- "What if the job should run only on weekdays?" (`freq="B"` business-day range)

---

## Problem 32 — First and last price per ticker, plus the change

**Difficulty:** medium · **Topic:** grouped first/last, delta · **Industry:** Finance / Markets

### Problem
For each `ticker`, report its **first** and **last** observed `price` (in date order) and the
**change** (`last − first`). Sort by `date` within each ticker first. Output
`ticker, first, last, change`, sorted by `ticker`.

**Input — `prices`:**

| ticker | date | price |
|---|---|---|
| X | 2025-01-01 | 100.0 |
| X | 2025-01-05 | 110.0 |
| X | 2025-01-10 | 90.0 |
| Y | 2025-01-01 | 50.0 |
| Y | 2025-01-03 | 60.0 |

X: first 100, last 90 → change −10. Y: first 50, last 60 → change +10. (Note last ≠ max — X peaked
at 110 mid-window but **ended** at 90.)

**Expected output:**

| ticker | first | last | change |
|---|---|---|---|
| X | 100.0 | 90.0 | -10.0 |
| Y | 50.0 | 60.0 | 10.0 |

### Ideal answer
```python
p = prices.sort_values(["ticker", "date"])                 # order so first/last are chronological
g = p.groupby("ticker")["price"]
out = pd.DataFrame({"first": g.first(), "last": g.last()}).reset_index()
out["change"] = out["last"] - out["first"]
result = out
```
**Reasoning.** `groupby(...).first()` / `.last()` return the first/last **row in current order**, so
the **sort by date is essential** — otherwise "first" is just whatever row landed first in the frame.
The trap is conflating **last** with **max**: X's last price (90) is *below* its peak (110), and the
change must use the chronological endpoints, not extremes. O(n log n) sort + O(n) group.

### Likely bad answers
- **`min`/`max` instead of first/last** → would report X's change as based on 90↔110, the wrong
  (extreme-based) metric.
- **Not sorting by date** → `first()`/`last()` pick arbitrary rows; nondeterministic endpoints.
- Using `nth(0)`/`nth(-1)` without sorting — same ordering bug.

### Rubric
- **Communication:** clarifies first/last = chronological endpoints, not min/max.
- **Problem Solving:** sort then grouped first/last; compute delta.
- **Technical Competency:** correct `groupby.first()/.last()`; clean subtraction.
- **Testing:** verifies X's last is 90 (not the 110 peak) and change −10.
- **Data semantics:** endpoint vs. extremum; per-entity order.
- **Complexity:** O(n log n).

### Grading notes & probes
- "Is X's 'last' price 90 or 110? Why?"
- "What breaks if you skip the sort?"
- "How would you also return the dates of the first and last prices?" (carry `date` via `agg`)

---

## Problem 33 — Explode a list-of-items column

**Difficulty:** medium · **Topic:** `explode` + drop empty lists · **Industry:** E-commerce

### Problem
Each order row carries an `items` column holding a **Python list** of products. Flatten it to **one
row per (order, item)**. Orders with an **empty list** contribute **no rows**. Output
`order_id, item`, in order-id then list order.

**Input — `orders`:**

| order_id | items |
|---|---|
| 1 | `["apple","pear"]` |
| 2 | `["milk"]` |
| 3 | `[]` |

Order 1 → two rows; order 2 → one; order 3 (empty) → none.

**Expected output:**

| order_id | item |
|---|---|
| 1 | apple |
| 1 | pear |
| 2 | milk |

### Ideal answer
```python
ex = (orders.explode("items")
            .dropna(subset=["items"])        # empty list -> NaN row after explode; drop it
            .rename(columns={"items": "item"})
            .reset_index(drop=True))
result = ex[["order_id", "item"]]
```
**Reasoning.** `explode` turns each list element into its own row, repeating the other columns. The
subtlety is the **empty list**: `explode` emits a single row with `NaN` for order 3, so a
**`dropna`** is needed to honor "empty → no rows." `explode` preserves intra-list order, so apple
precedes pear. O(total items).

### Likely bad answers
- **Manual `iterrows` + append** building the long frame — works but reinvents `explode` and is
  slower/clunkier.
- **Forgetting the empty-list case** → order 3 leaks in as a `(3, NaN)` row; the headline miss.
- Using `str.split` (assumes a delimited string) when the column is already a **list**.

### Rubric
- **Communication:** states one-row-per-item and the empty-list→no-row rule.
- **Problem Solving:** `explode` then drop the empty-list NaN.
- **Technical Competency:** correct `explode` + `dropna(subset=...)`.
- **Testing:** verifies order 3 contributes nothing and order 1 yields two ordered rows.
- **Data semantics:** list-column flattening; empty-collection handling.
- **Complexity:** O(total items emitted).

### Grading notes & probes
- "Order 3 has an empty list — how many rows does it produce, and how do you ensure that?"
- "If `items` were a comma-string instead of a list, what changes?" (`str.split` first)
- "Does `explode` keep the within-list order?" (yes)

---

## Problem 34 — Safe click-through rate with a zero-impression guard

**Difficulty:** medium · **Topic:** vectorized `np.where` div-by-zero · **Industry:** Advertising

### Problem
Compute `ctr = clicks / impressions` per campaign. A campaign with **0 impressions** has an
**undefined** CTR — report it as **null** (not 0, not `inf`, not a crash). Output
`campaign, clicks, impressions, ctr`.

**Input — `df`:**

| campaign | clicks | impressions |
|---|---|---|
| a | 100 | 1000 |
| b | 0 | 0 |
| c | 50 | 500 |

a → 0.1, b → null (0 impressions), c → 0.1.

**Expected output:**

| campaign | clicks | impressions | ctr |
|---|---|---|---|
| a | 100 | 1000 | 0.1 |
| b | 0 | 0 | *null* |
| c | 50 | 500 | 0.1 |

### Ideal answer
```python
d = df.copy()
d["ctr"] = np.where(d["impressions"] > 0,
                    d["clicks"] / d["impressions"],
                    np.nan)                              # guard 0-impression rows
result = d
```
**Reasoning.** The trap is **divide-by-zero**: `clicks / impressions` on row b is `0/0`, which yields
`NaN` (and `x/0` for nonzero clicks yields `inf`) — both wrong as a reported CTR. The vectorized
`np.where(impressions > 0, …, np.nan)` computes the ratio only where the denominator is positive and
emits **null** otherwise. (A plain-Python loop would need an explicit `if impressions else None`.)
O(n).

### Likely bad answers
- **`clicks / impressions` unguarded** → `inf`/`NaN`-from-`0/0`; in plain Python a `ZeroDivisionError`.
- **`fillna(0)` after dividing** → reports b's CTR as 0.0, implying it had impressions but no clicks —
  wrong business meaning (it had *no* impressions).
- `.replace([np.inf, -np.inf], np.nan)` *after* an unguarded divide — patches `inf` but a `0/0` row is
  already silently `NaN`; the guard-first form is cleaner.

### Rubric
- **Communication:** states "0 impressions → undefined → null, not 0."
- **Problem Solving:** denominator guard before dividing.
- **Technical Competency:** correct `np.where(den > 0, num/den, nan)`.
- **Testing:** verifies b → null and a/c → 0.1.
- **Data semantics:** undefined-vs-zero distinction; div-by-zero discipline.
- **Complexity:** O(n) vectorized.

### Grading notes & probes
- "What does row b compute if you just divide? Is that the right report value?"
- "Why null and not 0 for a zero-impression campaign?"
- "Plain Python version — where's the guard?" (`x/y if y else None`)

---

## Problem 35 — Each channel's share of its region's spend

**Difficulty:** medium · **Topic:** `groupby.transform` percent-of-group · **Industry:** Marketing

### Problem
For each `(region, channel)` spend row, compute that channel's **percentage of the total spend in its
region** (`spend / region_total × 100`). The denominator is the **region's** total, not the grand
total. Output `region, channel, spend, pct`.

**Input — `spend`:**

| region | channel | spend |
|---|---|---|
| W | tv | 300.0 |
| W | web | 100.0 |
| E | tv | 50.0 |
| E | web | 150.0 |

W total = 400 → tv 75%, web 25%. E total = 200 → tv 25%, web 75%.

**Expected output:**

| region | channel | spend | pct |
|---|---|---|---|
| W | tv | 300.0 | 75.0 |
| W | web | 100.0 | 25.0 |
| E | tv | 50.0 | 25.0 |
| E | web | 150.0 | 75.0 |

### Ideal answer
```python
s = spend.copy()
s["pct"] = s.groupby("region")["spend"].transform(lambda x: x / x.sum() * 100)
result = s
```
**Reasoning.** The key is **`transform`**, which computes the **per-region** sum and **broadcasts it
back to every row** of that region — so each row is divided by *its own region's* total, not the grand
total. Using a plain `groupby().sum()` and merging back also works but `transform` is the idiom that
keeps row grain. The headline trap is the **denominator**: dividing by the grand total (600) would
give tv-W = 50%, which is wrong. O(n).

### Likely bad answers
- **Dividing by the grand total** (`s["spend"] / s["spend"].sum()`) → ignores region; the central
  denominator error.
- **`groupby.sum()` then a wrong-key merge** that misaligns region totals.
- Computing percentages that **don't sum to 100 within a region** (a tell the denominator is wrong).

### Rubric
- **Communication:** states the denominator is the *region* total.
- **Problem Solving:** `transform` to broadcast the group sum back to rows.
- **Technical Competency:** correct `groupby.transform(x/x.sum())`.
- **Testing:** verifies each region's percentages sum to 100.
- **Data semantics:** within-group share; per-region denominator.
- **Complexity:** O(n).

### Grading notes & probes
- "What's the denominator for tv in W — 400 or 600?"
- "Do your percentages sum to 100 within each region? Check W."
- "Why `transform` instead of `agg`?" (keeps row grain / broadcasts)

---

## Problem 36 — Fix a fan-out join that double-counts revenue

**Difficulty:** medium-hard · **Topic:** aggregate-to-grain before joining · **Industry:** Retail

### Problem
You have `orders` (one row per order, with the order's `order_total`) and `items` (multiple rows per
order, one per line item). A colleague joined them and summed `order_total`, getting an **inflated**
total because the join **fanned out** each order's total across its items. Produce, **per order**, the
`order_total` and the **count of items** (`n_items`), **without** multiplying the order total — and
confirm the correct **total revenue** across all orders.

**Input — `orders`:**

| order_id | order_total |
|---|---|
| 1 | 100.0 |
| 2 | 50.0 |

**Input — `items`:**

| order_id | item |
|---|---|
| 1 | x |
| 1 | y |
| 2 | z |

Order 1 has 2 items, order 2 has 1. Correct total revenue = 100 + 50 = **150** (a naive merge-then-sum
would report **250** because order 1's 100 is counted twice).

**Expected output** (`order_id, order_total, n_items`):

| order_id | order_total | n_items |
|---|---|---|
| 1 | 100.0 | 2 |
| 2 | 50.0 | 1 |

with `total_revenue = 150.0`.

### Ideal answer
```python
n_items = items.groupby("order_id").size().reset_index(name="n_items")   # collapse items to order grain
per_order = orders.merge(n_items, on="order_id", how="left")             # now 1:1, total NOT multiplied
total_revenue = per_order["order_total"].sum()                           # 150.0, correct
result = (per_order, total_revenue)
```
**Reasoning.** The bug is a **grain mismatch**: `orders` is at order grain, `items` is at item grain;
merging them puts the order total on **every** item row, so summing `order_total` double-counts. The
fix is to **aggregate `items` to the order grain first** (`groupby.size`), making the merge **1-to-1**
so each order's total appears **once**. Equivalent guard: sum the order totals from the *orders* table,
never from the post-join frame. O(n + m).

### Likely bad answers
- **Merge first, then `sum(order_total)`** → 250; the exact double-count the problem is built to catch.
- **`drop_duplicates(order_id)` after the merge** to "fix" it — fragile (depends on column order) and
  loses the item count; aggregating first is the principled fix.
- Counting items with the **merged** frame but still summing the inflated total.

### Rubric
- **Communication:** diagnoses the fan-out / grain mismatch explicitly.
- **Problem Solving:** aggregate the many-side to the one-side grain *before* joining.
- **Technical Competency:** `groupby.size`, 1:1 merge, correct total.
- **Testing:** confirms total = 150 (not 250) and per-order item counts.
- **Data semantics:** join cardinality; one-side vs. many-side aggregation.
- **Complexity:** O(n + m).

### Grading notes & probes
- "Why does the naive merge-then-sum give 250? Walk me through order 1."
- "Where do you aggregate to make the join 1-to-1?"
- "If items also had a `line_amount`, how would you get revenue from items instead?" (sum line_amount; reconcile to order_total)

---

## Problem 37 — Golden customer record by source priority and recency

**Difficulty:** medium-hard · **Topic:** priority + recency dedup, tie-break · **Industry:** CRM / Data engineering

### Problem
The same customer appears across multiple source systems with conflicting details. Build **one golden
record per `customer_id`** by this rule: prefer the row from the **highest-priority source**
(`crm` > `web`); among rows from the same best source, take the **most recently `updated`** one.
Output `customer_id, source, email`, sorted by `customer_id`.

**Input — `recs`:**

| customer_id | source | email | updated |
|---|---|---|---|
| c1 | crm | a@x | 2025-01-01 |
| c1 | web | b@x | 2025-02-01 |
| c2 | web | c@x | 2025-01-01 |
| c2 | crm | d@x | 2025-03-01 |
| c2 | crm | e@x | 2025-02-01 |

c1: a `crm` row exists → it wins over the newer `web` row → **a@x**. c2: two `crm` rows → take the
**newer** → **d@x** (Mar 1 beats Feb 1).

**Expected output:**

| customer_id | source | email |
|---|---|---|
| c1 | crm | a@x |
| c2 | crm | d@x |

### Ideal answer
```python
r = recs.copy()
r["updated"] = pd.to_datetime(r["updated"])
r["prio"] = r["source"].map({"crm": 0, "web": 1})           # lower = higher priority
r = r.sort_values(["customer_id", "prio", "updated"],
                  ascending=[True, True, False])            # best source first, then newest
best = (r.groupby("customer_id").head(1)[["customer_id", "source", "email"]]
          .reset_index(drop=True))
result = best
```
**Reasoning.** A **priority-then-recency dedup**: encode source priority as a sortable rank
(`crm→0, web→1`), then sort by `(customer, prio asc, updated desc)` so the **best source, newest
within it** lands first per customer, and `groupby.head(1)` keeps it. The two rules **compose in
order** — priority dominates recency (c1 keeps the *older* crm row over the newer web row), which is
the central judgment. O(n log n).

### Likely bad answers
- **Recency only** (`sort by updated desc`, ignore source) → c1 keeps the newer **web** row (b@x),
  violating source priority — the headline error.
- **Priority only** (no recency tie-break) → c2's two crm rows tie and the winner is nondeterministic.
- `drop_duplicates("customer_id")` **without the priority/recency sort** → keeps an arbitrary row.

### Rubric
- **Communication:** states the rule order (priority dominates, recency breaks ties).
- **Problem Solving:** encode priority as a rank; compound sort; head(1).
- **Technical Competency:** correct `map` ranks and `ascending=[...]` per column.
- **Testing:** verifies c1 keeps the older crm row and c2 keeps the newer crm row.
- **Data semantics:** layered dedup keys; priority vs. recency precedence.
- **Complexity:** O(n log n).

### Grading notes & probes
- "c1's web row is newer than its crm row — which wins, and why?"
- "c2 has two crm rows — what breaks the tie?"
- "How would you add a third source 'import' below web?" (extend the priority map)

---

## Problem 38 — Parse `key=value;` log strings into columns

**Difficulty:** medium · **Topic:** string split → dict → columns · **Industry:** Observability

### Problem
A log column holds semi-structured strings of the form `key=value;key=value;…`. Parse each string
into columns. Every record has the keys `user`, `action`, `value`; `value` is an **integer**. Output a
frame with columns `user, action, value` (value typed int), one row per log line, input order.

**Input — `logs`:**

| raw |
|---|
| `user=u1;action=click;value=5` |
| `user=u2;action=view;value=0` |
| `user=u1;action=buy;value=20` |

**Expected output:**

| user | action | value |
|---|---|---|
| u1 | click | 5 |
| u2 | view | 0 |
| u1 | buy | 20 |

### Ideal answer
```python
def parse(s):
    return dict(kv.split("=") for kv in s.split(";"))   # "k=v;k=v" -> {k: v}

parsed = logs["raw"].map(parse).apply(pd.Series)        # dict per row -> columns
parsed["value"] = parsed["value"].astype(int)           # value is numeric
result = parsed[["user", "action", "value"]]
```
**Reasoning.** Two-level split: **`split(";")`** into `key=value` tokens, then **`split("=")`** each
token into a pair, fed to `dict(...)`. `map(parse).apply(pd.Series)` expands the per-row dicts into
columns. The one **dtype trap**: parsed values are **strings**, so `value` must be cast to `int` or
later numeric ops silently do string concatenation/compare. O(total characters).

### Likely bad answers
- **A single `split("=")`** on the whole string → mangles the multi-pair structure (splits only on the
  first `=` or produces misaligned tokens).
- **Leaving `value` as a string** → `"5" > "20"` compares lexically; sums concatenate. The dtype miss.
- Brittle **fixed-position slicing** assuming key order/lengths never change.
- Assuming `str.split` with `expand=True` on the raw string gives named columns (it gives positional ones).

### Rubric
- **Communication:** identifies the two-level delimiter structure and the int cast.
- **Problem Solving:** split-to-pairs → dict → columns.
- **Technical Competency:** correct nested split; `apply(pd.Series)`; dtype cast.
- **Testing:** verifies all three columns parse and `value` is integer (e.g. sums numerically).
- **Data semantics:** parsed-string dtype hygiene.
- **Complexity:** O(total characters).

### Grading notes & probes
- "After parsing, what dtype is `value`, and why does that matter?"
- "What if a record were missing the `action` key — what does your code do?" (NaN column; decide policy)
- "What if a value itself contained an `=`?" (`split('=', 1)` — split once)

---

## Problem 39 — Bucket ages into labeled bands

**Difficulty:** medium · **Topic:** `pd.cut` with right-open bins, labels · **Industry:** Insurance

### Problem
Bucket each user's `age` into labeled bands: **`minor`** `[0, 18)`, **`young_adult`** `[18, 35)`,
**`middle`** `[35, 55)`, **`senior`** `[55, ∞)`. Bands are **left-closed, right-open** (a person aged
exactly 18 is `young_adult`, not `minor`). Output `user, age, bucket`.

**Input — `ages`:**

| user | age |
|---|---|
| u1 | 17 |
| u2 | 25 |
| u3 | 40 |
| u4 | 65 |
| u5 | 80 |

17 → minor, 25 → young_adult, 40 → middle, 65 → senior, 80 → senior.

**Expected output:**

| user | age | bucket |
|---|---|---|
| u1 | 17 | minor |
| u2 | 25 | young_adult |
| u3 | 40 | middle |
| u4 | 65 | senior |
| u5 | 80 | senior |

### Ideal answer
```python
bins   = [0, 18, 35, 55, 200]                              # 200 as a safe upper sentinel
labels = ["minor", "young_adult", "middle", "senior"]
a = ages.copy()
a["bucket"] = pd.cut(a["age"], bins=bins, labels=labels, right=False)   # left-closed, right-open
result = a
```
**Reasoning.** `pd.cut` with explicit `bins` and `labels` does labeled binning. The crux is
**`right=False`** to make the intervals **left-closed/right-open** so age **18 → young_adult** (with
the default `right=True`, 18 would fall in the `(0,18]` minor band — the classic off-by-one). The top
band needs an upper sentinel (`200` or `np.inf`) since `cut` requires finite-ish edges; values at/above
55 map to `senior`. O(n).

### Likely bad answers
- **Default `right=True`** → boundary ages land in the wrong band (18 → minor); the headline off-by-one.
- **Chained `if/elif`** in a Python loop — works but verbose and easy to get the boundary `<`/`<=` wrong.
- **Missing the top sentinel** → ages ≥ 55 become `NaN` (fall outside the last bin).
- Mismatched `len(labels) != len(bins) - 1` → `cut` raises.

### Rubric
- **Communication:** states the left-closed/right-open boundary and the band edges.
- **Problem Solving:** `pd.cut` with bins + labels + `right=False`.
- **Technical Competency:** correct edges, labels count, sentinel top.
- **Testing:** verifies an exact boundary (18 → young_adult) and the open-top band.
- **Data semantics:** half-open binning; boundary discipline.
- **Complexity:** O(n).

### Grading notes & probes
- "Someone is exactly 18 — which band, and which flag controls that?"
- "What happens to age 80 if you forget the top sentinel?" (NaN)
- "How many labels for 4 bins, and why?" (bins − 1)

---

## Problem 40 — Product co-occurrence pairs per basket

**Difficulty:** medium-hard · **Topic:** within-group self-pairing, `combinations` · **Industry:** Retail

### Problem
For a "frequently bought together" widget, count how often each **unordered pair** of products
appears in the **same basket**. Within each `basket`, form all distinct product **pairs** (a product
is never paired with itself; each pair counted once per basket), then tally pairs across baskets.
Order each pair so the **alphabetically smaller** product is first. Output `p1, p2, cnt`, sorted by
`p1` then `p2`.

**Input — `baskets`:**

| basket | product |
|---|---|
| 1 | A |
| 1 | B |
| 1 | C |
| 2 | A |
| 2 | B |

Basket 1 → pairs (A,B),(A,C),(B,C). Basket 2 → pair (A,B). So (A,B) occurs in **2** baskets; (A,C) and
(B,C) once each.

**Expected output** (`p1, p2, cnt`):

| p1 | p2 | cnt |
|---|---|---|
| A | B | 2 |
| A | C | 1 |
| B | C | 1 |

### Ideal answer
```python
from collections import Counter
from itertools import combinations

pairs = Counter()
for _, g in baskets.groupby("basket"):
    prods = sorted(set(g["product"]))                  # dedup + order within basket
    for x, y in combinations(prods, 2):                # unordered distinct pairs
        pairs[(x, y)] += 1
result = (pd.DataFrame([(a, b, c) for (a, b), c in pairs.items()],
                       columns=["p1", "p2", "cnt"])
            .sort_values(["p1", "p2"]).reset_index(drop=True))
```
**Reasoning.** This is a **within-group self-join** done cleanly with `itertools.combinations`, which
yields each **unordered** pair exactly once (so (A,B) but not (B,A) or (A,A)). **Sorting the products
inside each basket** guarantees the smaller-first canonical ordering *and* makes `combinations`
deterministic; a `set` first dedups any repeated product line in a basket. A full pandas self-merge
(`merge(g, g, on=basket)` then keep `product_x < product_y`) is an acceptable alternative. Per basket
of size k it's O(k²) pairs — the intended cost.

### Likely bad answers
- **Ordered pairs / self-pairs** (a double `for` over the same list without the `x < y` guard) →
  counts (A,B) and (B,A) separately and includes (A,A).
- **A global pairing across all products** ignoring the basket boundary → pairs products that never
  shared a basket.
- **Self-merge without `product_x < product_y`** → duplicate mirrored pairs and self-pairs.
- Not deduping a product repeated within one basket → inflates that basket's pair counts.

### Rubric
- **Communication:** states "unordered distinct pairs, within basket, canonical order."
- **Problem Solving:** per-group `combinations`; canonical smaller-first ordering.
- **Technical Competency:** `groupby` + `combinations`; Counter tally; sorted output.
- **Testing:** verifies (A,B)=2 and no (A,A) / mirrored duplicates.
- **Data semantics:** co-occurrence within group; unordered pair identity.
- **Complexity:** O(Σ kᵢ²) over baskets of size kᵢ.

### Grading notes & probes
- "Do you count (A,B) and (B,A) separately? How do you prevent that?"
- "Why sort the products inside each basket?"
- "A basket of 10 items — how many pairs?" (45 = C(10,2))

---

## Problem 41 — Daily sales resampled to weekly totals

**Difficulty:** medium · **Topic:** `resample("W-MON")` bucket sum · **Industry:** E-commerce

### Problem
Roll **daily** sales up to **weekly** totals, where a week **starts on Monday**. Each weekly bucket is
labeled by its **Monday** start date and sums the sales of that Mon–Sun window. Days with no sales
simply contribute nothing. Output `week_start, sales` (week_start as `YYYY-MM-DD`), sorted ascending.

**Input — `daily`** (`date`, `sales`):

| date | sales |
|---|---|
| 2025-01-06 | 10 |
| 2025-01-07 | 20 |
| 2025-01-08 | 30 |
| 2025-01-13 | 40 |
| 2025-01-15 | 50 |

Jan 6 is a Monday. Week of Jan 6–12 → 10+20+30 = **60**. Week of Jan 13–19 → 40+50 = **90**.

**Expected output:**

| week_start | sales |
|---|---|
| 2025-01-06 | 60 |
| 2025-01-13 | 90 |

### Ideal answer
```python
d = daily.copy()
d["date"] = pd.to_datetime(d["date"])
weekly = (d.set_index("date")
            .resample("W-MON", label="left", closed="left")["sales"]   # Mon-anchored weeks
            .sum().reset_index())
weekly.columns = ["week_start", "sales"]
weekly["week_start"] = weekly["week_start"].dt.strftime("%Y-%m-%d")
result = weekly
```
**Reasoning.** `resample("W-MON")` buckets by week with **Monday** as the anchor. The defaults matter:
`label="left", closed="left"` make each bucket **labeled by and inclusive of its Monday start**
(Mon-inclusive, next-Mon-exclusive), so Jan 6–12 sums to 60 and Jan 13 opens the next bucket. Without
those flags, pandas' default `W` labels by the **right** (Sunday) edge — a different, easily-wrong
label. Dates must be real datetimes and on the index for `resample`. O(n).

### Likely bad answers
- **Plain `resample("W")`** (defaults) → weeks anchored on **Sunday**, labeled by the right edge;
  wrong week boundaries and labels for a Monday-week spec.
- **Grouping by `dt.week`/`isocalendar().week`** without anchoring → ISO-week edge cases and a numeric
  week, not a Monday date label.
- **Forgetting to set the datetime index** → `resample` errors or needs `on=`.
- String-slicing dates to derive weeks.

### Rubric
- **Communication:** states Monday-anchored, left-labeled weeks before coding.
- **Problem Solving:** `resample("W-MON", label/closed="left")` sum.
- **Technical Competency:** datetime index, correct anchor/label/closed flags.
- **Testing:** verifies the Jan 6 bucket = 60 and Jan 13 = 90.
- **Data semantics:** week boundary/anchor; bucket labeling.
- **Complexity:** O(n).

### Grading notes & probes
- "Which day does each weekly bucket start on, and how do you control that?"
- "What does plain `resample('W')` anchor on?" (Sunday/right edge)
- "How would you get a *count of active days* per week instead of the sum?" (`.size()` / `.count()`)

---

## Problem 42 — Churn flag from a monthly event log

**Difficulty:** medium-hard · **Topic:** next-period absence per entity · **Industry:** Subscription

### Problem
From a log of which months each user was **active**, flag, for **each active (user, month)**, whether
the user **churned after** that month — i.e. they were **active in month M but not active in month
M+1**. Months are `YYYY-MM`. Output `user, month, churned_after` (bool), sorted by `user` then `month`.

**Input — `activity`** (one row per active user-month):

| user | month |
|---|---|
| u1 | 2025-01 |
| u1 | 2025-02 |
| u2 | 2025-01 |
| u3 | 2025-01 |
| u3 | 2025-03 |

u1: active Jan & Feb → after Jan **not** churned (active Feb); after Feb **churned** (no Mar). u2:
active only Jan → churned after Jan. u3: active Jan then **skips** Feb → churned after Jan (Feb absent);
active Mar → churned after Mar (no Apr).

**Expected output:**

| user | month | churned_after |
|---|---|---|
| u1 | 2025-01 | False |
| u1 | 2025-02 | True |
| u2 | 2025-01 | True |
| u3 | 2025-01 | True |
| u3 | 2025-03 | True |

### Ideal answer
```python
a = activity.copy()
a["mp"] = pd.to_datetime(a["month"], format="%Y-%m").dt.to_period("M")
active = set(zip(a["user"], a["mp"]))                       # membership set of active (user, month)
rows = []
for u, mp in sorted(active, key=lambda t: (t[0], t[1])):
    churned = (u, mp + 1) not in active                     # was the NEXT month active?
    rows.append({"user": u, "month": str(mp), "churned_after": churned})
result = pd.DataFrame(rows).sort_values(["user", "month"]).reset_index(drop=True)
```
**Reasoning.** "Churned after M" = **active in M, absent in M+1**. The clean primitive is a
**membership set** of `(user, period)` pairs; for each active month, test whether `(user, month+1)` is
**not** in the set. Using **period arithmetic** (`mp + 1`) makes "next month" correct across **year
boundaries** (Dec → Jan), which naive string/`+1` math on `YYYY-MM` breaks. u3's **skipped February**
is the key edge: a `shift`-based "next *row*" approach would wrongly compare Jan to Mar; the set test
correctly sees Feb is absent → churned after Jan. O(n).

### Likely bad answers
- **`groupby(user)["month"].shift(-1)` and compare to month+1** → treats the *next logged row* as the
  next month, so u3's Jan→Mar gap is missed (it'd read "next is Mar," not "Feb absent"). The headline trap.
- **String `+1` month math** → breaks at December (2025-12 + 1 ≠ "2025-13").
- Forgetting that a user's **last** active month is always `churned_after = True`.

### Rubric
- **Communication:** defines churn as next-period absence; flags the skipped-month case.
- **Problem Solving:** membership set of (user, period) + `period+1` lookup.
- **Technical Competency:** period arithmetic; set test; correct bool.
- **Testing:** verifies u3 churns after Jan (Feb skipped) and every last month is True.
- **Data semantics:** absence vs. next-row; year-boundary-safe month math.
- **Complexity:** O(n).

### Grading notes & probes
- "u3 is active Jan then Mar — churned after Jan or not? Why does next-*row* logic get this wrong?"
- "Why period arithmetic instead of adding 1 to the month string?"
- "Is a user's final active month always 'churned after'?" (yes)

---

## Problem 43 — Reconcile two systems cell-by-cell

**Difficulty:** medium · **Topic:** keyed merge + value mismatch diff · **Industry:** Finance / Audit

### Problem
Two systems each report an `amount` per `id`. Find the `id`s where the **amounts disagree**, showing
both values and the difference (`b − a`). Assume both tables have the **same `id`s**. Output
`id, amount_a, amount_b, diff`, sorted by `id`.

**Input — `sysA`:**

| id | amount |
|---|---|
| 1 | 100.0 |
| 2 | 200.0 |
| 3 | 300.0 |

**Input — `sysB`:**

| id | amount |
|---|---|
| 1 | 100.0 |
| 2 | 250.0 |
| 3 | 300.0 |

Only `id 2` disagrees (200 vs 250).

**Expected output:**

| id | amount_a | amount_b | diff |
|---|---|---|---|
| 2 | 200.0 | 250.0 | 50.0 |

### Ideal answer
```python
m = sysA.merge(sysB, on="id", suffixes=("_a", "_b"))        # align the two amounts per id
disc = m[m["amount_a"] != m["amount_b"]][["id", "amount_a", "amount_b"]].copy()
disc["diff"] = disc["amount_b"] - disc["amount_a"]
result = disc.sort_values("id").reset_index(drop=True)
```
**Reasoning.** **Merge on the key** to put both systems' amounts side by side (the `suffixes` keep
them distinct), then filter to rows where they **differ**. The merge is the right primitive precisely
because it *aligns by id* — comparing the two `amount` columns positionally (e.g. `sysA["amount"] !=
sysB["amount"]`) only works if both frames are already sorted identically, which is a fragile
assumption. For real-world floats, an **exact `!=`** can flag rounding noise — mention an
`abs(diff) > tol` tolerance if amounts are computed. O(n).

### Likely bad answers
- **Positional comparison** of the two `amount` columns without merging → silently wrong if row orders
  differ between systems.
- **Exact float equality** on computed amounts → flags `100.0` vs `100.00000001`; should consider a tolerance.
- **Inner-merge assumption** when ids might not fully overlap (here they do, but the candidate should
  note an outer merge + indicator surfaces id-level mismatches too).

### Rubric
- **Communication:** states "align by id, then compare," and the float-tolerance caveat.
- **Problem Solving:** keyed merge + value mismatch filter + signed diff.
- **Technical Competency:** correct `suffixes`, filter, `diff` direction.
- **Testing:** verifies only id 2 surfaces, diff = +50.
- **Data semantics:** key-aligned vs. positional comparison; float tolerance.
- **Complexity:** O(n + m).

### Grading notes & probes
- "Why merge instead of comparing the two amount columns directly?"
- "These are dollar amounts from different engines — is exact `!=` safe?" (tolerance)
- "What if an id existed in only one system?" (outer merge + indicator)

---

## Problem 44 — Flag outliers by per-group IQR

**Difficulty:** medium-hard · **Topic:** grouped quartiles, 1.5·IQR fence · **Industry:** Quality

### Problem
Flag outlier measurements **within each `team`** using the **1.5·IQR rule**: for a team, let `Q1` and
`Q3` be the 25th/75th percentiles of `val` and `IQR = Q3 − Q1`; a value is an outlier if it is
**below `Q1 − 1.5·IQR`** or **above `Q3 + 1.5·IQR`**. The fence is computed **per team** (one team's
spread must not set another's threshold). Return the outlier rows `team, val`, sorted by `team, val`.

**Input — `data`:**

| team | val |
|---|---|
| A | 10 |
| A | 12 |
| A | 11 |
| A | 13 |
| A | 100 |
| B | 5 |
| B | 6 |
| B | 7 |
| B | 200 |

Team A's tight cluster (10–13) makes **100** an outlier; team B's (5–7) makes **200** one. Each fence
is set by **that team's** own quartiles.

**Expected output:**

| team | val |
|---|---|
| A | 100 |
| B | 200 |

### Ideal answer
```python
def flag(g):
    q1, q3 = g["val"].quantile(0.25), g["val"].quantile(0.75)
    iqr = q3 - q1
    lo, hi = q1 - 1.5 * iqr, q3 + 1.5 * iqr                 # per-team fence
    g = g.copy()
    g["is_outlier"] = (g["val"] < lo) | (g["val"] > hi)
    return g

res = data.groupby("team", group_keys=False).apply(flag)
result = (res[res["is_outlier"]][["team", "val"]]
            .sort_values(["team", "val"]).reset_index(drop=True))
```
**Reasoning.** The fence must be **computed per group**: a `groupby(...).apply` (or grouped
`transform` of Q1/Q3) gives **each team its own** Q1/Q3/IQR, so team B's tight spread isn't widened by
team A's outlier. Pooling all teams into one global IQR would mask team-level anomalies — the central
error. The 1.5·IQR multiplier and the **both-sided** fence (below low **or** above high) are the rule
as stated. O(n log n) from the per-group quantiles.

### Likely bad answers
- **Global IQR** over all teams → one team's outlier inflates the shared fence and hides the other's;
  the headline mistake.
- **One-sided** check (only `> hi`) → misses low outliers.
- Using **mean ± k·std** instead of the **specified** IQR rule (different, less robust method).
- Hard-coding numeric thresholds instead of deriving them from each group's quartiles.

### Rubric
- **Communication:** states the per-group fence and the 1.5·IQR both-sided rule.
- **Problem Solving:** grouped quartiles → per-team fence → flag.
- **Technical Competency:** correct `quantile`, IQR math, grouped apply/transform.
- **Testing:** verifies A→100 and B→200, each by its own fence.
- **Data semantics:** per-group thresholding; robust IQR vs. mean/std.
- **Complexity:** O(n log n).

### Grading notes & probes
- "Why compute the fence per team instead of once over all rows?"
- "Is 100 an outlier for team B's fence? Does that matter?" (irrelevant — it's a team-A value)
- "How would you do this without `apply`, using `transform`?" (broadcast Q1/Q3 per group, then compare)

---

## Problem 45 — Map messy categories to a canonical value

**Difficulty:** medium · **Topic:** normalize + dict lookup · **Industry:** Government / Data engineering

### Problem
A `state` field is entered inconsistently (case, punctuation, abbreviations). **Normalize** each value
to a canonical 2-letter code using a supplied mapping. Normalize the key first (strip + lowercase),
then look it up. Output the cleaned `state` codes in input order.

**Input — `raw`** (`state` column): `["CA", "Calif.", "california", "N.Y.", "New York", "ny"]`

**Canonical map:**
```python
canon = {"ca":"CA", "calif.":"CA", "california":"CA",
         "n.y.":"NY", "new york":"NY", "ny":"NY"}
```

**Expected output** (`clean`): `["CA", "CA", "CA", "NY", "NY", "NY"]`

### Ideal answer
```python
r = raw.copy()
r["clean"] = r["state"].str.strip().str.lower().map(canon)   # normalize key, then map
result = r["clean"]
```
**Reasoning.** Two steps: **normalize the lookup key** (`.str.strip().str.lower()`) so `"CA"`,
`"Calif."`, and `"california"` all hit map keys, then **`map`** against the canonical dict. `map`
returns **`NaN` for any unmapped value**, which is the right behavior — it surfaces spellings the
dictionary doesn't yet cover (a candidate should note unmapped values become NaN and may need an
`unknown`/audit path). Building the map keys in **normalized form** is what makes the casing/punctuation
variants collapse. O(n).

### Likely bad answers
- **Mapping the raw values directly** (no normalize) → `"Calif."` and `"CA"` miss the lower-case map
  keys and become `NaN`; the headline miss.
- **`replace` with a long chain** of individual substitutions — brittle and order-sensitive vs. a single map.
- Silently dropping or mislabeling unmapped values instead of flagging them.
- Normalizing the map values but not the **keys**, so the lookup still misses.

### Rubric
- **Communication:** states "normalize the key, then map; unmapped → NaN to audit."
- **Problem Solving:** key normalization before dictionary lookup.
- **Technical Competency:** correct `.str` chain + `map`.
- **Testing:** verifies all six variants collapse to CA/NY.
- **Data semantics:** canonicalization; unmapped-value handling.
- **Complexity:** O(n).

### Grading notes & probes
- "Why lowercase before mapping — what happens to `Calif.` otherwise?"
- "A value not in your dict — what does `map` return, and what would you do with it?" (NaN; route to review)
- "How would you make this case-insensitive without normalizing every row?" (normalize the keys once)

---

## Problem 46 — Minutes since the previous event per user

**Difficulty:** medium · **Topic:** grouped `diff` on datetime · **Industry:** Product analytics

### Problem
For each user event, compute the **minutes elapsed since that user's previous event** (in time order).
A user's **first** event has no predecessor → report `null`. The gap must be measured **within the
same user**, not across users. Sort by `user, ts` first. Output `user, ts, mins_since_prev`.

**Input — `ev`:**

| user | ts |
|---|---|
| u1 | 2025-01-01 10:00 |
| u1 | 2025-01-01 10:30 |
| u1 | 2025-01-01 12:00 |
| u2 | 2025-01-01 09:00 |
| u2 | 2025-01-01 09:05 |

u1: first → null; 10:00→10:30 = **30**; 10:30→12:00 = **90**. u2: first → null; 09:00→09:05 = **5**.

**Expected output:**

| user | ts | mins_since_prev |
|---|---|---|
| u1 | 2025-01-01 10:00 | *null* |
| u1 | 2025-01-01 10:30 | 30.0 |
| u1 | 2025-01-01 12:00 | 90.0 |
| u2 | 2025-01-01 09:00 | *null* |
| u2 | 2025-01-01 09:05 | 5.0 |

### Ideal answer
```python
e = ev.copy()
e["ts"] = pd.to_datetime(e["ts"])
e = e.sort_values(["user", "ts"])
e["mins_since_prev"] = e.groupby("user")["ts"].diff().dt.total_seconds() / 60   # gap to prev, per user
result = e.reset_index(drop=True)
```
**Reasoning.** A **grouped `diff`** on the timestamp gives each row's gap to the **previous same-user**
event; the first event per user yields `NaT` → `NaN` (the desired null). `groupby("user")` is
load-bearing — a global `diff` would measure u2's first event against u1's last, fabricating a
cross-user gap. Converting the timedelta via `.dt.total_seconds() / 60` yields minutes. Sort by
`(user, ts)` first so "previous" is chronological. O(n log n).

### Likely bad answers
- **Global `diff()`** with no grouping → u2's first event gets a spurious gap from u1's last; the headline bug.
- **Not sorting** by ts → "previous" is the previous *row*, not the previous *time*.
- Forgetting the unit conversion → leaves a `Timedelta` (or divides seconds wrongly).
- Filling the first-event `NaN` with 0 → implies a zero gap rather than "no predecessor."

### Rubric
- **Communication:** states "gap to previous same-user event; first → null."
- **Problem Solving:** grouped diff after a per-user sort.
- **Technical Competency:** `groupby.diff()`, `total_seconds()/60`.
- **Testing:** verifies u2's first row is null (not a cross-user gap) and the 90-min gap.
- **Data semantics:** per-entity lag; first-row null.
- **Complexity:** O(n log n).

### Grading notes & probes
- "What's u2's first-row value, and how do you stop u1's last event leaking in?"
- "Why sort before diff?"
- "How would you flag events more than 60 min after the previous one?" (`> 60` on the result)

---

## Problem 47 — Most-frequent choice per region (mode with tie-break)

**Difficulty:** medium · **Topic:** grouped mode with alphabetical tie-break · **Industry:** Polling

### Problem
For each `region`, report the **most frequently chosen** option (the **mode**). If two options **tie**
on count, pick the one that is **alphabetically first**. Output `region, mode_choice`, sorted by
`region`.

**Input — `votes`:**

| region | choice |
|---|---|
| W | blue |
| W | blue |
| W | red |
| E | red |
| E | red |
| E | blue |
| E | blue |

W: blue 2, red 1 → **blue**. E: red 2, blue 2 → **tie** → alphabetical → **blue**.

**Expected output:**

| region | mode_choice |
|---|---|
| E | blue |
| W | blue |

### Ideal answer
```python
from collections import Counter

def mode_tb(values):
    c = Counter(values)
    top = max(c.values())
    return sorted(k for k, v in c.items() if v == top)[0]    # alphabetical among the most frequent

result = (votes.groupby("region")["choice"].apply(mode_tb)
                .reset_index(name="mode_choice")
                .sort_values("region").reset_index(drop=True))
```
**Reasoning.** `Counter` per group gives counts; the mode is the key(s) at the **max count**, and the
**explicit alphabetical tie-break** picks deterministically among ties. This is the whole point —
pandas' `Series.mode()` returns **all** tied modes (a multi-element Series), so you'd still have to
choose; rolling the tie-break into the function is cleaner and deterministic. The E region (2–2 tie)
is the discriminating case. O(n) per group.

### Likely bad answers
- **`Series.mode()` then take `[0]`** → relies on pandas' internal (sorted) ordering of ties; works
  here by luck but the candidate should **state** the tie rule, not assume it.
- **`value_counts().idxmax()`** → returns *a* top value but the tie winner is whichever `value_counts`
  ordered first (count-stable, not alphabetical) — nondeterministic on the E tie.
- No tie handling at all → arbitrary E result.

### Rubric
- **Communication:** surfaces the tie-break (alphabetical) before coding.
- **Problem Solving:** per-group count → max → alphabetical among ties.
- **Technical Competency:** `Counter`/group apply; deterministic tie selection.
- **Testing:** verifies E's 2–2 tie resolves to blue.
- **Data semantics:** mode definition; deterministic tie-break.
- **Complexity:** O(n).

### Grading notes & probes
- "E has a 2–2 tie — who wins and why?"
- "What does `Series.mode()` return on a tie?" (all tied values)
- "Does `value_counts().idxmax()` give the alphabetical tie winner?" (no — count order)

---

## Problem 48 — Cumulative distinct users by day

**Difficulty:** medium-hard · **Topic:** running set / monotonic nunique · **Industry:** Growth

### Problem
Report, for each day in order, the **cumulative number of distinct users seen so far** (from the first
day through that day). A user who appeared on an earlier day must **not** be counted again — the
running total counts **unique** users, so it's **monotonically non-decreasing**. Output
`day, cumulative_users`, sorted by `day`.

**Input — `visits`:**

| day | user |
|---|---|
| d1 | u1 |
| d1 | u2 |
| d2 | u1 |
| d3 | u3 |
| d3 | u1 |

d1 introduces u1,u2 → 2. d2 only re-sees u1 → still **2**. d3 introduces u3 (u1 repeats) → **3**.

**Expected output:**

| day | cumulative_users |
|---|---|
| d1 | 2 |
| d2 | 2 |
| d3 | 3 |

### Ideal answer
```python
seen, rows = set(), []
for day, g in visits.groupby("day", sort=True):             # days in order
    seen.update(g["user"])                                  # accumulate the distinct set
    rows.append({"day": day, "cumulative_users": len(seen)})
result = pd.DataFrame(rows)
```
**Reasoning.** Maintain a **running set** of all users seen through the current day; the cumulative
count is its size. Because it's a **set**, re-appearances (u1 on d2 and d3) don't increment — the curve
flattens on d2 and only rises when a **new** user (u3) shows up. This is *not* a `cumsum` of daily
distinct counts (that would double-count u1 across days). A pandas-only alternative is to mark each
user's **first-ever day** (`drop_duplicates("user", keep="first")`), count first-appearances per day,
and `cumsum` those — equivalent, and a strong answer. O(n).

### Likely bad answers
- **`cumsum` of per-day `nunique`** → counts u1 on d1 *and* d2, overstating the cumulative total (would
  give 2,3,4). The headline double-count.
- **Recomputing `nunique` over all rows up to each day** from scratch → correct but O(D·n).
- Forgetting to process days **in order** → a meaningless running total.

### Rubric
- **Communication:** states "cumulative *distinct*, monotonic, no re-count."
- **Problem Solving:** running set, or first-appearance + cumsum.
- **Technical Competency:** ordered group scan; set accumulation.
- **Testing:** verifies d2 stays at 2 (u1 already counted) and d3 → 3.
- **Data semantics:** cumulative-unique vs. sum-of-daily-unique.
- **Complexity:** O(n) (set) vs. O(D·n) recompute.

### Grading notes & probes
- "Why is d2 still 2 when there was a visit that day?"
- "Why can't you cumsum the daily distinct counts?"
- "Show me the first-appearance + cumsum version." (`drop_duplicates(keep='first')` per user)

---

## Problem 49 — Month-over-month % change per product

**Difficulty:** medium · **Topic:** grouped `pct_change`, first-period NaN · **Industry:** Retail

### Problem
For each `product`, compute the **month-over-month percent change** in `revenue`
(`(this − prev) / prev × 100`), in month order, **within each product**. Each product's **first**
month has no prior month → `null`. Sort by `product, month` first. Output
`product, month, revenue, pct_change`.

**Input — `rev`:**

| product | month | revenue |
|---|---|---|
| A | 2025-01 | 100.0 |
| A | 2025-02 | 150.0 |
| A | 2025-03 | 120.0 |
| B | 2025-01 | 200.0 |
| B | 2025-02 | 200.0 |

A: Jan null; Feb (150−100)/100 = **+50%**; Mar (120−150)/150 = **−20%**. B: Jan null; Feb **0%**.

**Expected output:**

| product | month | revenue | pct_change |
|---|---|---|---|
| A | 2025-01 | 100.0 | *null* |
| A | 2025-02 | 150.0 | 50.0 |
| A | 2025-03 | 120.0 | -20.0 |
| B | 2025-01 | 200.0 | *null* |
| B | 2025-02 | 200.0 | 0.0 |

### Ideal answer
```python
r = rev.sort_values(["product", "month"]).copy()
r["pct_change"] = r.groupby("product")["revenue"].pct_change() * 100   # MoM within product
result = r.reset_index(drop=True)
```
**Reasoning.** **`groupby(product).pct_change()`** computes each row's change from the **previous row
within the same product**, emitting `NaN` for each product's first month (no prior) — exactly the
null required. Grouping is essential: a global `pct_change` would compute B's January against A's
**March**, a cross-product nonsense value. Multiply by 100 for percent. Sort by `(product, month)`
first so "previous" is the prior month. O(n log n).

### Likely bad answers
- **Global `pct_change()`** (no grouping) → B's first row is computed against A's last; the headline cross-entity bug.
- **Not sorting** → "previous month" is the previous *row* in arbitrary order.
- **Filling the first-month `NaN` with 0** → implies 0% change rather than "no prior month."
- Dividing by the **current** value instead of the **previous** (wrong base).

### Rubric
- **Communication:** states "MoM within product; first month → null."
- **Problem Solving:** grouped `pct_change` after a per-product sort.
- **Technical Competency:** `groupby.pct_change()`, ×100, NaN preserved.
- **Testing:** verifies A's +50 / −20 and B's first-row null + 0%.
- **Data semantics:** per-entity sequence; first-period null; correct base.
- **Complexity:** O(n log n).

### Grading notes & probes
- "What's B's January pct_change, and how do you stop it referencing product A?"
- "Why leave the first month null instead of 0?"
- "Divide by the previous or the current revenue?" (previous)

---

## Problem 50 — Flatten a nested dict column

**Difficulty:** medium · **Topic:** `json_normalize` nested keys · **Industry:** API / Data engineering

### Problem
A column `info` holds **nested dicts** (a dict with a sub-dict). Flatten it into columns, using
**dotted names** for nested keys (e.g. `geo.lat`). Keep the `id` column. Output
`id, city, geo.lat, geo.lng`.

**Input — `recs`:**

| id | info |
|---|---|
| 1 | `{"city":"LA","geo":{"lat":34.0,"lng":-118.0}}` |
| 2 | `{"city":"NYC","geo":{"lat":40.0,"lng":-74.0}}` |

**Expected output:**

| id | city | geo.lat | geo.lng |
|---|---|---|---|
| 1 | LA | 34.0 | -118.0 |
| 2 | NYC | 40.0 | -74.0 |

### Ideal answer
```python
flat = pd.json_normalize(recs["info"])                  # nested dict -> dotted columns
result = pd.concat([recs[["id"]].reset_index(drop=True),
                    flat.reset_index(drop=True)], axis=1)
```
**Reasoning.** **`pd.json_normalize`** flattens nested dicts and names nested keys with a
**dot-path** (`geo.lat`, `geo.lng`) by default — exactly the requested shape. The only assembly step is
to re-attach the `id` column with `concat` on a **reset index** so rows line up. A manual
`apply(pd.Series)` only flattens **one** level (it'd leave `geo` as a dict column), so the candidate
must reach for `json_normalize` (or recurse) for the nested level. O(n).

### Likely bad answers
- **`apply(pd.Series)` once** → flattens the top level but leaves `geo` as a **nested dict column**;
  the headline miss on nested keys.
- **Concatenating without resetting the index** → misaligned rows or `NaN`s if the indices differ.
- Hand-writing nested key access (`x["geo"]["lat"]`) per row — works but brittle and verbose.

### Rubric
- **Communication:** identifies the nested level and the dotted-name target shape.
- **Problem Solving:** `json_normalize` for multi-level flatten; reattach id.
- **Technical Competency:** correct `json_normalize`; index-aligned `concat`.
- **Testing:** verifies `geo.lat`/`geo.lng` exist (not a leftover dict column).
- **Data semantics:** nested-structure flattening; dotted key paths.
- **Complexity:** O(n).

### Grading notes & probes
- "Why doesn't `apply(pd.Series)` fully flatten this?" (leaves geo nested)
- "Where do nested keys' column names come from?" (dot path)
- "Why reset the index before concat?" (row alignment)

---

## Problem 51 — Sort tickets by a custom priority order

**Difficulty:** medium · **Topic:** ordered `Categorical` sort · **Industry:** Support

### Problem
Sort support tickets by a **custom priority order** — `critical > high > medium > low` — **not**
alphabetically (which would put `critical, high, low, medium`, wrongly placing `low` above `medium`).
Output `ticket, priority` in priority order (highest first).

**Input — `tickets`:**

| ticket | priority |
|---|---|
| t1 | low |
| t2 | critical |
| t3 | medium |
| t4 | high |

**Expected output:**

| ticket | priority |
|---|---|
| t2 | critical |
| t4 | high |
| t3 | medium |
| t1 | low |

### Ideal answer
```python
order = ["critical", "high", "medium", "low"]
t = tickets.copy()
t["priority"] = pd.Categorical(t["priority"], categories=order, ordered=True)
result = t.sort_values("priority").reset_index(drop=True)
```
**Reasoning.** A default string sort is **alphabetical**, which scrambles a semantic order
(`low` would sort before `medium`). Making `priority` an **ordered `Categorical`** with explicit
`categories` gives the column a **custom sort order**, so `sort_values` follows the business ranking.
Equivalent: map each label to a rank int (`{"critical":0,...}`) and sort on that. O(n log n).

### Likely bad answers
- **Plain `sort_values("priority")`** on the raw string → alphabetical: `critical, high, low, medium`
  — the headline ordering bug.
- **A rank map with a wrong/incomplete dict** → unmapped labels become `NaN` and sort to the end.
- Sorting **descending alphabetically** as a hack → still wrong (`medium` vs `low`).

### Rubric
- **Communication:** notes alphabetical ≠ semantic order; states the desired ranking.
- **Problem Solving:** ordered Categorical (or rank-map) sort.
- **Technical Competency:** correct `pd.Categorical(..., ordered=True)` + sort.
- **Testing:** verifies `medium` sorts above `low`, `critical` first.
- **Data semantics:** custom ordinal order vs. lexical.
- **Complexity:** O(n log n).

### Grading notes & probes
- "What does a plain sort do with `low` vs `medium`? Why is that wrong?"
- "Show me the rank-map alternative."
- "Now sort *ascending* (low first) — what changes?" (reverse the categories or `ascending=False`)

---

## Problem 52 — Nearest quote to each trade (±tolerance)

**Difficulty:** hard · **Topic:** `merge_asof` nearest + tolerance · **Industry:** Trading

### Problem
For each `trade`, attach the **nearest-in-time** `quote` `price` — the quote whose timestamp is
**closest** to the trade's (before **or** after), but only if it is **within 20 seconds**. If no quote
is within 20s, report `price` as **null**. On an exact distance tie (a quote equally close before and
after), take the **earlier** quote. Both inputs are time-sorted. Output `trade_id, ts, price`.

**Input — `trades`:**

| ts | trade_id |
|---|---|
| 2025-01-01 10:00:05 | x |
| 2025-01-01 10:00:30 | y |

**Input — `quotes`:**

| ts | price |
|---|---|
| 2025-01-01 10:00:00 | 100.0 |
| 2025-01-01 10:00:10 | 101.0 |
| 2025-01-01 10:01:00 | 200.0 |

Trade x (10:00:05): equidistant from 10:00:00 and 10:00:10 (5s each) → **tie → earlier → 100.0**.
Trade y (10:00:30): nearest quote is 10:00:10 (20s, within tolerance) → **101.0**; the 10:01:00 quote is
30s away.

**Expected output:**

| trade_id | ts | price |
|---|---|---|
| x | 2025-01-01 10:00:05 | 100.0 |
| y | 2025-01-01 10:00:30 | 101.0 |

### Ideal answer
```python
tr = trades.copy(); qu = quotes.copy()
tr["ts"] = pd.to_datetime(tr["ts"]); qu["ts"] = pd.to_datetime(qu["ts"])
tr = tr.sort_values("ts"); qu = qu.sort_values("ts")        # merge_asof requires sorted keys
m = pd.merge_asof(tr, qu, on="ts",
                  direction="nearest",                      # closest before OR after
                  tolerance=pd.Timedelta(seconds=20))       # beyond 20s -> NaN
result = m[["trade_id", "ts", "price"]]
```
**Reasoning.** **`merge_asof`** is the as-of/nearest join primitive. `direction="nearest"` matches the
closest quote on **either side** (unlike P15's strictly-backward as-of), and **`tolerance`** enforces
the 20-second cap, leaving `NaN` when nothing qualifies. Both frames **must be sorted on the join key**
or `merge_asof` raises. The exact-distance tie on trade x resolves to the **earlier** quote (100.0),
which is `merge_asof`'s documented nearest behavior. Internally a two-pointer merge → O(n + m) on
sorted inputs. A manual version would, per trade, binary-search the quote times and compare the two
neighbors against the tolerance.

### Likely bad answers
- **`direction="backward"`** (the default) → trade y would still get 101.0, but trade x would take the
  *prior* quote regardless of whether a closer *later* quote exists — wrong for "nearest."
- **No `tolerance`** → a trade with only a far-away quote (e.g. 30s) gets matched anyway instead of null.
- **A full cross-join + min-abs-diff** → O(n·m), correct-ish but doesn't scale and is easy to get the
  tie/tolerance wrong.
- **Forgetting to sort** both inputs → `merge_asof` raises or yields garbage.

### Rubric
- **Communication:** states nearest-either-side, the 20s tolerance, and the tie rule before coding.
- **Problem Solving:** `merge_asof(direction="nearest", tolerance=...)`; or binary-search neighbors.
- **Technical Competency:** sorted keys, correct direction/tolerance, NaN on no-match.
- **Testing:** verifies trade x's tie → 100.0 and trade y's 20s-boundary match → 101.0.
- **Data semantics:** nearest vs. backward as-of; tolerance gating; tie direction.
- **Complexity:** O(n + m) sorted-stream vs. O(n·m) cross-join.

### Grading notes & probes
- "Trade x is 5s from two quotes — which wins, and is that deterministic?"
- "How does this differ from the backward-only as-of join (P15)?" (nearest matches future quotes too)
- "What enforces the 20-second cap, and what happens beyond it?" (tolerance → NaN)
- "Inputs not pre-sorted — what does `merge_asof` do?" (raises; must sort first)

---

## Problem 53 — Parse free-text order strings into fields (count the unparsed)

**Difficulty:** medium-hard · **Topic:** regex `str.extract` with named capture groups · **Industry:** E-commerce / Retail

### Problem
An `orders` table has a single free-text `raw` column like `"Order #1234 — $56.78 [CA]"`. Parse each
row into **`order_id`, `amount`, `state`** columns with a regex and **named capture groups**. Some rows
arrive in a **variant format** the pattern doesn't match — those become `NaN`. The job is **not** to
silently drop them: **report the count of unparsed rows**, then return the cleaned, parsed rows. Output
the parsed `order_id, amount (float), state` for matching rows plus the unparsed count.

**Input — `orders`** (`raw` column):

| raw |
|---|
| `"Order #1234 — $56.78 [CA]"` |
| `"Order #1235 — $9.00 [NY]"` |
| `"ORDER 1236 paid 12.50 California"` |
| `"Order #1237 — $100.00 [TX]"` |
| `"n/a"` |

Rows 3 (`"ORDER 1236 …"`) and 5 (`"n/a"`) don't match the canonical shape → **2 unparsed**. The other
three parse cleanly.

**Expected output** (`clean`):

| order_id | amount | state |
|---|---|---|
| 1234 | 56.78 | CA |
| 1235 | 9.00 | NY |
| 1237 | 100.00 | TX |

…and **`unparsed_count = 2`**.

### Ideal answer
```python
pat = r"Order #(?P<order_id>\d+) — \$(?P<amount>[\d.]+) \[(?P<state>[A-Z]{2})\]"
parsed = orders["raw"].str.extract(pat)          # non-matching rows -> all-NaN rows
parsed["amount"] = parsed["amount"].astype(float)

unparsed_count = parsed["order_id"].isna().sum() # surface the misses, don't drop blind
clean = parsed.dropna(subset=["order_id"]).reset_index(drop=True)
```
**Reasoning.** The discriminating skill is **`str.extract` with named groups** *and* the discipline of
**accounting for non-matches** rather than letting them vanish. `str.extract` returns one column per
capture group and fills **`NaN` for every group when a row doesn't match** — so an unmatched row is a
fully-null row, which is exactly the signal to count *before* dropping. The common trap is calling
`.dropna()` immediately and reporting "3 orders" with no hint that 2 inputs silently disappeared — a
data-loss bug that hides upstream format drift. A second trap is forgetting `amount` comes back as a
**string** (`"56.78"`) and must be cast to float before any sum. O(n) over rows.

### Likely bad answers
- **`str.extract(...).dropna()` with no count** — the headline failure: unparsed rows vanish and the
  caller never learns the input had variant formats.
- **Leaving `amount` as a string** → later `.sum()` concatenates text or raises.
- **Unnamed groups + positional column renames** — works but brittle; named groups self-document.
- **An over-loose pattern** (e.g. `.*` for state) that matches the variant rows into garbage instead
  of cleanly failing them.

### Rubric
- **Communication:** states "extract with named groups; non-matches → NaN rows; count them, then drop."
- **Problem Solving:** anchors the pattern tightly so variants fail rather than mis-parse.
- **Technical Competency:** correct named-group regex, `astype(float)`, `isna().sum()` before `dropna`.
- **Testing:** verifies the 2 variant rows are counted, not dropped silently; 3 clean rows remain.
- **Data semantics:** unmatched-row accounting; string→float coercion.
- **Complexity:** O(n).

### Grading notes & probes
- "Two rows didn't match — where do they go, and how do you know they existed?" (NaN rows; count before drop)
- "What dtype is `amount` straight out of `extract`?" (string; must cast)
- "How would you route the 2 unparsed rows to a review queue instead of discarding them?"
- "If the dash character varies (`-` vs `—`), how does your pattern hold up?" (widen the literal or use a char class)

---

## Problem 54 — Normalize a messy currency column, then sum (count what won't parse)

**Difficulty:** medium-hard · **Topic:** regex/string cleaning before numeric aggregation · **Industry:** Finance / Accounting

### Problem
An `amounts` table has a `raw_amount` text column mixing `"$1,234.56"`, parenthesized negatives like
`"(45.00)"` (accounting notation for **−45.00**), blanks, and odd tokens like `"1.2k"`. **Parse each to
a float**, then **sum**. The trap: odd-format / unmatched rows must **not** silently skew or vanish from
the total — parse cleanly, treat anything that isn't a plain number as **unparsed**, and **report both
the total and the count (and values) of rows that couldn't be parsed**.

**Input — `amounts`** (`raw_amount` column): `["$1,234.56", "(45.00)", "$2,000.00", "", "1.2k", "$0.99"]`

`"(45.00)"` → **−45.00**; `""` and `"1.2k"` are **unparsed** (2 rows). Parsed values:
`1234.56 + (−45.00) + 2000.00 + 0.99 = `**`3190.55`**.

**Expected output:** `total = 3190.55`, `unparsed_count = 2`, `unparsed = ["", "1.2k"]`.

### Ideal answer
```python
import re

def parse_amount(s):
    if not isinstance(s, str) or s.strip() == "":
        return np.nan
    t = s.strip()
    neg = t.startswith("(") and t.endswith(")")     # accounting negative
    t = t.strip("()").replace("$", "").replace(",", "")
    if re.fullmatch(r"-?\d+(\.\d+)?", t) is None:    # reject "1.2k" etc.
        return np.nan
    val = float(t)
    return -val if neg else val

parsed = amounts["raw_amount"].map(parse_amount)
total = parsed.sum()                                 # NaN auto-skipped by sum
unparsed = amounts.loc[parsed.isna(), "raw_amount"].tolist()
unparsed_count = len(unparsed)
```
**Reasoning.** The discriminating skill is **cleaning to a numeric type *before* aggregating**, gated by
a **`re.fullmatch` numeric check** so junk like `"1.2k"` is flagged rather than half-parsed. Two real
traps: (1) the **parenthesized negative** — `"(45.00)"` is −45, and a naive `float(t)` after stripping
`$`/`,` would error or, worse, a `replace("(","").replace(")","")` would turn it into +45, silently
inflating the total; (2) the **odd token** — `float("1.2k")` raises, so a candidate who wraps in a
bare `try/except: 0` would **zero it into the sum** (wrong) or one who drops it loses the audit trail.
`fullmatch` (not `search`) ensures the *whole* cleaned string is numeric. `Series.sum()` skips NaN, so
unparsed rows don't poison the total — but you still **count and surface them**. O(n).

### Likely bad answers
- **`replace("(","").replace(")","")`** → `"(45.00)"` becomes **+45**, flipping the sign and skewing the total.
- **`try: float(...) except: 0`** → `"1.2k"`/blank become 0 and silently join the sum with no flag.
- **`pd.to_numeric(..., errors="coerce")` alone** — coerces `"$1,234.56"` (with `$`,`,`) to NaN too, dropping *good* money.
- **Summing without reporting the unparsed count** — total looks fine but hides that 2 inputs were lost.

### Rubric
- **Communication:** names the negative-parens trap and the "flag-don't-zero" rule for junk.
- **Problem Solving:** clean → validate with `fullmatch` → cast → sum; NaN for unparseable.
- **Technical Competency:** correct paren-negative handling, `$`/`,` strip, `fullmatch` gate.
- **Testing:** verifies total 3190.55 and that `""`/`"1.2k"` are counted, not zeroed.
- **Data semantics:** sign correctness; unparsed-row accounting vs. silent coercion.
- **Complexity:** O(n).

### Grading notes & probes
- "What does `(45.00)` mean, and what would `replace('(','')` do to your total?" (it's −45; replace flips to +45)
- "Why `fullmatch` and not `search` for the numeric check?" (partial match would accept `1.2k`'s `1.2`)
- "Where do the blank and `1.2k` rows end up?" (NaN → skipped by sum, but counted/surfaced)
- "How would you extend this to handle `1.2k`/`3M` suffixes deliberately?" (map suffix → multiplier)

---

## Problem 55 — Validate vs. coerce a phone field (flag the invalid, don't fake them)

**Difficulty:** medium · **Topic:** regex `fullmatch` validation + canonicalization · **Industry:** Telecom / CRM

### Problem
A `raw_phone` column holds US phone numbers in inconsistent punctuation: `"(415) 555-0182"`,
`"415.555.0183"`, etc. **Strip all non-digits** to a canonical digit string, then **separate valid from
invalid** by the rule **exactly 10 digits** (via regex `fullmatch`). The point is **not** to force every
row into a 10-digit shape: rows that don't satisfy the rule (too few/many digits) must be **flagged
invalid** with a null canonical value — never coerced into a wrong number by truncation or padding.
Output `raw_phone, canonical, valid` and the invalid count.

**Input — `phones`** (`raw_phone` column):

| raw_phone |
|---|
| `"(415) 555-0182"` |
| `"415.555.0183"` |
| `"5550184"` |
| `"+1 415 555 0185"` |
| `"415-555-0186"` |

`"5550184"` has only **7 digits** → invalid. `"+1 415 555 0185"` strips to **11 digits** → invalid by
the 10-digit rule. The other three → valid 10-digit canonicals.

**Expected output:**

| raw_phone | canonical | valid |
|---|---|---|
| `(415) 555-0182` | 4155550182 | True |
| `415.555.0183` | 4155550183 | True |
| `5550184` | NaN | False |
| `+1 415 555 0185` | NaN | False |
| `415-555-0186` | 4155550186 | True |

…and **`invalid_count = 2`**.

### Ideal answer
```python
digits = phones["raw_phone"].str.replace(r"\D", "", regex=True)   # strip punctuation
valid_mask = digits.str.fullmatch(r"\d{10}")                      # shape rule
phones["canonical"] = np.where(valid_mask, digits, np.nan)        # only valid rows get a value
phones["valid"] = valid_mask
invalid_count = (~valid_mask).sum()
```
**Reasoning.** The discriminating skill is **validate vs. coerce**: `fullmatch(r"\d{10}")` accepts a
string **only if the entire string** is exactly ten digits — so the 7-digit and 11-digit rows are
**flagged**, not mangled. The standard wrong move is to **coerce** everything into shape — e.g.
`digits.str[:10]` truncates `"14155550185"` to a plausible-but-wrong number, or zero-padding a short
one — fabricating data that passes downstream unnoticed. Stripping with `\D` (any non-digit) is the
robust canonicalizer; `np.where` keeps `canonical` null exactly where the row is invalid so the bad
rows can't slip into a join. O(n).

### Likely bad answers
- **`digits.str[:10]`** to "fix" length → silently truncates the 11-digit row into a wrong valid-looking number.
- **`str.match` / `str.contains`** instead of `fullmatch` → `"14155550185"` *contains* a 10-digit run and wrongly passes.
- **Coercing invalid rows to a default** (zeros/empty) and treating them as valid downstream.
- **Stripping only specific chars** (`-`, `.`) and missing spaces/`+`/parens → leftover punctuation breaks the digit count.

### Rubric
- **Communication:** states "canonicalize, then validate by exact length; flag — never coerce — failures."
- **Problem Solving:** `\D` strip + `fullmatch` shape rule + null canonical for invalids.
- **Technical Competency:** correct `fullmatch` (anchored), `np.where`, invalid count.
- **Testing:** verifies 7-digit and 11-digit rows flag invalid; 3 valid canonicals.
- **Data semantics:** validate-vs-coerce; no fabricated values entering downstream.
- **Complexity:** O(n).

### Grading notes & probes
- "Why `fullmatch` and not `contains`?" (contains would accept an 11-digit string holding a 10-digit run)
- "The 11-digit row — would `str[:10]` be a fix?" (no — fabricates a wrong number; flag it)
- "Where do invalid rows' `canonical` values go, and why null not empty-string?" (null so they can't join)
- "How would you also accept a leading country-code `1`?" (normalize: drop a leading `1` if length 11, then re-check)

---

## Problem 56 — Coerce a mixed-format date column (surface the NaT rows)

**Difficulty:** medium · **Topic:** `pd.to_datetime(errors='coerce')` + NaT accounting · **Industry:** Operations / Logistics

### Problem
A `raw_date` column mixes formats: ISO `"2024-01-03"`, US `"M/D/Y"` like `"1/5/2024"`, month-name
`"Jan 3 2024"`, plus blanks and junk. **Coerce** to real datetimes with
`pd.to_datetime(..., errors="coerce")` so unparseable values become **`NaT`** — then **count and surface
the NaT rows** *before* any downstream aggregation, so a date that didn't parse can't silently drop out
of a date-based rollup. Output the parsed `dt` column and the NaT count.

**Input — `dates`** (`raw_date` column): `["2024-01-03", "1/5/2024", "Jan 3 2024", "", "not a date", "2024-02-15"]`

`""` and `"not a date"` can't parse → **2 NaT**. The other four parse to real datetimes.

**Expected output** (`dt`):

| raw_date | dt |
|---|---|
| `2024-01-03` | 2024-01-03 |
| `1/5/2024` | 2024-01-05 |
| `Jan 3 2024` | 2024-01-03 |
| `` | NaT |
| `not a date` | NaT |
| `2024-02-15` | 2024-02-15 |

…and **`nat_count = 2`**.

### Ideal answer
```python
dates["dt"] = pd.to_datetime(dates["raw_date"], format="mixed", errors="coerce")
nat_count = dates["dt"].isna().sum()        # NaT counts as NA — surface before aggregating
```
**Reasoning.** The discriminating skill is the **handle-the-unmatched discipline**: `errors="coerce"`
turns anything unparseable into **`NaT`** instead of raising, and `format="mixed"` lets the three
*valid* layouts (ISO, US slash, month-name) each parse. The trap is treating coercion as the *end* of
the job — `NaT` is silently excluded from `min`/`max`/`groupby` on dates, so a downstream
"earliest order" or per-month count would quietly omit the 2 bad rows and nobody notices the input was
dirty. `isna().sum()` (NaT is NA) makes the loss explicit so it can be triaged. Note `errors="ignore"`
would leave the column as **strings** (no coercion at all) — the wrong tool here. O(n).

### Likely bad answers
- **`errors="raise"` (default)** → the first bad value throws; the whole column fails instead of isolating 2 rows.
- **Coercing and then aggregating with no NaT count** → 2 rows silently vanish from any date rollup.
- **A single hard-coded `format=`** → only one of the three layouts parses; the others wrongly become NaT.
- **`errors="ignore"`** → returns the original strings; downstream date math then breaks on str vs. datetime.

### Rubric
- **Communication:** states "coerce → NaT for junk; count NaT before any date aggregation."
- **Problem Solving:** `format="mixed"` to span layouts; explicit NaT accounting.
- **Technical Competency:** correct `to_datetime` flags; `isna().sum()` counts NaT.
- **Testing:** verifies blank/junk → 2 NaT; the three real layouts all parse.
- **Data semantics:** NaT exclusion from aggregates; surface-don't-drop.
- **Complexity:** O(n).

### Grading notes & probes
- "After coercion, what happens to the 2 bad rows in a `groupby(month)` count?" (silently excluded — hence count them)
- "Why `format='mixed'` instead of one fixed format?" (three real layouts; a fixed format NaTs the others)
- "`errors='coerce'` vs `'ignore'` vs `'raise'` — what does each do here?" (NaT / leave-as-string / throw)
- "Is `1/5/2024` May 1 or Jan 5, and how would you force one?" (ambiguous; `dayfirst=` or an explicit format)

---

## Problem 57 — Extract all hashtags per post, explode, and count

**Difficulty:** medium · **Topic:** regex `str.findall` + `explode` + group-count · **Industry:** Social media / Marketing

### Problem
A `posts` table has a free-text `body` column that may contain **multiple hashtags** (`#python`,
`#data`, …) — or none. Extract **all** hashtags per row with `str.findall`, reshape to **long form** with
`explode` (one tag per row), and **count occurrences** per tag. Posts with no tags must not produce a
phantom tag. Output `tags, n` sorted by count descending, then tag ascending.

**Input — `posts`:**

| post_id | body |
|---|---|
| 1 | `"Loving #python and #pandas today #python"` |
| 2 | `"no tags here"` |
| 3 | `"#data #python #ml"` |

`#python` appears in post 1 (twice) and post 3 → **3**. `#data`, `#ml`, `#pandas` each appear once.
Post 2 contributes nothing.

**Expected output:**

| tags | n |
|---|---|
| python | 3 |
| data | 1 |
| ml | 1 |
| pandas | 1 |

### Ideal answer
```python
posts["tags"] = posts["body"].str.findall(r"#(\w+)")    # list of all matches per row
long = posts[["post_id", "tags"]].explode("tags").dropna(subset=["tags"])
counts = (long.groupby("tags").size()
              .reset_index(name="n")
              .sort_values(["n", "tags"], ascending=[False, True])
              .reset_index(drop=True))
```
**Reasoning.** The discriminating skill is **multi-match extraction + reshape**: `str.findall` returns a
**list of every match** in each row (the capture group `(\w+)` drops the `#` and keeps the word), which
is what makes the *repeated* `#python` in post 1 count twice. `explode` turns each list into one row per
tag — the standard long-form pivot for "count occurrences." The trap is using `str.extract` (only the
**first** match) and undercounting, or forgetting that the **no-tag** post yields an **empty list** that
`explode` turns into a single **NaN** row — `dropna` removes that phantom so it doesn't become a bogus
tag or inflate a count. O(total tags).

### Likely bad answers
- **`str.extract` instead of `findall`** → captures only the first tag per post; the second `#python` and post 3's extras are lost.
- **Not `dropna` after explode** → the empty-list post becomes a NaN "tag" that pollutes the count.
- **Manual `split()` on spaces** → fragile (punctuation, the leading `#`, repeated tags) vs. a clean regex.
- **Counting distinct-per-post** (dedup before counting) → `#python` would be 2, not 3 — wrong if occurrences matter.

### Rubric
- **Communication:** states "findall = all matches; explode to long; drop the empty-list NaN; count."
- **Problem Solving:** `findall` for multiplicity, `explode` reshape, deterministic sort.
- **Technical Competency:** correct `#(\w+)` group, `explode`, `dropna`, count + tie-break sort.
- **Testing:** verifies `#python` = 3 (incl. the repeat) and the no-tag post adds nothing.
- **Data semantics:** occurrence vs. distinct-per-row counting; empty-list handling.
- **Complexity:** O(total tags).

### Grading notes & probes
- "Post 1 has `#python` twice — should it count once or twice, and what makes your code do that?" (twice; findall keeps both)
- "What does `explode` do to the no-tag post's empty list?" (one NaN row → dropna it)
- "Why `findall` over `extract` here?" (extract grabs only the first match)
- "How would you count **distinct posts** per tag instead of raw occurrences?" (dedup `post_id, tag` before grouping)

---

## Problem 58 — Extract the first bracketed tag (greedy `.*` over-captures)

**Difficulty:** medium-hard · **Topic:** regex precision — lazy quantifier / character class · **Industry:** Observability / DevOps

### Problem
A `logs` table has lines like `"[INFO] [auth] user logged in"`. Extract the **first bracketed tag**
(the **severity**, e.g. `INFO`). The catch is regex precision: a naive `\[(.*)\]` is **greedy** — `.*`
matches as much as possible, so on a line with two bracketed groups it captures **everything between the
first `[` and the *last* `]`**, e.g. `"INFO] [auth"` — wrong. The correct pattern bounds the capture so
it stops at the **first** `]`. Output the extracted `severity` column.

**Input — `logs`** (`line` column):

| line |
|---|
| `"[INFO] [auth] user logged in"` |
| `"[WARN] [db] slow query"` |
| `"[ERROR] [api] timeout"` |

**Greedy `\[(.*)\]` gives the WRONG result:** `["INFO] [auth", "WARN] [db", "ERROR] [api"]` — it ran past
the first `]` to the last one.

**Expected output** (`severity`): `["INFO", "WARN", "ERROR"]`

### Ideal answer
```python
severity = logs["line"].str.extract(r"\[([^\]]*)\]")[0]   # char class stops at the first ]
# equivalent lazy form: r"\[(.*?)\]"  — *? takes as little as possible
```
**Reasoning.** The discriminating skill is **pattern precision itself** — controlling how far a
quantifier reaches. Greedy `.*` expands to the longest match, so `\[(.*)\]` anchors on the first `[`
but the trailing `\]` backtracks to the **last** `]`, swallowing `"INFO] [auth"`. Two correct fixes:
a **negated character class** `[^\]]*` ("any run of non-`]` characters") physically can't cross a `]`,
or a **lazy quantifier** `.*?` that takes as few characters as possible and stops at the first `]`. The
character-class form is usually preferred — it's explicit and doesn't rely on backtracking behavior.
Showing the candidate the wrong greedy output next to the right one is the whole point: it proves they
understand quantifier semantics, not just that they can paste a regex. O(n).

### Likely bad answers
- **Greedy `\[(.*)\]`** → captures `"INFO] [auth"`: the headline over-capture this problem is built around.
- **`str.split("]")[0].strip("[")`** — works on this shape but brittle (breaks if the message body has brackets).
- **`\[(\w+)\]`** — happens to work here but silently fails on tags with spaces/punctuation; `[^\]]*` is the general fix.
- **Forgetting to escape the brackets** (`[...]` is a char class) → the regex means something entirely different.

### Rubric
- **Communication:** explains greedy-vs-lazy and *predicts* the wrong `"INFO] [auth"` before fixing it.
- **Problem Solving:** bounds the capture with `[^\]]*` (or `.*?`) so it stops at the first `]`.
- **Technical Competency:** correct escaped brackets, negated char class or lazy quantifier.
- **Testing:** contrasts greedy output (`"INFO] [auth"`) vs. correct (`"INFO"`).
- **Data semantics:** first-token-only extraction; robustness to a second bracketed group.
- **Complexity:** O(n).

### Grading notes & probes
- "Predict what `\[(.*)\]` captures on line 1 before running it." (the greedy `"INFO] [auth"`)
- "Two ways to fix it?" (lazy `.*?` or negated class `[^\]]*`)
- "Which is more robust and why?" (char class — explicit, no reliance on backtracking)
- "Why do the brackets need escaping?" (unescaped `[...]` is a character class, not a literal bracket)

---

*End of set — 58 problems · 29 medium / 21 medium-hard / 8 hard · spanning finance, retail,
marketing, entertainment, streaming, insurance, health care, sports, consulting, supply chain,
banking/SaaS, telecom, gaming, e-commerce, education, energy, aviation, logistics, IoT, sales,
operations, advertising, CRM, observability, quality, polling, growth, support, trading, accounting,
social media, DevOps, and more · dates, joins, and duplicates/missing each appear in many problems ·
explicit denominator reasoning in P1/P3/P12/P13/P22 · baseline-vs-optimized in P4/P11/P14 · as-of and
future-leakage reasoning in P15 (backward) and P52 (nearest) · reshape/pivot in P16/P22/P26 · set
algebra in P17 · string normalization in P18/P45 · shallow graph traversal in P19 · interval/overlap
sweep in P20 · top-k-within-group in P21 · running extremum/drawdown in P23 · grouped median (supplied
formula) in P24 · resample/gap-fill in P25/P41 · the medium-floor block 26–52 covering grouped
ffill/cumsum/diff/pct_change/transform, melt, explode, anti-join, `pd.cut`, `merge_asof`, and
mode/IQR/co-occurrence aggregations · a regex extraction/parsing cluster in P53–P58
(`str.extract`/`findall`/`fullmatch`/`to_datetime` coercion + greedy-vs-lazy precision) whose shared
discipline is counting/surfacing the rows that don't match rather than dropping them silently. All
reference solutions executed and match the stated expected output.*

---

## Synthesis log (external fold)

This set started as a 12-problem canonical draft (every reference solution executed). I mined two
external single-shot brainstorms (codex ~1150 lines, agy ~850 lines) for genuinely novel,
high-value material the canonical set lacked, folding in the worthwhile parts and discarding
duplicative or weaker ideas.

**Folded from codex (3 new problems + 1 enrichment), each verified ✓:**
- **P13 Ordered funnel completion** (codex P9) — per-user ordered-event progression with a
  distinct-user denominator anchored to the **visit population**. New skill: stateful funnel scan +
  out-of-order/pre-visit event voiding. Verified ✓.
- **P14 Reconcile ledger vs. bank** (codex P11) — sorted-stream / two-pointer **tolerance matching**
  with a one-use constraint and dual unmatched-side audit. New skill: two-pointer merge + O(n·m)→
  O(n+m). Verified ✓.
- **P15 Latest lab before a visit** (codex P3) — backward **as-of join** whose discriminating angle
  is **future-data leakage** exclusion, plus a real dtype trap (NaN→None coercion). New angle not in
  the canonical set. Verified ✓ (fixed the source's `.where` so missing `a1c_value` reports `None`,
  not `NaN`).
- **Enrichment to P3 (campaign efficiency):** added a **first-eligible-touch attribution** follow-up
  probe (from codex P2) testing the all-conversions-denominator decision — folded as a probe rather
  than a full problem to avoid two near-duplicate as-of-join problems.

**Discarded (with reason):**
- **agy P3 two-pointer merge of sorted streams** — clean, but a plain K-way-merge with no analytics
  edge cases; **codex P11 (P14 here) dominates** it (same sorted-stream skill at higher business
  value with tolerance + one-use). Cut as duplicative.
- **codex P10 catalog join validation** and **agy P10 anti-join** — both are join-cardinality /
  missing-match exercises already well covered by canonical P3 (left join + fill), P11 (keep-
  unmatched), and P12 (join-key uniqueness). Folded nothing new.
- **codex P12 SLA breach rate**, **agy P6 last-touch attribution**, and the externals' own versions
  of dedup-latest, sessionization, dup-txn, weighted-average, cohort, streak, running-balance —
  **redundant** with canonical P2/P5/P6/P12/P1/P10/P9. Kept the canonical originals (already
  executed and verified); took no text from the duplicates.

---

## Revision log (critic round 1)

Applied critic feedback after a cold-read audit; grew the set **15 → 18** and made targeted edits.
All new and changed reference solutions were re-executed against their stated sample I/O.

**Coverage additions (3 new problems, each verified ✓):**
- **P16 Plays log → wide genre × month matrix** (medium-hard, Entertainment/Streaming) — closes the
  **reshape/pivot** gap: long→wide with **missing genre×month cells filled 0** and correct
  `(genre, month)` sum grain. Verified ✓.
- **P17 Expected-vs-shipped SKU reconciliation** (medium, Supply chain) — closes the **set-algebra**
  gap: `E−A` / `A−E` / `E∩A` with directional-difference and dedup-via-set discrimination. Verified ✓.
- **P18 Normalize messy vendor names, then dedup spend** (medium-hard, Consulting/Retail) — closes
  the **string-normalization** gap: case + outer/internal whitespace cleanup *before* group-and-sum.
  Verified ✓.

**Targeted edits to existing problems:**
- **P9** — strengthened from the thinnest medium: input is now **unsorted** (forces the sort) and the
  output returns **both the crossing day and the running deficit** `(day, balance)` against an
  arbitrary threshold `T`. Re-stated expected output `(4, -20)`. Verified ✓.
- **P15** — **stopped grading the NaN→None dtype coercion as a failure**; NaN/None now accepted as
  equivalent. Moved the `astype(object).where(...)` quirk to a non-penalized footnote; the graded
  core is the as-of/backward-join + future-leakage exclusion + tie-break.
- **P14** — rubric now states the **O(n·m) brute force** (correct one-use matching + tolerance + dual
  unmatched audit) is a **FULL paper pass**; the queue-based O(n+m) version is **advanced-only**.
- **P10** — tightened the business hook to an **engagement/retention streak feeding a churn flag**
  (analytics framing, not a bare sequence drill).
- **Header** — added a scope note that reading/validating *given* code is intentionally **Round 1's**
  job (division of labor, not omission).
- **Cosmetic** — fixed the coverage-table claim ("≥5" → the actual **4** explicit-denominator
  problems); added a "values rounded to 4 dp; raw is 0.3667" note to **P12**; added "accept any
  consistent session_id labeling" to **P5**.

All four new/changed reference solutions (P9, P16, P17, P18) were written to scratch files, executed
with Python, and confirmed to produce **exactly** the stated expected output incl. tie-breaks and
edge cases; scratch files were deleted.

---

## Revision log (expansion round 2)

Grew the set **18 → 25** by adding 7 distinct problems closing skill gaps — P19 referral
reachable-set (shallow graph BFS, Telecom), P20 peak concurrent sessions (interval sweep / half-open
overlap, Gaming), P21 top-2 products per region (rank-within-group, E-commerce), P22 cohort retention
triangle (month-offset grid + cohort denominator, Education), P23 max peak-to-trough drawdown
(running extremum, Energy), P24 median time-to-resolution per team (grouped median from supplied
formula, Aviation), P25 hourly active users with zero-fill (time-bucketing + reindex gap-fill,
Logistics). New mix: 6 medium / 12 medium-hard / 7 hard across 19 industries. All 7 reference
solutions were written to a scratch file, executed with Python, and confirmed to produce exactly the
stated expected output (incl. tie-breaks and edge cases); scratch file deleted.

---

## Revision log (expansion: +27 problems, 26–52)

Grew the set **25 → 52** by adding 27 **distinct** Python/pandas data-manipulation problems
(Problems 26–52), each in the identical five-part format (Problem / Ideal answer / Likely bad answers
/ Rubric / Grading notes & probes) with a fully runnable reference solution. New mix of the added
block: **20 medium / 6 medium-hard / 1 hard**, deliberately weighted toward the medium floor the
existing set under-covered while staying above trivial. Several carry business framings (channel
spend share, fan-out revenue, churn, reconciliation, co-occurrence "bought-together", golden records).

**New topics (one line each), all verified ✓ against their stated sample I/O:**
- P26 — wide→long with `melt` + drop empty (0) cells (Retail). [reshape *inverse* of P16's pivot]
- P27 — anti-join: customers with no orders via `merge(indicator=True)` / `~isin` (SaaS).
- P28 — forward-fill **within group** (`groupby.ffill`), no cross-entity bleed (IoT/Manufacturing).
- P29 — rank with ties, **min vs. dense** `rank(method=...)` semantics (Sales).
- P30 — running balance per account via grouped `cumsum` (Finance).
- P31 — detect **missing days** in a date sequence (full `date_range` minus observed) (Operations).
- P32 — first/last value per group + delta (`groupby.first/.last`, not min/max) (Markets).
- P33 — `explode` a list column, drop empty-list rows (E-commerce).
- P34 — safe division (zero-denominator → null via `np.where`) (Advertising).
- P35 — percent-of-group via `groupby.transform` (per-region denominator) (Marketing).
- P36 — fix a **fan-out join** double-count (aggregate-to-grain before joining) (Retail).
- P37 — golden record by **source priority then recency** dedup (CRM/Data eng).
- P38 — parse `key=value;` strings into typed columns (Observability).
- P39 — `pd.cut` labeled bins, **left-closed/right-open** boundary (Insurance).
- P40 — product **co-occurrence pairs** per basket (`combinations`, within-group self-pair) (Retail).
- P41 — daily→weekly `resample("W-MON")` Monday-anchored sum (E-commerce).
- P42 — churn flag = **next-period absence** per entity (period-math, skip-month safe) (Subscription).
- P43 — reconcile two systems cell-by-cell (keyed merge + mismatch diff) (Finance/Audit).
- P44 — flag outliers by **per-group IQR** (1.5·IQR fence, both-sided) (Quality).
- P45 — map messy categories to canonical (normalize key → dict `map`) (Government/Data eng).
- P46 — minutes since previous event per user (grouped datetime `diff`) (Product analytics).
- P47 — **mode per group** with alphabetical tie-break (Polling).
- P48 — **cumulative distinct** users by day (running set, not cumsum-of-nunique) (Growth).
- P49 — month-over-month `pct_change` **per product**, first-period null (Retail).
- P50 — flatten a **nested dict** column with `json_normalize` (dotted keys) (API/Data eng).
- P51 — sort by **custom priority order** via ordered `Categorical` (Support).
- P52 — **nearest** `merge_asof` with tolerance + tie-to-earlier (Trading). [nearest vs. P15 backward-only]

**No duplication.** Each new problem was checked against Problems 1–25 and against each other. The
closest adjacencies are deliberately differentiated: P26 melt is the *inverse* of P16's pivot; P52
`merge_asof(direction="nearest")` contrasts with P15's strictly-backward as-of (future-leakage)
join; P30 grouped cumsum is distinct from P9's single-series prefix-sum threshold crossing; P35
`transform` percent-of-group is distinct from P12's units-weighted average; P44 IQR outliers and P47
group-mode are new aggregation primitives not present in 1–25. Topics genuinely new to the set
include melt-unpivot, anti-join indicator, grouped ffill, rank tie-methods, date-gap detection,
explode, fan-out-join correction, priority dedup, key=value parsing, labeled binning, co-occurrence
pairing, weekly resample, churn-from-log, source reconciliation, per-group IQR, canonical mapping,
time-since-previous, group mode, cumulative-distinct, grouped pct_change, json_normalize, ordered
categorical sort, and nearest as-of.

**Verification.** All 27 reference solutions were written to two scratch scripts, executed with
Python (pandas 2.1.4 / numpy 1.26.4), and confirmed to reproduce **exactly** the stated expected
outputs, including tie-breaks (P29 min/dense, P37 priority+recency, P47 alphabetical mode, P52
nearest-tie-to-earlier), NaN/null handling (P28 leading gap, P34 zero-denominator, P46 first-event,
P49 first-period), and edge cases (P33 empty list, P36 fan-out double-count avoided, P42 skipped
month, P44 per-group fence). Both scratch scripts ran clean under `FutureWarning`-as-error for the
`groupby.apply`/`ffill` paths. Scratch files were deleted.

---

## Revision log (review pass: problems 1–52 audit)

Adversarial quality-review pass over the full 52-problem bank, with hardest scrutiny on the new
block 26–52. Reference solutions were re-executed; format, scope, dedup, and difficulty calibration
were re-audited.

**Reference-solution execution — all 27 new solutions (P26–P52) executed and CONFIRMED correct.**
Each `### Ideal answer` was transcribed verbatim into two scratch scripts and run against a synthetic
frame matching the problem's stated schema (pandas 2.1.4 / numpy 1.26.4), **with
`warnings.simplefilter("error", FutureWarning)`** so any deprecation surfaces as a hard failure.
Every solution reproduced the stated expected output exactly, including the two the generator flagged:
- **P52** (`merge_asof` nearest-tie) — verified that `direction="nearest"` resolves an exact-distance
  tie (trade x equidistant 5 s from quotes at 10:00:00 and 10:00:10) toward the **earlier** quote
  (100.0), and that the 20 s `tolerance` correctly null-matches the 30 s-away quote. Confirmed the
  tie-to-earlier is positional (earlier timestamp), not value-based. **No fix needed.**
- **P44** (`groupby.apply` per-group IQR) — verified the `groupby("team", group_keys=False).apply(flag)`
  path runs **clean under FutureWarning-as-error** in pandas 2.1.4 and yields A→100, B→200. **No fix
  needed.**
Also confirmed the tie-break / NaN paths: P28 leading-NaN stays NaN (no cross-sensor bleed), P29
min-vs-dense (1,1,3 vs 1,1,2), P34/P49 null guards, P37 priority-dominates-recency, P42 skipped-month
churn, P47 alphabetical mode tie, P48 cumulative-distinct flattening. **0 of 27 solutions required a
fix** — the prior expansion's verification held up under independent re-execution.

**Scope.** All of 26–52 are genuine pandas/Python **data-manipulation** problems (no SQL-only, no
ML/stats-theory drift). Consistent with the Round-2 Python scope. No re-framing needed.

**Duplication.** Re-checked 26–52 against 1–25 and each other; the called-out adjacencies are
genuinely differentiated (P26 melt vs P16 pivot; P30 grouped cumsum vs P9 prefix-sum threshold; P35
transform-share vs P12 weighted average; P52 nearest as-of vs P15 backward as-of). No true duplicates;
no re-angling required. Set stays at **52**.

**Format.** Confirmed all 52 problems carry the full five sections (Problem / Ideal answer / Likely
bad answers / Rubric / Grading notes & probes) and the coverage map has a row for every problem 1–52,
with table difficulty labels matching the problem-body labels (26 medium / 18 medium-hard / 8 hard).

**Difficulty calibration.** The 52-problem spread (26/18/8) keeps a solid medium floor with enough
medium-hard/hard discriminators for the top-internship bar; appropriate for MSBA grads.

**Stale-documentation fixes (the only edits this pass):** the **Mix** line under the coverage map and
the **End of set** footer still described the old **25-problem** set (6/12/7, "19 industries"). Both
were corrected to the actual **52 problems · 26/18/8** with the broader industry span and the 26–52
medium-floor topic list. No problem content (Problem/Ideal/bad/Rubric/probes) was changed.

**Verification method.** 27 reference solutions executed (P26–P52) via two scratch scripts under
FutureWarning-as-error; **0 fixed** (all already correct). Scratch files deleted. **Verdict: ship.**
