> **ARCHIVED, NOT USED (2026-12-09).** Notebarn is open source and **nothing is paid** (`docs/adr/0010-open-source.md`). There are no plans, prices, hosted AI, caps or billing, so this document describes a product that will not be built. AI is bring-your-own-key only: the user pays OpenAI directly, and Notebarn sets no price. The file is kept as a record of the hosted-AI cost model and the decision it supported (`docs/decisions/0010-free-offline-app-ai-only-paid.md`, superseded). Its numbers must not be quoted as current, and no code should read from it. Moved from `docs/pricing.md`.

# Pricing and AI cost cap

Written 2026-11-23. Everything here is a model, not a promise: re-check every input marked **verify** on the day you build the billing and the proxy. This is not tax or legal advice; confirm GST with a chartered accountant.

## Decision this document supports

- The app is **free and fully offline**. No account is needed to use it.
- **AI is the only paid feature.** Free users get no AI at all (no hosted allowance, no own-key use).
- A paid AI plan unlocks the AI features, run either on **your own OpenAI key** or on **Notebarn's hosted AI** with a **hard monthly cap**.
- No sync, no cloud storage, no teams.

## Inputs

| Input | Value used | Source and date | Verify |
|---|---|---|---|
| USD to INR | ₹94 per $ | Rupee closed about 93.9 to 94.2 per $ in the week of 2026-11-09 to 2026-11-13 | Yes, it moves; keep a 5 to 10 % buffer |
| OpenAI gpt-5-mini class | $0.25 in / $2.00 out per 1M tokens | OpenAI pricing page and third-party trackers, Sep to Nov 2026. Listings disagree (batch and flex tiers are cheaper, newer model names exist) | Yes, read the live page |
| OpenAI gpt-5.4-mini class | $0.75 in / $4.50 out per 1M tokens | OpenAI pricing page and third-party trackers, Sep to Nov 2026. Listings disagree (batch and flex tiers are cheaper, newer model names exist) | Yes, read the live page |
| OpenAI gpt-5.4 class | $2.50 in / $15.00 out per 1M tokens | OpenAI pricing page and third-party trackers, Sep to Nov 2026. Listings disagree (batch and flex tiers are cheaper, newer model names exist) | Yes, read the live page |
| OpenAI embeddings | Not used for hosted AI: embeddings run locally (ONNX) | Phase 6 design | n/a |
| Razorpay Subscriptions | 2 % gateway + 0.99 % subscription fee, plus 18 % GST on the fee = **3.53 %** of the price | Razorpay pricing pages. One page says 0.9 %, others 0.99 % | Yes |
| Per-user infrastructure and email | ₹6 per paying user per month | Estimate | Re-measure after the first month |
| Reasoning tokens | Billed as output; model assumes output doubles | OpenAI docs | Yes |
| GST | **Not registered at launch**: prices are what the user pays. If you register later, 18 % comes out of the price | Founder decision: GST invoices later | Ask a CA about the registration threshold before you cross it |

## What a month of AI use costs

An active researcher in one month (tokens before the reasoning multiplier):

| Activity | Count | Input tokens each | Output tokens each |
|---|---:|---:|---:|
| Grounded chat questions | 150 | 8,000 | 600 |
| Paper summaries / explain | 40 | 15,000 | 800 |
| Literature-matrix papers | 30 | 15,000 | 500 |
| Writing help | 100 | 1,500 | 500 |
| Study sets (flashcards, quizzes) | 10 | 4,000 | 1,000 |
| Find-and-collect agent runs | 10 | 20,000 | 2,000 |
| **Total** | | **2.64M in** | **0.217M out** |

Provider cost of that month by model (output doubled for reasoning):

| Model class | Light user (0.5×) | Normal (1×) | Heavy (2×) |
|---|---:|---:|---:|
| gpt-5-mini class | ₹72 | ₹144 | ₹287 |
| gpt-5.4-mini class | ₹185 | ₹370 | ₹739 |
| gpt-5.4 class | ₹616 | ₹1,232 | ₹2,465 |

**Conclusion: the default hosted model must be the small, cheap class.** A full-size model costs ₹1,200 or more for a normal month, which no plan in this range can carry. Use the bigger model only as an explicit, separately metered option, or not at all at launch.

## Plans

| Plan | Monthly | Annual (2 months free) | What it includes | Hosted cap (provider cost) |
|---|---:|---:|---|---:|
| Free | ₹0 | | Everything local: library, reader, editor, databases, canvas, local search, local semantic search, integrity checks that need no AI, writing and exports | none, **no AI** |
| **AI Key** | ₹149 | ₹1,490 | All AI features using **your own OpenAI key** (key stays on your computer; calls go from your computer to OpenAI) | none |
| **AI Plus** | ₹449 | ₹4,490 | Everything in AI Key, plus Notebarn's hosted AI (no key needed) up to the monthly cap | ₹180 |
| **AI Plus Student** | ₹299 | ₹2,990 | Same as AI Plus for verified students | ₹120 |

