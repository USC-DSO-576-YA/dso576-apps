# 2026-07-08 — capacity analysis: 350 students vs free tiers

Question: at up to 350 students / 5 sections with HEAVY quiz usage (40
practice questions/student/week, 3 markdown downloads/week, everyone on
/class + /hw during class), do Vercel Hobby + Supabase Free hold?

Method: workload model derived from code (poll cadences, payload sizes,
function durations, per-row DB sizes), grounded with real prod measurements
(attempt GET = 141 KB raw / 40 KB gzipped; auth/me·hw·live < 500 B; live DB
24 MB pre-term; uncommitted attempt_items ≈ 100 B data/row) and the official
mid-2026 quota tables.

## Findings @350 heavy (PRE smart-poll)

| Resource | Cap | Projected | Verdict |
|---|---|---|---|
| Vercel invocations | 1M/mo | ~4.4M/mo | 🔴 4× — the 4s /class poll alone was 840k/wk (88% of traffic) |
| Vercel Active CPU | 4 hr/mo | ~15–25 hr | 🔴 |
| Vercel memory | 360 GB-hr/mo | ~300–500 | 🔴 borderline-over |
| Vercel bandwidth | 100 GB/mo | ~10 GB | 🟢 |
| Supabase DB size | 500 MB | ~420–450 MB end-of-term | 🟡 ~90% (±30%) |
| Supabase egress | 5 GB/mo | ~3.5–4.5 GB | 🟡 (admin monitor re-pulled all submissions every 4s) |
| Supabase compute | Nano 0.5 GB | 60–90 qps class peaks | 🟡 weakest link |

Failure modes differ: **Vercel Hobby over-limit = 30-day hard pause** (app
dark mid-term); Supabase Free degrades softly (grace period).

## Break-even student counts

- Vercel Hobby: ~90–100 as originally built; **~300–330 after the adaptive
  poll** (5s live / 25s idle / hidden-tab pause) — still tight at 350.
- Supabase Free: ~250–300 (DB size + egress + Nano peaks); ~150 comfortable.

## Decision guidance (also OPERATIONS §14, with dashboard links)

At 350: **upgrade both before term** (Vercel Pro $20 + Supabase Pro $25/mo;
Pro also buys accurate crons, daily DB backups, Micro compute, no pausing).
Upgrade only-when-needed thresholds: Vercel any metric pacing past ~70%
mid-month; Supabase DB >400 MB or egress pacing >4 GB/mo.

## Load reductions implemented same-day

- Adaptive /class poll: 5s only while the student's section has a live
  question, ~25s idle, paused when the tab is hidden (was 4s always).
- Admin monitor/projector: 5s live / 15s idle + incremental `since`-cursor on
  /api/admin/class/submissions (only changed rows re-sent).
- NOT built (documented lever if ever needed on free tier): lazy
  attempt_items pool (insert rows only when touched; ~½ of projected DB
  growth) — invasive to the hottest path, unnecessary once on Supabase Pro.

## LLM note (Peng's OpenRouter account, unaffected by hosting tiers)

40 q/wk ≈ ~24 SA evals/student/wk → ~8.4k evals/wk at 350 (~85% cache-miss)
≈ ~7k OpenRouter calls/wk. At current cheap models this is dollars-per-week
scale; watch https://openrouter.ai/activity during week 1.
