> **ARCHIVED, NOT USED (2026-12-09).** Notebarn is open source and **nothing is paid** (`docs/adr/0010-open-source.md`). It runs no server for the app and has no accounts, plans or hosted AI. This document describes the Phase 5 retrospective on the accounts, billing and admin work, all of it removed. That code was removed in stage O1 and is recoverable from the tag `archive/hosted-api`. Kept as a record of the decisions; do not follow it as instructions. Moved from `docs/phase-5-retro.md`.

# Phase 5 retro: accounts and billing

> **Descoped on 2026-12-09 (`docs/adr/0010-open-source.md`):** nothing is paid, so this hosted part of Notebarn (accounts, billing, hosted AI, the admin panel or the API) is removed in stage O1 (see `docs/open-source-tracker.md`). Kept only as a historical record; do not build from it.

**Date:** 2026-11-30. **Status:** complete with deferrals. **Sources:** `docs/phase-5-tracker.md`, `tools/phase5-exit-check.md`, the bodies of archive PRs 63 to 83, `git log`, the founder's staging and desktop runs of 2026-11-28 to 2026-11-30 (read back by the agent from D1, `wrangler tail` and the Cloudflare queue and subscription listings), and a full re-run of the test suites on the wrap-up branch.

## Summary

Phase 5 started on 2026-11-22 with Stage A (API foundation, accounts, email) and was re-scoped on 2026-11-23 (ADR 0009 and ADR 0010): the app stays free and offline, AI is the only paid feature, and the online sync work was dropped. After that, Stage D (account data) merged on 2026-11-28, Stage E (billing) and Stage F (admin and operations) on 2026-11-29, and the wrap-up is this branch on 2026-11-30. About a week of calendar time after the re-scope, against "3 to 4 weeks remaining" on the roadmap.

| Measure | Result |
|---|---|
| Size since Stage A (`archive@51fc12c`) | 116 commits, archive PRs 63 to 83, 218 files, about 33,000 lines added and 1,750 removed (lockfiles and images excluded); 52 of those files are the Worker's source (+6,200 lines) |
| Server tables | five additive migrations (`0003` to `0007`); nothing dropped |
| Tracker rows | 235: 111 verified, 9 in progress, 5 not started (founder setup rows deferred to Phase 9 or the macOS release, each with an owner), 86 descoped, 12 moved to Phase 9, 12 done (founder setup rows) |
| Core unit tests | 280 passed in 20 files |
| API tests (Workers runtime and Node) | 572 passed in 43 files (390 after Stage E, 536 before the mail queues) |
| Rust tests | 347 passed, 0 failed, 2 ignored (46 test binaries) |
| Desktop browser suite, one worker | 308 passed, 3 failed, of 311 (18 minutes; the three are explained in `tools/phase5-exit-check.md`) |
| API browser suite (billing, account, admin) | 52 passed (3 minutes) |
| Defects found by the live checks | listed under "What broke" (items 2 to 6), each fixed on its own branch with a test or a documented fix |

**Do not read the speed as the project speed.** Building each stage took a day or less. What took the time was proving it against the real services (Razorpay, Cloudflare Access, Cloudflare Email Service, the real desktop app), because most of the defects only appeared there. As in Phases 3 and 4, what is open is what needs something the agent cannot do: a Mac, a payment method Razorpay accepts for plan changes, a production deployment, a real network capture, and CI (GitHub Actions could not start a job for the whole phase).

## Roadmap exit criteria and the outline criteria

| Criterion | State | Evidence |
|---|---|---|
| Webhook replays and out-of-order delivery leave one subscription, one entitlement and one receipt | **Verified** | `billing-webhook.test.ts` (every event three times, shuffled and reversed); live on staging, including the same-second case that broke once (archive PR 79). A resend of one live delivery was not possible: Razorpay's test dashboard has no Resend button |
| A lapsed plan leaves every local feature working | **Verified** | `ai-plan.spec.ts`; founder's real desktop run on 2026-11-29 (the exact wording was reported correct, not copied) |
| A captured entitlement token cannot be used on another device or after expiry | **Verified** by tests | `billing-token.test.ts` and the Rust token tests on shared fixtures. Not run by hand on a second machine (accepted) |
| Account deletion removes every row for that user and none for anyone else | **Verified** | `account-registry.test.ts`, `account-deletion.test.ts`; a real deletion from the desktop on staging (the user, sessions, sign-in methods and entitlement had 0 rows afterwards) |
| Admin actions each write exactly one audit event | **Verified** | `admin-actions.test.ts`, `admin-contracts.test.ts`; used behind real Cloudflare Access on 2026-11-29 |
| The restore drill succeeds and is timed | **Verified** | 9.1 seconds on staging, 2026-11-29, counts matched, 0 deleted and 0 created since the export |
| A signed-out app makes no request to our servers | **Verified by tests; a real network capture was not run** | `no-network.spec.ts`, `a_signed_out_app_makes_no_request` and the entitlement tests. See "Surprises" for the signed-in case |