AI Plus also includes AI Key's own-key mode, so a person who reaches the cap can switch to their own key instead of being stuck. That is the answer to "what happens at the cap".

## Margin per paying user per month (price you receive, after Razorpay and infra)

| Plan | Usage | Provider cost | Net, GST not registered | Net, GST registered |
|---|---|---:|---:|---:|
| AI Key | any | ₹0 | ₹138 | ₹115 |
| AI Plus | light | ₹72 | ₹355 | ₹287 |
| AI Plus | normal | ₹144 | ₹284 | ₹215 |
| AI Plus | heavy (capped) | ₹180 | ₹247 | ₹179 |
| AI Plus Student | light | ₹72 | ₹211 | ₹165 |
| AI Plus Student | normal | ₹120 | ₹162 | ₹117 |
| AI Plus Student | heavy (capped) | ₹120 | ₹162 | ₹117 |

Worst case after GST registration: AI Plus keeps ₹179 of ₹381 ex-GST revenue (47 %), AI Student keeps ₹117 of ₹253 (46 %). That is with every heavy user pinned at the cap, so it is the floor, not the average.

## Fixed costs and break-even

| Item | ₹ per month |
|---|---:|
| Cloudflare Workers Paid ($5) | ₹470 |
| Apple Developer Program ($99 a year) | ₹776 |
| Windows code-signing certificate (about $300 a year, range $150 to $500) | ₹2,350 |
| Domain, email, misc | ₹150 |
| **Total** | **₹3,746** |

At a typical net of ₹215 per AI Plus user (normal use, GST registered) you need about **18 AI Plus subscribers** to cover fixed costs, or about **33 AI Key subscribers**. Your own time is not costed here.

Windows signing: Microsoft's Azure Artifact Signing is open to organisations in the US, Canada, EU and UK, and to individuals only in the US and Canada, so from India you will probably buy a certificate from a CA. Many CAs sell code-signing certificates to registered organisations only; check whether yours issues to individuals. **Verify before you plan the Windows launch.**

## How the hard cap works (implementation rules for Phase 6)

1. The cap is stored as **provider cost in micro-dollars**, converted from rupees with a fixed rate in config (use ₹95 per $ to keep a buffer). Users see a percentage and "resets on <date>", never raw tokens.
2. Before each hosted call the Worker **reserves** the worst-case cost (input tokens plus the feature's max output tokens times the output price) with one atomic conditional update in D1. If the reservation does not fit under the cap, the call is refused with a clear message and the offer to use their own key. After the call it **settles** to the real cost and releases the difference. Failed calls refund the reservation.
3. Every feature has a **max output token limit** and low reasoning effort; chat context has a token budget. Per-minute and per-day request limits sit on top of the cap.
4. The **price table** (model to input and output price) is data, not code. A scheduled check compares it with a manual review date and alerts when it is older than 30 days.
5. **Set a hard monthly spend limit in the OpenAI dashboard too**, so a bug in your metering cannot create an unbounded bill. This is a founder step (F-19).
6. A global **kill switch** and a per-user block live in the admin page (Phase 5, prompt 5.13).
7. Prompts and answers are never stored by the Worker; the ledger keeps user id, feature, model, tokens, cost, time.

## Review triggers

Re-run this document when: OpenAI changes the price of the default model by more than 20 %; the rupee moves more than 5 % from ₹94; average cap use across paying users exceeds 70 %; or support requests about the cap become frequent.

## Review of 2026-12-03 (Phase 6 wrap-up)

Written by the agent in the Phase 6 wrap-up, from `docs/ai-cost-report.md` and `docs/ai-evals.md`. It changes no number above. The figures marked "projected" are my arithmetic on the cost report's per-action costs, not measurements.

### Decision

**No change to plans, prices, hosted caps or the default model class.** Recorded 2026-12-03 as the agent's recommendation in the wrap-up the founder asked for, then confirmed by the founder. **Confirmed by the founder on 2026-12-03:** "price is fine" (the founder's words in the session on 2026-12-03, after the merge and the tag; recorded by Claude). The dated entry is the "Founder review" line at the end of `docs/ai-cost-report.md`.

Why: everything measured so far costs less than this document assumed, so nothing found makes a plan look too cheap; and the margin floor is set by the caps, not by usage, so a better-than-assumed month does not justify lowering a cap or a price on one run of six papers. Why not lower anything: three of six actions are unmeasured, no hosted request of a real action has been measured, and there are no paying users.

