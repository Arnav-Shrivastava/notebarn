# Phase 6 retro: AI

> **Partly superseded on 2026-12-09 (`docs/adr/0010-open-source.md`):** hosted AI, plans, the entitlement token, caps, the meter and prices described here are removed in stage O1. AI is bring-your-own-key only. Parts about own-key AI, local embeddings, consent and safety still apply.

**Date:** 2026-12-03. **Status:** complete with deferrals. **Sources:** `docs/phase-6-tracker.md`, `docs/ai-evals.md`, `docs/archive/ai-cost-report.md`, `docs/pricing.md`, `git log`, the bodies of the pull requests, the founder's real-app and staging runs of 2026-12-01 to 2026-12-03 as recorded in the tracker, and a read-back of the GitHub Actions runs with `gh`. **Not done for this retro:** a full re-run of the test suites on the final commit (CI on the last Stage F commit passed; after the follow-up commit the version test, the API node tests, the concurrency test and the Rust library tests were run). `cargo audit`, `pnpm audit`, the licence review and the 0.7.0 bump were done in a follow-up commit on the same branch (see "Dependency and advisory review").

## Summary

Phase 6 was reconciled on 2026-11-30 (25 proposals decided by the founder the same day) and its six stages merged between 2026-12-01 and 2026-12-03: A (AI settings, plan gate, consent, hosted proxy), B (local embeddings, search by meaning, the background worker), C (real OCR, grounded chat, reading help), D (literature-review matrix, writing help, study tools), E (find-and-collect agent, safety) and F (evaluation harness and cost report). About three and a half calendar days from the reconcile to the last merge, against "5 to 7 weeks" on the roadmap. The free app is unchanged: it contains no generative AI, and the AI features work only with a valid signed plan token and the person's consent.

| Measure | Result |
|---|---|
| Calendar time | 2026-11-30 (reconcile merged 16:23) to 2026-12-03 (Stage F merged 23:09) |
| Pull requests | 6 stage PRs, 3 fix PRs found by the live runs, 7 preparation PRs (pull requests: reconcile, `setting` table, PDF import, PDF text layer, Semantic Scholar removal, founder checks, staging accounts) |
| Size | 306 files changed, +64,904 and −992 lines since `2711356` (main before the reconcile; lockfiles and screenshots excluded; documents and tests included). 105 commits on main since 2026-11-30 |
| Data model | desktop migrations 17 to 21 (five, all additive), D1 migration `0008_ai_proxy` (additive) |
| Tracker rows | 152: **139 Verified, 12 In progress, 1 Not started, 0 Descoped** (`docs/phase-6-tracker.md`, "Totals at the wrap-up") |
| Real-model evaluation | one run, 2026-12-03, `gpt-5-mini-2025-08-07`, own key: 102 requests, $0.1649 of a $1 budget, 56 answerable and 29 unanswerable questions on six openly licensed papers |
| Platforms | Windows 11 only. Nothing was run on macOS (F-12, deferred by the founder) |

**Do not read the speed as the project speed.** As in Phases 3 to 5, building was a day or less per stage. What took the time, and what is still open, is what only a person, a real model or a real service can show: the founder's real-app runs, hosted-mode runs on staging, the 1,000-PDF run, the founder's own judgement of the answers, and a Mac.

## Exit criteria

The roadmap's exit criteria and the outline's acceptance criteria, each with its state.

