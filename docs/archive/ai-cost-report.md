> **ARCHIVED, NOT USED (2026-12-09).** Notebarn is open source and **nothing is paid** (`docs/adr/0010-open-source.md`). It runs no server for the app and has no accounts, plans or hosted AI. This document describes the cost of the AI features, including hosted AI. For your own key the preview shows estimated tokens only; Notebarn shows no price. That code was removed in stage O1 and is recoverable from the tag `archive/hosted-api`. Kept as a record of the decisions; do not follow it as instructions. Moved from `docs/ai-cost-report.md`.

# AI cost report

> **Partly superseded on 2026-12-09 (`docs/adr/0010-open-source.md`):** hosted AI, plans, the entitlement token, caps, the meter and prices described here are removed in stage O1. AI is bring-your-own-key only. Parts about own-key AI, local embeddings, consent and safety still apply.

Prompt 6.10, written 2026-12-03 and updated the same day with the first real-model evaluation run. It compares what AI actions really cost with what `docs/pricing.md` assumed, and says whether the pricing needs to change.

**Read this first.** Three of the six actions now have real numbers from a real run (chat, reading help and matrix fill, from the evaluation of 2026-12-03: 102 requests, $0.1649), plus one find-and-collect burst from the founder's app log. **Writing help, study sets and a complete find-and-collect run are still unmeasured**, and there are no hosted per-action numbers (the staging ledger holds only 11 test rows). Every figure below is marked as measured or assumed. The report does not recommend changing prices.

## Where the numbers come from

| Source | What it gives | Status |
|---|---|---|
| The real evaluation run (`docs/ai-evals.md`, 2026-12-03, `gpt-5-mini-2025-08-07`, own key) | Tokens and dollars per request from OpenAI's usage report, by action: chat 79 requests, reading help 7, matrix 6 (one per paper, five columns each), adversarial 10 | Measured, one run, six papers, single-turn questions |
| App log on the founder's computer (`Notebarn.log`, "AI request" lines) | 14 own-key requests from the founder's own checks the same day: chat 7, reading 2, find-and-collect 5. Tokens only, no text | Measured, small. It agrees with the evaluation on reading help ($0.0035 against $0.0036) and is used here only for find-and-collect |
| Staging ledger (`ai_usage_ledger`) | Cost per hosted request | Read on 2026-12-03: 11 rows, all with the feature `sample` ($0.006 in total). Not use of the real actions, so **no hosted per-action cost** |
| `docs/pricing.md` | The assumption to compare with: tokens per action and gpt-5-mini at $0.25 in and $2.00 out per 1M tokens | The same prices are used here. I did not re-read the live OpenAI price page; the app's price table is dated 2026-12-01 |

Reported output tokens are taken as OpenAI reports them. As I understand its usage reporting they include reasoning tokens, so the measured rows are not doubled, while the assumed rows keep the doubling `docs/pricing.md` used. Confirm this against a real invoice line when the first one arrives.

## Cost per action

Dollars per action at gpt-5-mini prices.

| Action | `docs/pricing.md` assumed (tokens in / out, output doubled) | Cost assumed | Measured (tokens in / out per request) | Cost measured | Measured as a share of assumed |
|---|---|---:|---|---:|---:|
| Chat question | 8,000 / 600 | $0.0044 | 4,947 / 93 (79 requests) | **$0.0014** | 32% |
| Summary or explain (reading help) | 15,000 / 800 | $0.0070 | 10,456 / 512 (7 requests, four kinds of help) | **$0.0036** | 52% |
| Matrix paper | 15,000 / 500 | $0.0058 | 11,737 / 476 (6 papers) | **$0.0039** | 68% |
| Writing request | 1,500 / 500 | $0.0024 | not measured | owed | |
| Study set | 4,000 / 1,000 | $0.0050 | not measured | owed | |
| Agent run (find and collect) | 20,000 / 2,000 | $0.0130 | one burst of 4 requests: 9,364 / 1,712 in total; whether it was a complete run is not known | **$0.0058** | 44% |

Earlier runs did happen: the tracker (Stage D) records 14 matrix, 2 writing and 1 study request with the founder's own key on 2026-12-02 and 2026-12-03. Their token counts were not written down, and the log file now starts at the launch of 2026-12-03 at 11:32, so they cannot be recovered. Copy the "AI request" lines out of the log after each run you want counted.

Things that could make real use cost more than the evaluation shows:

- **Chat history.** The evaluation asks single questions. In the app a conversation also sends earlier turns, up to 4,000 bytes (about 1,000 tokens, about $0.0003 more per question).
- **Longer answers.** The average answer was 93 output tokens against a 600-token allowance. Real questions that want several claims will cost more.
- **Failed requests still cost.** One reading request returned an answer in the wrong form and was discarded; its tokens are in the figures above.

What this says, with its limits: where there is data, the real cost is half or less of the assumption (about a third for chat). The assumption looks conservative. But it is one run on six papers, the evaluation's questions were written to be short, and three actions have no data.

## A month of use

The usage mix is the one in `docs/pricing.md` (150 chat questions, 40 summaries, 30 matrix papers, 100 writing requests, 10 study sets, 10 agent runs for a "normal" month; light is half, heavy is double). Rupees at ₹94 per dollar, as in `docs/pricing.md`.

- **Assumed** is the `docs/pricing.md` figure. I recomputed it from the assumed column above and it gives ₹144 for a normal month, the same as the document.
- **Provisional** uses the measured rows for chat, reading help, matrix and the agent-run burst, and keeps the assumed figures for writing and study sets. About 42% of this month is still assumed or rests on one burst, so it is **not** a measured month.

| Use | Assumed | Provisional |
|---|---:|---:|
| Light (0.5×) | ₹72 | ₹39 |
| Normal (1×) | ₹144 | ₹77 |
| Heavy (2×) | ₹287 | ₹154 |

Against the plans in `docs/pricing.md`:

| Plan | Hosted cap (provider cost) | Light | Normal | Heavy |
|---|---:|---|---|---|
| AI Key (₹149) | none: the person pays OpenAI themselves | their own bill is the provisional figures above (₹39, ₹77, ₹154), not ours | same | same |
| AI Plus (₹449) | ₹180 | under the cap | under the cap | ₹154 is under the cap |
| AI Plus Student (₹299) | ₹120 | under the cap | ₹77 is under the cap | ₹154 is over the cap, so the cap binds |

The caps are not changed by anything measured here: the heavy figure still rests on assumed actions, and the cap exists to bound exactly this case.

## Recommendation

1. **Do not change `docs/pricing.md` on this evidence.** Everything measured comes in below the assumptions, so nothing found here makes the plans look too cheap. If the unmeasured actions come in the same way, a normal month for AI Plus would cost about ₹77 instead of ₹144 and the margin would improve by about ₹67; that is a reason to look again, not to lower a price or a cap today.
2. **Close the remaining gaps, then re-run the comparison:** writing help, a study set, a complete find-and-collect run, and hosted requests on staging (the founder's steps below). The report is meant to be repeated.
3. **The chat assumption (8,000 input tokens) is high** against 4,947 measured. The feature allows 32,000 bytes of input, which is the safe ceiling for the cap's worst-case reservation, so leave the limit alone; only the estimate in `docs/pricing.md` would change.
4. **None of the review triggers in `docs/pricing.md` is known to have fired.** I have not checked the live OpenAI price of the default model (the app's table was last read 2026-12-01) or the rupee rate (₹94 was set on 2026-11-23). The fourth trigger, cap use above 70% on average, cannot be measured with no paying users.

## Open

| What | Who | How |
|---|---|---|
| Real cost of a **writing request, a study set and a complete find-and-collect run** | Founder | In the app with your own key, run one of each on a real paper, then copy the new "AI request" lines before the next launch replaces the log: `Select-String -Path "$env:LOCALAPPDATA\in.notebarn.app\logs\Notebarn.log" -Pattern "AI request"`. Send me the feature, input and output token numbers (no text). |
| Real cost per action from **hosted** use | Founder | The staging ledger holds only 11 `sample` rows. Make hosted requests on staging with the real actions, then run: `pnpm --filter @notebarn/api exec wrangler d1 execute notebarn-staging --remote --command "SELECT feature, model, COUNT(*) AS n, SUM(input_tokens) AS tin, SUM(output_tokens) AS tout, SUM(cost_micro_usd) AS micro_usd FROM ai_usage_ledger GROUP BY feature, model"`. It lists no user ids or text. |
| **Review of this report and the pricing decision** | Founder | Read it, decide whether `docs/pricing.md` needs a change, and write the date and the decision below. |

Founder review: **reviewed 2026-12-03**, decision: **no change to plans, prices, caps or the model class**. Recorded by Claude from the founder's words, "price is fine" (the founder's words in the session on 2026-12-03, after the merge and the tag; recorded by Claude). Whether the report was read line by line was not asked. The three unmeasured actions and the hosted costs above are still open.