### Real cost per action (own key, `gpt-5-mini-2025-08-07`, 2026-12-03)

| Action | Assumed above | Measured | Basis |
|---|---:|---:|---|
| Chat question | $0.0044 | $0.0014 | 79 requests, real evaluation |
| Summary or explain | $0.0070 | $0.0036 | 7 requests |
| Matrix paper | $0.0058 | $0.0039 | 6 papers |
| Agent run | $0.0130 | $0.0058 | one burst of 4 requests; not known to be a complete run |
| Writing request | $0.0024 | not measured | owed by the founder |
| Study set | $0.0050 | not measured | owed by the founder |

Hosted per-action cost: **none measured** (the staging ledger holds 11 `sample` rows). Reported output tokens are assumed to include reasoning tokens (not confirmed against an invoice line).

### Cap utilisation

No person has used a hosted cap: there are no paying users and the staging ledger has test rows only, so the trigger "average cap use above 70 %" **cannot be measured yet**. Projected from the normal, light and heavy months above, with caps converted at ₹95 per dollar as in code (AI Plus $1.895, Student $1.263) and costs at ₹94:

| Month | Assumed cost | Cap used, AI Plus | Cap used, Student | Provisional cost (measured where there is data) | Cap used, AI Plus | Cap used, Student |
|---|---:|---:|---:|---:|---:|---:|
| Light | ₹72 | 40 % | 61 % | ₹39 | 22 % | 32 % |
| Normal | ₹144 | 81 % | 121 % (cap binds) | ₹77 | 43 % | 65 % |
| Heavy | ₹288 | 162 % (cap binds) | 243 % (cap binds) | ₹154 | 86 % | 130 % (cap binds) |

About 35 % of the provisional month is still an assumption (writing and study) and 7 % rests on one agent burst. Read: on the old assumptions a normal AI Plus month already sat above the 70 % trigger; on the measured costs it sits at about 43 %. The heavy Student month still reaches the cap, which is what the cap is for.

### Margins with the provisional cost

Same formula as the margin table above (3.53 % Razorpay fee, ₹6 infrastructure, GST not registered), provider cost never above the cap:

| Plan | Light | Normal | Heavy |
|---|---:|---:|---:|
| AI Plus | ₹388 | ₹350 | ₹273 |
| AI Plus Student | ₹243 | ₹205 | ₹162 (cap) |
| AI Key | ₹138 | ₹138 | ₹138 |

The floors in the margin table (AI Plus ₹247 at the cap, Student ₹162, AI Key ₹138) are unchanged, because they assume every heavy user is pinned at the cap.

### Review triggers

| Trigger | State on 2026-12-03 |
|---|---|
| Price of the default model moves more than 20 % | **Not fired.** OpenAI's model page for GPT-5 mini lists $0.25 in and $2.00 out per 1M tokens (read through a web search result on 2026-12-03, not the live pricing page); the app's price table was read on 2026-12-01 and goes stale on 2026-12-31 |
| Rupee moves more than 5 % from ₹94 | **Not verified.** I found no rate dated December 2026. Dated sources: about ₹94.7 on 2026-05-21 (BankBazaar) and about ₹96.5 on 2026-07-20 (Policybazaar), which is about 2.7 % above ₹94 and inside the trigger. Undated converter pages disagreed (₹84.6 to ₹95.3) and were not used. The founder should read a live rate |
| Average cap use above 70 % | **Cannot be measured** (no paying users). Projected 43 % for a normal AI Plus month |
| Support requests about the cap become frequent | **No data** |

### Inputs still marked "verify"

The exchange rate (above), the 3.53 % fee on a real Razorpay settlement, the ₹6 per user infrastructure estimate (measure after the first real month), and the live OpenAI page itself. Still owed from the founder: one writing request, one study set and one complete find-and-collect run, and hosted requests on staging, then re-run `docs/ai-cost-report.md`.

## Provider data terms (checked 2026-11-23)

Read on OpenAI's API data controls page: API data is not used for training by default; requests may be kept up to 30 days for abuse monitoring; zero data retention needs OpenAI's approval. The landing FAQ says this. Re-check before launch and list OpenAI as a subprocessor in the privacy policy (Phase 9).

## Things to decide that this model cannot decide for you

- Whether to charge for the own-key mode at all. You chose yes. The risk is that people compare ₹149 a month with using the same key in a free tool, so the price has to feel small and the grounded, cited features have to be clearly better.
- Whether the student discount needs proof beyond an academic email.
- Whether to add a pay-as-you-go top-up after the cap (not built at launch).