| Criterion | State | Evidence and limit |
|---|---|---|
| Every answer shows page-level sources | **Verified** by tests and the founder's real-app runs, with one record gap | 6.4-ACC-01 and 6.5-ACC-01: every rendered claim has a chip that opens the paper at its page; the founder ran five questions with a real model on 2026-12-02 and reported it worked. **Gap:** the model and mode of that run were never written down, so 6.4-ACC-01 stays In progress. Real evaluation: 65 of 87 claims cite a page the labelled set marks as holding the answer (74.7 %) |
| Unsupported questions are declined with "not supported by your sources" | **Verified** | 6.4-ACC-02 (weak retrieval sends nothing) and the real evaluation: 28 of 29 unanswerable questions declined, all 6 off-topic ones by the search before any request. One topical-but-absent question (pp-u01, about the Sycamore chip) was answered, with a different chip that the paper names |
| Own-key traffic never touches our servers | **Verified on the Stage A build; not repeated on the final build** | 6.1-ACC-07: TCPView on `notebarn.exe` plus `wrangler tail` on staging, founder, 2026-12-01, Windows 11. The own-key question and the key test went only to an `api.openai.com` address; nothing reached our Worker. Later features use the same provider and a structure test forbids any other HTTP client in `src/ai`. Open: 6.11-ACC-02, a short capture on the final build. macOS not run |
| No double-spend or overspend under concurrent requests | **Verified** | `ai-concurrency.test.ts` (50 parallel reservations against a cap that fits 12, and 18 parallel calls through the route; local D1, fake OpenAI, 2026-12-01). **The D1 approach passed, so no Durable Object counter exists.** Founder run on staging: about 10 real hosted calls until the cap notice. Limit: not load-tested against real D1 at higher concurrency |
| Reaching the cap shows the one-click switch to own-key mode | **Verified** | 6.2-ACC-02, founder, staging, 2026-12-01: "Use my own key" switched the workspace |
| An expired entitlement turns AI off and leaves everything else working | **Verified** | 6.1-ACC-03, founder, 2026-12-01, own PC (clock moved 45 days ahead; no spare machine). It exposed a recovery bug, fixed afterwards and tested with a mock clock only |
| Eval scores and real cost per action recorded and reviewed | **Verified, with gaps** | Scores recorded; the questions reviewed by the founder and the groundedness judgements approved (2026-12-03); the pricing decision confirmed by the founder (2026-12-03, 6.10-ACC-04); four of six actions have a measured cost. **Open:** the founder's own groundedness verdicts (6.10-REQ-04), writing, study and a complete find-and-collect run, and any hosted cost |

## No known data-loss bugs

None is known to the agent at the wrap-up. Evidence: desktop migrations 17 to 21 contain only `CREATE TABLE IF NOT EXISTS` and `CREATE INDEX IF NOT EXISTS` (read 2026-12-03; the only `DROP` text is a comment giving the way back in `docs/db-schema.md`); the migration runner makes a backup before applying one; D1 `0008` adds one table and two columns and drops nothing. The new tables hold conversations, AI choices, study decks and run history, not library content. The derived search index (`index/embeddings.sqlite`) is rebuilt if missing and held in full backups.

Limits: the evidence is the migration text and the Phase 1 to 5 backup tests, not a restore of a Phase 6 backup on a clean machine; everything ran on one Windows computer; and two small things are open that are not data loss but sit near it: unexplained `NotFound { entity: "reference" }` errors in the app log on 2026-12-03 (05:35 and 05:44, one with an empty id, never traced), and a startup warning "Could not queue text extraction for existing PDFs: FOREIGN KEY constraint failed". Nothing here proves there is no data-loss bug, only that none is known.

## What went well

- **One gate for every AI request.** The gateway (`src/ai/gateway.rs`) is the only code allowed to reach a provider, and `tests/ai_structure_tests.rs` fails if an endpoint, provider type or HTTP client appears outside `src/ai`, or if a command is not in the feature registry. That made AGENTS rules 7 and 8 testable: one test per block (app switch, each off reason, workspace switch, "no AI" flag, no consent) shows zero requests, and `a_source_marked_no_ai_stops_every_feature_before_anything_is_sent` fails if a feature is added without a row.
- **The cap held under pressure, with the plain design.** One conditional D1 update per reservation passed the concurrency test, so the Durable Object fallback was never needed.
- **Decide first, then build.** All 25 proposals were answered on 2026-11-30, before code. The costly questions (bundle the embedding model, no Semantic Scholar, own-key mode free of our servers, no streaming) were settled in a day and none was reopened.
- **Mock first, then a real model, with a dollar stop.** The evaluation harness drives the app's real retrieval, preview and gateway; `the_budget_stops_a_real_run_before_the_next_request` proves the stop against a stand-in. The first real run cost $0.16.
- **The labelled set checks itself.** `the_labelled_set_matches_the_papers` finds every gold page's evidence phrase and every "absent" word in the text the app extracts, so a typo in a label fails a test instead of moving a metric.
- **Honest statuses.** "Built is not Verified" kept 14 rows open instead of rounding up. Phase 6's tracker names, for every open row, what is missing and who owns it.
- **Real use found real defects early.** Founder runs against staging found the matrix prompt bug and the clock recovery bug within a day of each stage.