## Zero known data-loss bugs

No data-loss bug is known to the agent at the wrap-up. The evidence, and its limits:

- Every server migration of this phase is additive (`additive-migration.test.ts`, 5.11-ACC-06); no column or table is dropped.
- Account deletion only touches that user's rows and can be repeated after a crash (5.9-ACC-01 and ACC-04), and deleting from the desktop left the local library intact (5.9-ACC-05, founder, real app).
- The server holds no library content. The library is on the computer, and a lapsed plan, a deleted account or a revoked device changes nothing in it.
- Daily D1 exports reach a private bucket, and one was restored into a scratch database in 9.1 seconds with the row counts matching.

Limits: all of this was exercised on **staging with test data**. Production was deployed on 2026-11-30 and has had one sign-up and one backup, no real customer data exists, and the one production backup restored (a drill of the nearly empty database, 9.7 seconds) held no real user rows. The restore script had four faults that only a real D1 export exposed; they were found by the drill before any real restore was needed. The Phase 4 limit that a deleted highlight, database or image has no Trash entry is unchanged. Nothing here proves the absence of a data-loss bug, only that none is known.

## What went well

- **Local first, then live.** Each stage was built and tested locally, then the founder ran it against the real service while the agent read D1 and the logs. That found what tests had not: the live runs found every defect in the list below. The rule "Built is not Verified" kept rows open until a dated run existed, and no row was marked Verified on a report that could not be checked.
- **Fail-closed by default.** The kill switch reads as off when its row is missing, billing refuses any key that is not `rzp_test_`, the desktop drops a token it cannot verify, and production has no Razorpay or signing secret on purpose. The one time a default surprised us (a token dropped silently) it failed safe: AI stayed off.
- **Small, single entry points.** `ReliableMailer` (idempotency, suppression, retry) made the mail queue a small change; `aiAllowed` is the only code that reads the kill switch; the drift check compares a documented table with `wrangler.jsonc` and the deployed Worker.
- **A scope decision made in a day.** Dropping online sync on 2026-11-23 removed the largest risk of the phase. The work is archived on tag `archive/phase-5-stage-c`, and `main` was reset to Stage A cleanly.
- **Costs stayed near zero.** UptimeRobot's free plan, Cloudflare Queues within the included allowance, R2 for small exports, and a spend alarm and a hard OpenAI limit ($5) set before any hosted AI exists.

## What broke