## What broke

1. **The matrix filled nothing with a real model** (Stage D, fixed in `2904288`). The prompt said to name a column "in square brackets", the real model wrote `[c1]`, the check wanted `c1`, so every cell read "The AI left this column out". The mock passed every test. Lesson: a mock proves wiring, not model behaviour; a real model must run before an AI row is called done.
2. **A clock set forward and corrected kept AI off**: the newest time seen lives in the shared OS keychain and only moved forward. Found by the expired-token run on the founder's own PC.
3. **Defects that were already in the app and that Phase 6 forced into the open.** The background job queue existed but nothing ran it, so PDF text was never searchable; "Rebuild Index" emptied the searchable text of every page; OCR stored invented placeholder text when Tesseract was missing; "Add to library" failed with "Do not know how to serialize a BigInt" and left empty items; the PDF text layer drew blue lines down the left of the page; searching a hyphenated word errored; metadata settings never saved (a missing table); the import dialog used two undefined CSS variables. Each was fixed on its own branch.
4. **A licence problem in the app already shipped.** Semantic Scholar's API licence allows only non-commercial research use, and the desktop already asked it during metadata lookups by default. Found in the reconcile (F-26) and removed. Side effect: an arXiv or PubMed lookup no longer picks up a preprint's journal details by itself.
5. **The evaluation showed weaknesses the plain proxy hid.** The "claim words are in the cited passage" figure was 100 % (87 of 87), yet the sample of 30 claims had 3 only partly supported and 1 not supported (a claim cited Wilson et al. page 6, which holds acknowledgements and references). Citation accuracy was 74.7 % against an aim of 80 %. Only 3 of 8 matrix quotes could be found on the page text, against 8 of 8 with the mock; the text layer is lossy (`lopdf` drops ligature glyphs) and is not fixed. 8.9 % of answerable questions were declined, 4 of 5 because the search never found the right page. One reading task failed (ms-r04).
6. **The groundedness judgement is weaker than the plan.** The plan has the founder judge a sample. Claude judged the 30 claims against the full cited pages and the founder reviewed and approved the result without giving verdicts of their own, so no agreement figure exists (6.10-REQ-04 is open). A model judging a model is the weak point of the whole evaluation.
7. **Founder-run evidence was thin.** Several rows say the founder "reported it worked" and the numbers were not written down: the clock-test wording, the meter percentages, the phrase found in the scan, the reference counts, the model and mode of the five-question chat run. The app log of 2026-12-02 was replaced on the next launch, so the model and mode of that run cannot be recovered.
8. **The wrap-up prompt left out part of the plan's own 6.11.** The plan has an exit-check document, `cargo audit` and `pnpm audit`, a version bump to 0.7.0 and an alpha-guide update. The wrap-up prompt of 2026-12-03 had none of them, so they were listed as open and then done in a follow-up commit on the same branch, at the founder's request (see "Dependency and advisory review"). Phase 5's lesson was to run the real audit tool, not a substitute; this time it was run, and it found two development-tool issues (`cross-spawn`, `ws`) that a Phase 6 retro without it would have missed.
9. **A placeholder was flagged as a secret.** GitGuardian flagged a fake key in `ai/safety/refusal.rs`. It is a test marker; the incident can only be dismissed by the founder in the GitGuardian dashboard. History was not rewritten.

## Surprises

- **GitHub Actions came back early.** Phase 5 expected it about 2026-12-11; CI ran green by 2026-12-02, and the new `AI evaluation` workflow ran on a pull request (success). That closed the two CI rows.
- **The model's questions cost less than assumed, and its answers are short.** A chat answer averaged 93 output tokens against a 600-token allowance, and cost $0.0014 against $0.0044 assumed. See the pricing review below.
- **Declining works; retrieval is the limit.** The model declined 22 of 23 questions close to the papers whose answer is not in them; the false declines of answerable questions came from the search not finding or not sending the page.
- **Real OpenAlex access is a pricing plan, not just an API.** Without a key it allows $0.10 a day per IP address; a lookup by DOI is free and a search costs $1 per 1,000 (page read 2026-11-30, updated 2026-11-29). The find-and-collect agent and "what this paper cites that I don't have" run inside that.
- **The first AI action had to be a development aid.** `run_ai_sample` exists only in development builds so the gateway could be exercised before any feature existed.
- **The 1,000-PDF run is long.** Extrapolated at 4 to 6 hours of background time at the default limit; the founder deferred it to the end of the phase and it has not been run.
- **The version was nearly missed again.** Every version file said 0.6.0 and the installer is `Notebarn_0.6.0_x64-setup.exe`; the wrap-up prompt had no bump, and it was done in the follow-up commit (all manifests 0.7.0). No installer has been rebuilt for 0.7.0.

## Pricing review against `docs/pricing.md`

The full review, with tables and the review triggers, is in `docs/pricing.md`, "Review of 2026-12-03". Summary:

- **Real cost per action** (own key, `gpt-5-mini-2025-08-07`, one run on six papers): chat $0.0014 against $0.0044 assumed; reading help $0.0036 against $0.0070; matrix paper $0.0039 against $0.0058; one find-and-collect burst $0.0058 against $0.0130 (not known to be a complete run). **Not measured:** a writing request, a study set, a complete agent run, and every hosted request (the staging ledger holds 11 `sample` rows).
- **Cap utilisation.** No one has used a hosted cap, so "average cap use above 70 %" cannot be measured. Projected: a normal AI Plus month is about 43 % of the cap on the provisional costs (₹77 of a ₹180 cap) against 81 % on the old assumptions; a heavy month is 86 % against 162 %; a heavy Student month still reaches its cap. About 35 % of the provisional month is still an assumption.
- **Margins** with the provisional cost: AI Plus ₹388, ₹350 and ₹273 (light, normal, heavy), Student ₹243, ₹205 and ₹162 (the cap binds), AI Key ₹138. The documented floors (₹247, ₹162, ₹138) are cap-bound and unchanged.
- **Triggers:** the model price shows $0.25 and $2.00 (OpenAI's model page, read through a search result on 2026-12-03, not the live pricing page); the rupee is **not verified** (no December 2026 rate found; the latest dated sources, about ₹94.7 in May and ₹96.5 in July, are within 5 % of ₹94).

**Decision recorded 2026-12-03: the plan prices (AI Key ₹149, AI Plus ₹449, AI Plus Student ₹299), the hosted caps (₹180, ₹120) and the default model class (gpt-5-mini) still hold. No change.** This was the agent's recommendation, made in the wrap-up the founder asked for, and **the founder confirmed it on 2026-12-03 ("price is fine")**. The measured costs are all below the assumptions, so nothing found makes a plan look too cheap, but one run on six papers, three unmeasured actions and no paying users is not enough to lower anything. The dated entry is the "Founder review" line in `docs/archive/ai-cost-report.md` (6.10-ACC-04).

## Re-estimate, based on this phase

Phase 6 took about three and a half days to build and check against "5 to 7 weeks". The pattern of Phases 3 to 5 held: building is days; calendar time is whatever needs the founder, a real service or a machine we do not have. For Phase 6 that is still unfinished: the owed rows above, the 1,000-PDF run and macOS. Allowing about a week to close them, and assuming the founder can run a check within a day or two of being asked:

| Phase | Before | Now | Basis |
|---|---|---|---|
| 7 Integrity and discovery | 4 to 6 weeks | **2 to 4 weeks** | Mostly buildable without the founder, against public scholarly services the agent can call itself. The unknowns are the services' real rate limits and terms (measured only live), and a labelled citation set for precision and recall, which needs a person to judge. Systematic-review mode stays the first thing to move to v1.1 |
| 8 Writing and citations | 10 to 14 weeks | **8 to 12 weeks** | The citation engine, editor and exports are build work and will be fast. Not fast: a 60-page thesis with 300 references checked by eye in Word and LaTeX, the Tectonic sidecar, spike S6, and Microsoft and Google review queues if the add-ins go ahead |

Phase 9 (8 to 10 weeks) is not re-estimated: signing certificates, Razorpay KYC, legal review and the release-candidate soak do not run at coding speed. The remaining total (Phases 7 to 9) becomes about **18 to 26 weeks**, down from the 35 to 46 weeks written for Phases 5 to 9.

## Top three risks for Phase 7 (Integrity and discovery)

1. **False confidence from the checks.** Phase 6 showed the danger in small: a "claim words appear in the source" check scored 100 % while the sample held 1 unsupported and 3 partly supported claims, and an answer can cite a real page that does not say the thing. Phase 7's flags (a reference exists, a passage supports a claim) are the same kind of claim. Mitigation: measure precision and recall on a labelled set the founder has judged, not only the agent; let every flag say why and dismiss in one click; ship the lower-confidence checks as "may need review", never as a verdict. The text layer must be fixed or its limits stated first, because the existing lossy extraction (dropped ligatures, 3 of 8 quotes found) feeds the reference and quote matching.
2. **Rate limits and terms of the public services.** Phase 6 already met two: Semantic Scholar's licence forbids commercial use (removed), and OpenAlex's free allowance is $0.10 a day per IP address with searches billed at $1 per 1,000. Phase 7 adds Crossref, retraction data, predatory-journal lists and a citation graph, each with its own limit and licence, and the free tier runs per person on a person's own network. A bulk title search of 300 references would pass a no-key allowance of $0.10 a day (about 100 searches at $1 per 1,000). Mitigation: read each service's terms and record the date before building on it, prefer lookups by identifier (free on OpenAlex), cache results locally, list every host in Settings and run only on the person's action, and show a clear "service limit reached, try again later" instead of a failure.
3. **Verification capacity.** A labelled citation set (real retractions, hallucinated and misattributed references) has to be built, and someone has to judge samples. In Phase 6 the founder's own judgement was the item that slipped, macOS was never run, and founder-run evidence was often "reported working" with no numbers. Phase 7 needs the founder's time for judging and a rule that a row is Verified only with numbers written down.

## Top three risks for the launch economics

1. **Hosted cost is unmeasured on the hosted path, and the model is one dependency.** All real costs came from an own-key evaluation; the staging ledger has 11 test rows, so no hosted per-action cost exists, and writing, study and a complete agent run are unmeasured. Real use is likely to cost more than the evaluation: chat history adds about $0.0003 a question and real questions want longer answers. Hosted AI depends on one model (gpt-5-mini, a dated snapshot); a price change, a deprecation or a rupee move changes the margin, and the price table goes stale on 2026-12-31 (30 days from its 2026-12-01 review). The OpenAI hard limit is still $5, about 2.6 users at the AI Plus cap, and must be raised, with our alarm kept below it, before the first paying hosted customer. Mitigation: close the owed measurements, set a recurring dated check on the model price and the rupee, raise the limit as part of the go-live checklist.
2. **The plan mix.** AI Key nets ₹138 whatever it is used for and needs about 33 subscribers to cover ₹3,746 of fixed costs; AI Plus nets ₹350 on a normal month and needs about 18. On the provisional cost a normal user pays about ₹226 a month for own-key mode (₹149 plus about ₹77 to OpenAI) against ₹449 for hosted. Anyone who can get a key has a reason to pick the cheaper plan, so the real mix, and how many people will pay ₹149 for what a free tool plus their own key can do, decides whether fixed costs are covered. There are no paying users and the Phase 3 gate (15 interviews) was never evaluated and the interview evidence is not on file, so there is no evidence of willingness to pay.
3. **Quality that does not match what is sold.** The product promise is grounded, cited, honest AI. Measured: 74.7 % of claims cite a page that holds the answer, 8.9 % of answerable questions are declined, and one claim in 30 was unsupported. That is a credible first release and not a trustworthy one for a paying researcher, and these are single-turn, six-paper numbers by one model. Mitigation: keep the thresholds enforced in `tests/ai_eval/thresholds.json` and re-run the real evaluation whenever a prompt or the model changes, improve retrieval first (4 of 5 false declines were the search), and keep the "AI-generated, check source" labels and the "not supported by your sources" decline.

## Dependency and advisory review

Run 2026-12-03, in the follow-up commit: `cargo audit` (RustSec database of 1,597 advisories, 747 crates in `Cargo.lock`) found **0 vulnerabilities** and 7 warnings, none fixable by us: `chrono` 0.4.45 (RUSTSEC-2026-0543, unmaintained; a direct dependency, no replacement named), `paste` 1.0.15 (unmaintained, a build-time macro), and, not in the Windows build (`cargo tree --target x86_64-pc-windows-msvc` finds nothing): `proc-macro-error`, `zbus_names`, `zvariant`, `zvariant_derive` (unmaintained) and `glib` 0.18.5 (RUSTSEC-2024-0429, unsound, patched only in 0.20, reached through the Linux part of the Tauri stack). A yanked `pin-project-lite` 0.2.17 was moved to 0.2.19 (lockfile only; `cargo check` passes). `pnpm audit` found 3 (1 critical, 1 high, 1 moderate), all in development tools: `cross-spawn` 7.0.6 (via the Ladle viewer) and `ws` 8.21.0 and 8.22.2 (via Miniflare and Puppeteer) were fixed with overrides to `cross-spawn` 7.1.2 and `ws` 8.23.1 in `pnpm-workspace.yaml`; the API node tests (132) and the concurrency test on Miniflare pass with them. The moderate `esbuild` issue (below 0.24.3, reached only through the `drizzle-kit` development tool) remains, as in Phase 5. No npm package was added in Phase 6. Licences: of 747 crates, 107 are new since `2711356`, all permissive (MIT, Apache-2.0, BSD, Zlib, one BlueOak-1.0.0 OR MIT OR Apache-2.0); the direct additions are `tract-onnx` (MIT OR Apache-2.0), `tokenizers` (Apache-2.0), `sqlite-vec` (MIT/Apache-2.0) and `tesseract-rs` (MIT), and the bundled model `BAAI/bge-small-en-v1.5` is MIT. Not re-read: the `tessdata_fast` licence (noted in `THIRD_PARTY_NOTICES.md` for before launch).

## Open at the wrap-up

Every open tracker row has an owner in its own row; the short list, in a suggested order:

| What | Owner | Why it matters |
|---|---|---|
| Write `tools/phase6-exit-check.md` (a full run of every suite on the final commit), before or after the tag | Founder decides, agent does | The only 6.11 row still Not started. Rebuild the installer as 0.7.0 if testers will use it |
| One writing request, one study set and one complete find-and-collect run with the founder's key, then copy the "AI request" lines from `%LOCALAPPDATA%\in.notebarn.app\logs\Notebarn.log` before the next launch replaces it | Founder | Closes 6.10-REQ-06 and 6.10-ACC-03 |
| Judge at least 10 of the 30 groundedness claims, including ms-a16, ms-a26, ms-a31 and ms-a39 | Founder | Closes 6.10-REQ-04 and gives an agreement figure |
| Read a live rupee rate and check it against the model (₹94, converted at ₹95 in code) | Founder | The one "verify" input I could not check. The pricing decision itself is confirmed |
| Hosted-mode runs on staging (deploy the Worker with the new features first): the batch preview's share line, the meter after an answer, a ledger query | Founder | Closes 6.6-REQ-02 and part of 6.4-REQ-08; the only way to get hosted cost |
| Say which model and mode the 2026-12-02 five-question chat run used, or repeat it once and write it down | Founder | Closes 6.4-ACC-01 |
| A short capture of an own-key chat on the final build | Founder | Closes 6.11-ACC-02 |
| The real-app runs of Stage B (cold start and typing latency with a 5,000-item library and the worker busy; a fresh install with the network off) and the 1,000-PDF run (4 to 6 hours, plugged in) | Founder, with the agent | Closes 6.3-REQ-01, 6.3-REQ-10, 6.3-ACC-01, 6.3-ACC-05 |
| Dismiss the GitGuardian incident for the placeholder key | Founder | Dashboard only |
| macOS | Deferred by the founder to after the Windows launch (F-12) | No row is Verified on macOS |

Small problems noticed and not fixed, as recorded in the stage notes (not re-checked at the wrap-up): the Library table's "No AI" toolbar button flags the built-in Library database, which does not cover its papers; `NoAiMenuItem` swallows save errors silently; `ApiClientError::Network` still says changes "will sync"; the lossy PDF text layer (ligatures); the Playwright test `ai-writing` "change tone and translate" is flaky under CPU load.

## Before the tag

- The founder merges the wrap-up pull request and says "tag it": then `git tag -a v0.7.0-ai -m "Phase 6: AI"`, push the tag, and create the GitHub release if `gh` is available. Nothing is tagged by this branch.
- The tag now names a build whose manifests say 0.7.0. The installer on disk is still 0.6.0; rebuild it if testers need 0.7.0.