1. **The sync stages were built and then thrown away.** Stages B and C (sync protocol, hub, client) were built, load-tested and merged, then removed on 2026-11-23 when the product decision changed. Not a mistake in the work, but the largest single cost of the phase.
2. **The restore script failed four ways on a real D1 export** (archive PR 78): rows before the tables they need (`no such table`), rows before the rows they point to (`FOREIGN KEY constraint failed`), the Windows shell reading `<>` in a query as a redirect, and D1 rejecting `LIKE ... ESCAPE` and more than five terms in a compound `SELECT`. A local test first hid the second one by using a transaction, which defers foreign keys; D1 does not.
3. **The webhook ordering bug** (archive PR 79): `subscription.authenticated`, stamped in the same second as `activated`, arrived last and put an active subscription back to `created`; the plans page then read an older cancelled subscription and said "It will not renew" for a plan that renews. Razorpay stamps events in whole seconds, and an equal second was not treated as older.
4. **Student-page messages were invisible** (archive PR 80): messages sat at the top of the page, so a wrong code typed lower down looked like nothing happened (the founder pressed Verify four times), and a right code erased its own confirmation on reload.
5. **The desktop called a paid plan Free** (archive PR 81): with no token it could verify, the account screen said "AI is off on the Free plan" next to "Plan: AI Plus". The cause was a build without the staging public key, and the app swallows the failure by design.
6. **Razorpay would not do what the prompt assumed:** a cancellation cannot be undone (the "Keep my plan" button was removed), plan changes are refused for Indian cards, UPI and e-mandate, and the test dashboard has no Resend button. These stay as recorded gaps.
7. **GitHub Actions never ran.** An account billing problem blocked every job from the Phase 4 release onward. Every stage was checked locally instead (format, lint, typecheck, the unit suites and the browser suites); CI runs again about 2026-12-11.
8. **Process slips by the agent, found and corrected:** the founder was given two alternative commands in one block and ran both, which most likely overwrote the staging signing key with an empty value (recovered at once from the founder's key file, and the desktop then verified a token again); a "10 minute" estimate for the throwaway-machine checks was wrong and had to be withdrawn; a predicted count of student-code attempts (one, then two) was off because the page gave no feedback for the presses. The lesson is one path per instruction. The wrap-up also reported the six new Rust crates as free of advisories from a manual query; `cargo audit` later found one (`curve25519-dalek`, published the day before) and eight more in the Tauri and `reqwest` stack, all fixed by a lockfile update. The lesson is to run the real audit tool, not a substitute.

## Surprises

- **Razorpay and the same second.** A UPI purchase sent `authenticated`, `activated` and `charged` within one second, in any order. Ordering by Razorpay's whole-second time is not enough on its own.
- **Cloudflare Email Service** sends only to verified addresses on the Workers Free plan; sending to ordinary addresses needs Workers Paid. Its bounce events come through Queues, and the documentation hinted they might cover only verified destination addresses. Staging showed they do reach ordinary customers. The `wrangler queues subscription create` command refused event names that the dashboard accepted.
- **A signed-in app contacts our server.** At launch (after ten seconds), then daily, and when the Account screen opens, the desktop asks for a new entitlement token if it has none or it ends within a week. A signed-in person on the Free plan has no token, so it asks each time. Only the session and device are sent, never library content, but the criterion's wording "a free signed-in app makes no request" is not true. The signed-out app sends nothing.
- **A debug desktop build needs two build-time variables** (`NOTEBARN_API_BASE_URL` and `NOTEBARN_ENTITLEMENT_PUBLIC_KEYS`) to work against staging; without the second, a valid token is dropped silently.
- **No version was ever bumped.** Every `package.json`, `tauri.conf.json` and `Cargo.toml` was still 0.1.0 through the tags `v0.2.0` to `v0.5.0`; this branch bumps them to 0.6.0. Some Rust code hard-coded `"0.1.0"` (the backup file's `app_version`, two user-agent strings, the connector handshake); a follow-up branch (`chore/version-strings`) makes it read Cargo's version and adds a test that the version files agree.
- **The tracker itself drifted.** A stray `|` in a requirement corrupted one row so that it read Not started, and several founder rows still said Not started after the work was done. Both are fixed in this wrap-up.

## The hosted-AI cost model against `docs/pricing.md`

**There is no real hosted-AI traffic yet.** The usage ledger is written by the Phase 6 proxy, so no cost has been measured; the only ledger row ever written was a synthetic one used to test the spend alarm. Everything below compares the model with what Phase 5 built, not with real usage.

What was built matches the model: the prices, caps (₹180 for AI Plus, ₹120 for AI Plus Student), the Razorpay fee (3.53 %), the infrastructure estimate (₹6 per paying user a month) and the ₹95 per dollar buffer are in code (`plans.ts`, `ops/spend-alarm.ts`) and a test ties `plans.ts` to `docs/pricing.md`. Monthly margins in `docs/pricing.md` stand (AI Plus ₹247 at the cap, Student ₹162, AI Key ₹138).

Annual plans were not in the margin table. With the same constants, an annual payment is charged the fee once and loses two months of revenue, while the cap stays monthly:

| Plan (annual) | Revenue a month | After fee and ₹6 | After a fully used cap | Share of revenue kept at the cap |
|---|---:|---:|---:|---:|
| AI Key ₹1,490 | ₹124 | ₹114 | ₹114 (no hosted cost) | 92 % |
| AI Plus ₹4,490 | ₹374 | ₹355 | ₹175 | 47 % |
| AI Plus Student ₹2,990 | ₹249 | ₹234 | ₹114 | 46 % |

So an annual AI Plus subscriber at the cap leaves about ₹72 a month less than a monthly one. Worth deciding in Phase 6 whether the annual cap should stay the same.

Three things the model did not say:

- **The OpenAI hard limit is $5 a month**, which is about 2.6 users at a ₹180 cap (₹180 is about $1.90 at ₹95 per dollar). It is the safe number today and must be raised before the first paying hosted customers, with our alarm limit kept below it (the order is in `docs/ops.md`).
- **The spend alarm only emails.** It cannot stop a call; the atomic reservation in the Phase 6 proxy and the kill switch do that, and only if the proxy calls `aiAllowed` on every request.
- **New fixed costs this phase:** none beyond the plan already in the model (Workers Paid, about $5). Cloudflare Queues, UptimeRobot (free plan) and the R2 bucket for exports cost nothing at this size; Email Service sending is billed after 3,000 emails a month ($0.35 per thousand), which a few hundred customers will not reach.

Inputs still marked "verify" in `docs/pricing.md` stay open: the exchange rate (₹94 in the model, ₹95 in code), the live model prices, the 3.53 % fee on a real Razorpay settlement, and the ₹6 per user, which should be measured after the first real month.

## Re-estimate, based on this phase

The roadmap gave Phase 5 "3 to 4 weeks remaining" at the re-scope on 2026-11-23 and it took seven days. The build was a small part of that: Stages E and F were built in two days, and the rest was founder-run checks against real services, the defects they found and their fixes. Phases 3 and 4 showed the same, with building taking days against weeks of estimate.

| Phase | Before | Now | Basis |
|---|---|---|---|
| 6 AI | 8 to 10 weeks | **5 to 7 weeks** | Building the provider interface, proxy and features is fast. What costs calendar time is what only the founder and real services can show: an evaluation set and live OpenAI runs for groundedness and refusals, real cost measurements against the cap, a network capture proving own-key traffic never reaches our servers, and macOS measurements (no Mac yet). the defects of this phase (items 2 to 6 under "What broke") all came from live runs, so plan for that cycle |
| 7 Integrity and discovery | 6 to 8 weeks | **4 to 6 weeks** | Mostly buildable without the founder, against public scholarly services; the labelled citation set for precision and recall and the services' rate limits and terms are the unknowns |

Phases 8 and 9 are not re-estimated here. These are estimates of calendar time on the assumption that the founder can run a check within a day or two of being asked.

## Top three risks for Phase 6 (AI)

1. **Hosted spend outrunning revenue or the OpenAI limit.** The proxy must reserve the worst-case cost with one atomic update and settle to the real cost, call `aiAllowed` on every request (add a contract test that the proxy does, as `admin-contracts.test.ts` does for the table), and survive a price or model change (the price table has a 30-day staleness alert). The OpenAI limit is $5 and must be raised, with the alarm kept below it, before paying customers. The alarm itself only sends an email.
2. **Content leaving the computer, and prompt injection through PDFs.** The consent preview, the per-workspace switch and the per-document "no AI" flag have to block the request before anything leaves (AGENTS rule 8), and a PDF is untrusted text that will be fed to a model. The exit criterion "own-key traffic never touches our servers" needs a recorded network capture. Phase 5 did not run one on the real app, so the method has to be set up first, on Windows and, when there is one, a Mac.
3. **Proving the answers are trustworthy with the capacity we have.** Grounded, cited answers and honest refusals cannot be shown by unit tests; they need a labelled evaluation set, live runs and the founder's time, on a machine setup with no CI until about 2026-12-11 and no Mac. Phase 5's live checks found defects that every local test had missed, so Phase 6 should reserve the same loop (build, founder runs, agent reads, fix) in the plan, per feature.

## Before Phase 6 starts

- The founder merges the wrap-up PR and says "tag it": the tag `v0.6.0-accounts` is then pushed and the GitHub release created if `gh` is available.
- Raise the OpenAI limit when the first paying customers are near, and keep the alarm below it (`docs/ops.md`).
- Decide whether free signed-in apps should contact our server at launch and daily (recommended: accept, it is first-party and sends no content), or skip the request when the last known plan was Free.
- Run `cargo audit` at every dependency review (it is installed now); run a real network capture of the signed-out app on Windows (method in `tools/phase5-exit-check.md`).
- Production was deployed on 2026-11-30 (checklist in `docs/ops.md`). The production uptime test alert arrived and the live drift check passed.
- CI runs again about 2026-12-11: run it on a branch and fix what it finds.
- Rows that stay open, each with an owner, are in `docs/phase-5-tracker.md`; the short list is at the end of `tools/phase5-exit-check.md`.
