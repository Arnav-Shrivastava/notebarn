> **SUPERSEDED on 2026-12-09.** Notebarn is now open source and **nothing is paid** (`docs/adr/0010-open-source.md`). The current plan for everything that is left is `prompts/commands/open-source-track-commands.md` (stages O0 to O9), tracked in `docs/open-source-tracker.md`. Where this file disagrees with those, they win. Struck-through text (~~like this~~) was cut or descoped and is kept only as a record:
>
> - **Removed ("nothing is paid"):** accounts, sign-in, billing, plans, entitlement tokens, hosted AI, the admin panel, the AI meter and caps, kill switches, the spend alarm, and `apps/api`. AI stays, bring-your-own-key only. All of Phase 5 and the hosted parts of Phase 6 are Descoped.
> - **Cut (become GitHub issues):** systematic review mode (7.8), passage-support check (7.7), Word add-in, Google Docs add-on and spike S6, LaTeX mode, Git and Overleaf sync, email digests.
> - **Kept:** discovery and in-app follows, citation engine, manuscript mode and exports, security, backups, export and import, quality, signing and updater, a short legal set.

# Phases 5 to 9: scope and outline (replaces `prompts/04-phases-4-to-10.md` for Phases 5 onward)

Written 2026-11-23 after these founder decisions. Phase 4 (Canvas) is unchanged and still follows `prompts/04-phases-4-to-10.md`.

## Scope decisions

1. **The app is free, offline and complete without an account.** Library, reader, editor, databases, canvas, local search, local semantic search, citations, exports, integrity checks that need no AI.
2. ~~**AI is the only paid feature.** Free users get **no AI at all**: no hosted allowance and no use of their own key. A paid plan unlocks AI, either on the user's **own OpenAI key** or on **Notebarn's hosted AI** with a **hard monthly cap**. Plans and numbers: `docs/pricing.md`.~~ **Superseded: nothing is paid. AI uses the user's own OpenAI key only.** The old plans are archived in `docs/archive/pricing-hosted-ai.md`.
3. **No online sync, no cloud storage, no teams, no real-time collaboration, no publish-to-web, no public API.** Phase 5 prompts 5.4 to 5.8 and 5.10 are dropped; old Phase 9 (teams) is cut. These are "not planned", not "later"; section "Not planned" says what keeping the door open costs.
4. ~~**An account exists only for billing and hosted AI.** It is never required to use the app. A signed-out app makes no request to our servers (existing rule, AGENTS 1).~~ **Superseded: there are no accounts, and Notebarn runs no server for the app.**
5. ~~**Razorpay stays in test mode until the legal pages exist** (they do not yet; Phase 9). GST invoices are later; prices are what the user pays.~~ **Superseded: no payments.**
6. **Both macOS and Windows at launch. No university pilot.** The release-candidate soak in Phase 9 replaces it (founder-run on clean machines).
7. ~~**Word and Google Docs add-ins are wanted, but they depend on a feasibility spike** (Phase 8, S6): with no cloud library they must reach the desktop app on the user's own computer. They ship in v1.0 only if the spike passes and their marketplace reviews do not block the launch.~~ **Cut: contributor issues.**

## Release map

| Phase | Name | Tag | Weeks (estimate, assuming Phases 3 and 4 finish on plan) |
|---|---|---|---|
| 5 | ~~Accounts and billing~~ **Descoped** | `v0.6.0-accounts` | n/a |
| 6 | AI | `v0.7.0-ai` | 8 to 10 |
| 7 | Integrity and discovery | `v0.8.0-integrity` | 6 to 8 |
| 8 | Writing and citations (**Phase 8 lite**, O3) | `v0.9.0-writing` | see tracker |
| 9 | Launch | `v1.0.0` | 8 to 10 |

Old tag names `v0.6.0-sync`, `v0.10.0-teams` are not used. Old command files `phase-05-commands.md` to `phase-10-commands.md` are obsolete; use the new ones in `prompts/commands/`.

## How to use this file

Same rule as before: **do not run an outline directly.** Each phase has a reconcile command in `prompts/commands/` that makes the agent compare this outline with the real code and write detailed numbered prompts (goal, branch, requirements, commits, acceptance, "Pause and verify", "Try it yourself") plus an audit and a tracker. Then run the stages.

**Common rules (all phases):** read AGENTS.md first; tests with every behaviour change; performance budgets from docs/02-tech-stack.md; accessibility floor from docs/03-design-system.md; no analytics or telemetry; every new dependency documented (licence, maintenance, exact version); never commit secrets; the free app never calls our servers; Conventional Commits; branch per stage; the agent never merges. **Keep the sync-ready columns** (UUIDv7 ids, `workspace_id`, `hlc`, `deleted_at`) on every new synced-style table; they cost nothing and keep the door open.

---

# ~~Phase 5: Accounts and billing (remaining work)~~ DESCOPED 2026-12-09: removed, nothing is paid

> Everything in this section is a record only. Stage O1 removes the code (`feat/oss-remove-paid`). Tracker rows are marked Descoped with the reason "removed: nothing is paid".

**Done:** Stage A (5.1 API foundation, 5.2 accounts, 5.3 email). **Dropped:** 5.4 to 5.7 (sync protocol, foundation, hub, client), 5.8 blob sync, 5.10 encrypted workspaces. **Moved:** 5.12 updater goes to Phase 9 (prompt 9.4) because it needs signing certificates. **Re-scoped:** 5.9, 5.11, 5.13, 5.14, 5.15 as below.

**Goal:** a person can buy an AI plan, the server knows their plan, the desktop can prove it offline, and you can run and support the service safely.

**Build in this order**

1. **5.9 Account deletion and data export (server data only).** From the account page and the desktop settings: delete the account (fresh sign-in, 2FA if on, type the email, 7-day grace with a cancel link by email, then remove D1 rows, sessions, devices, entitlements, subscription records, usage ledger rows tied to the user; keep only what law requires and say so). Export: a JSON archive of what the server holds (account, devices, billing history, AI usage totals), emailed link expiring in 7 days. Deleting an account cancels the subscription first and never touches the local library. Remove every history, snapshot, R2 and Durable Object item from the old prompt.
2. **5.11 Billing for the AI plans.** Plans from `docs/pricing.md`: Free, AI Key, AI Plus, AI Plus Student, monthly and annual. Razorpay Subscriptions through `fetch` and Web Crypto (no SDK), checkout on one page, **test mode only**; idempotent subscription creation; webhooks verified on the raw body with constant-time HMAC, event ids stored once, out-of-order safe; lifecycle (activated, charged, pending, halted with 7-day grace, cancelled at period end, resumed, plan change with the proration rule Razorpay supports for the method, refunds recorded); student verification (academic email domain list plus emailed code, manual review queue, one year, re-verify); our own receipt email; **no GST invoicing yet** (prices are gross; keep a nullable GSTIN field for later). Entitlement model reduced to what AI needs: plan, hosted-AI yes or no, monthly hosted cap in micro-dollars, period start and end, source. Server endpoint that issues a **signed entitlement token** (Ed25519, plan, hosted flag, expiry 30 days, device id) that the desktop verifies offline with an embedded public key. Lapse: AI stops, everything else keeps working; token expiry degrades the same way. Desktop Account screen shows plan, renewal date, and (from Phase 6) usage.
3. **5.13 Admin basics.** Behind Cloudflare Access with JWT verification in the Worker. Look up an account, plan, subscription state, hosted-AI usage this period (totals only, never content), audit log (append-only, CSV export); actions with a reason and an audit event: grant or extend a plan, reset or adjust hosted usage, revoke sessions, resend verification, cancel a scheduled deletion, approve or reject a student request. **AI kill switch:** a global switch and a per-user block that the AI proxy (Phase 6) checks on every call.
4. **5.14 Operations.** Environments and secrets table, drift check, scheduled D1 exports to R2 with a timed restore drill, uptime checks, `docs/ops.md` runbook, approved deploy workflows if GitHub Environments exist. Remove sync, Durable Object and snapshot items. Add: a daily **AI spend alarm** (hosted cost in the ledger against revenue and against a limit; email alert) and the founder step to set a **monthly spend limit in the OpenAI dashboard**.
5. **5.15 Phase 5 exit check.** Same shape as before, trimmed: test totals, billing test-mode record, email deliverability record (Gmail and Outlook), backup restore drill, no-request-when-signed-out check, advisory re-review, tracker final, version 0.6.0, `docs/phase-5-retro.md` with the three biggest risks for Phase 6. Do not tag; founder says "tag it" (`v0.6.0-accounts`).

**Acceptance (new):** webhook replays three times and out-of-order leave one subscription, one entitlement, one receipt; a lapsed plan leaves every local feature working; a captured entitlement token cannot be used on another device or after expiry; account deletion removes every row for that user and none for anyone else (test enumerates D1 tables); admin actions each write exactly one audit event; restore drill succeeds and is timed.

**Founder items:** F-9 prices (use `docs/pricing.md`), F-10 Razorpay account in test mode (live keys wait for Phase 9), F-11 legal review (Phase 9), F-16 Cloudflare Access, F-19 OpenAI account and monthly spend limit, F-20 entitlement signing key (the agent tells you how to generate it; the private key goes in Wrangler secrets, never in chat).

---

# Phase 6: AI (built; hosted parts removed in O1, BYOK stays)

> Kept: items 3 to 10 (local embeddings, grounded chat, reading help, matrix, writing and study tools, find-and-collect, safety, evaluation), all on the user's own key, plus the BYOK half of item 1 (key in the OS keychain, mode, model choice, per-workspace switch, per-document "no AI" flag, "what will be sent" preview). Removed: the plan gate and the entitlement token, the Hosted provider, and item 2 (hosted proxy and credit meter).

**Goal:** AI that earns trust: grounded, cited, controllable, cheap enough to sell. Paid; the free app contains none of it except local embeddings and local semantic search.

**Build in this order**

1. **AI settings, ~~plan gate~~ and consent.** `LlmProvider` interface (chat, structured output) with two implementations: **BYOK** (calls go from Rust to OpenAI; key in the OS keychain; never sent to our servers, never logged) and **Hosted** (through the Worker). Settings: mode (own key or hosted), model choice from a short list, key test, per-workspace AI on or off, per-document "no AI" flag that blocks any AI access to that content, and a **"what will be sent" preview** before each AI action with a "don't ask again for this workspace" choice. **Plan gate:** every AI action first checks the signed entitlement token locally (offline-verifiable). No valid token: AI is off and the UI says why and how to upgrade; nothing else changes. Token refresh happens at most once a day and only when the app is online and the user is signed in; it sends only the token and the device id.
2. ~~**Hosted AI proxy and credit meter.**~~ **REMOVED, nothing is paid.** Worker route: validate session and device, check plan and the kill switch (call `aiAllowed(db, userId)` from `apps/api/src/ai/control.ts` before every hosted request; any error from it means not allowed; see `docs/admin.md`), **reserve** worst-case cost against the monthly cap with one atomic conditional D1 update, call OpenAI, **settle** to real usage, refund on failure. Per-feature max output tokens and low reasoning effort; per-minute and per-day limits; price table as data with a staleness alert; usage endpoint for the meter ("62 % used, resets 1 Dec"); provider failure and timeout handling; logs carry no prompt or answer. At the cap: a clear message and one-click switch to own-key mode. A concurrency test proves no double-spend and no overspend past the cap. Use a Durable Object counter only if the D1 approach fails that test.
3. **Local embeddings and hybrid search (free, local).** Small ONNX model in Rust (optional download with checksum), chunking by page and paragraph with overlap, vectors in sqlite-vec, incremental indexing, rebuild tool, hybrid BM25 + vector behind `SearchProvider`. Index lives in the library folder and is included in backups or rebuilt on restore.
4. **Grounded chat.** Scope selector (this paper, a collection, a canvas, a page, the whole library); retrieval with page-level provenance; every claim cites chips `{item, page, annotation?}` that open the source; "not supported by your sources" when retrieval is weak; retrieved passages viewable; history stored locally only.
5. **Reading help.** Summary, key claims, methods and limitations, explain a selection, glossary, "what this paper cites that I don't have".
6. **Literature-review matrix.** AI fills database columns (question, method, sample, findings, limitations); each cell links to its source passage and shows "AI-generated, check source" until the user confirms.
7. **Writing help and study tools.** Rewrite, shorten, tone, outline, translate; never inserts a citation the library does not contain; AI-free documents blocked. Flashcards and quizzes from highlights with a spaced-repetition scheduler (the scheduler itself is local and free; generating cards is AI).
8. **Find-and-collect agent.** Searches OpenAlex and Semantic Scholar from a prompt, proposes candidates into a staging database for the user to accept; long tasks run as local background jobs with progress and cancel (no server queue needed).
9. **Safety.** Retrieved text is treated as data (prompt-injection defences), a test suite of adversarial PDFs, PII-free logs, abuse limits, refusal of AI on "no AI" content proven by test.
10. **Evaluation harness and cost report.** Labelled questions over sample libraries; groundedness, citation accuracy and refusal rate tracked in `docs/ai-evals.md`; CI runs it on prompt or model changes (against a mock or a small real budget); a cost report comparing the real cost per action with `docs/pricing.md`.

**Acceptance:** every answer shows page-level sources; unsupported questions are declined; own-key traffic never touches our servers (network inspection, recorded); no double-spend or overspend under concurrent requests; cap reached shows the own-key switch; expired entitlement turns AI off and leaves everything else working; eval scores and real cost per action recorded and reviewed.

**Risks:** hallucination, cost overruns, prompt injection through PDFs, OpenAI price or model changes (the price table and the monthly review in `docs/pricing.md` are the defence), paid own-key mode feeling like paying for nothing.

**Tag:** `v0.7.0-ai`.

---

# Phase 7: Integrity and discovery (stages A and B merged; the rest is stage O2)

**Goal:** the differentiator (trustworthy citations) plus a discovery loop, with the checks that need no AI free and the one that does behind the AI plan.

**Build in this order**

1. **Reference verification (free).** Existence against Crossref, OpenAlex, PubMed and arXiv; metadata comparison with field diffs and a similarity score; statuses Verified, Details differ, Not found, Possibly hallucinated. Network calls go to those public services only on the user's action or a setting they turn on; the Settings page lists exactly which hosts and what is sent.
2. **Retraction and correction monitoring (free).** Open retraction datasets; periodic re-check while the app is open (no server); notification centre with links to affected pages.
3. **Source-quality hints (free).** Predatory-journal lists from openly licensed sources only (source and date shown), preprint versus published status, duplicate-source detection.
4. **Pre-submission checklist (free).** Missing citations, unused references, inconsistent styles, dead DOIs and links, missing fields for the chosen style.
5. **Discovery (free).** Related papers from the citation graph (OpenAlex), cited-by and references explorer with graph view, seed-paper expansion, "missing from my library".
6. **Saved searches and follows (free, in-app only).** Authors, topics, seed papers; the app checks while it is open and shows a feed. **No email digests** (they would need a server-side copy of what the user follows). Say so in the UI.
7. ~~**Passage-support check (AI plan).**~~ **CUT, contributor issue** (written up in `docs/contributing-ideas-phase7.md`, stage O2). For each citation in a document, retrieve candidate passages from the cited paper if its PDF is in the library and ask the model whether the passage plausibly supports the sentence; output Supported, Weakly supported, Not found, No PDF to check, with the passage shown; flag only, never a verdict; every flag dismissible with a remembered reason.
8. ~~**Systematic review mode (free).**~~ **CUT, contributor issue** (same document). Protocol page, import search results, deduplicate, title and abstract then full-text screening queues, include or exclude with reasons, single-reviewer mode (no dual-reviewer: that needs sharing), PRISMA diagram generator, export of included studies. Build last; if the schedule slips, this is what moves to v1.1.
9. **Evaluation.** A labelled set of citations (real, altered, fabricated); precision and recall for existence and support checks in `docs/integrity-evals.md`; set the threshold below which a check ships labelled beta.

**Acceptance:** on the labelled set existence and metadata checks meet the targets set after the first measurement; every flag says why; a false flag dismisses in one click; retraction alerts appear within the configured schedule while the app is open; the checks that need no AI work for a free user with no account.

**Risks:** false confidence, API rate limits and terms of use, licensing of third-party lists.

**Tag:** `v0.8.0-integrity`.

---

# Phase 8: Writing and citations (reduced to "Phase 8 lite", stage O3)

**Goal:** finish the paper in Notebarn or the user's usual editor.

**Build in this order**

1. **Citation engine.** citeproc-rs (or citeproc-js) with the CSL repository, locales, style picker with search and preview, custom style import, correctness tests for APA, MLA, Chicago, IEEE, Vancouver, Harvard, Nature and the top 20 styles; replaces the temporary `CitationFormatter`.
2. **Manuscript editor mode.** Outline, auto-numbered figures, tables and equations, cross-references, word-count goals, cited-sources panel, journal and thesis templates (own content).
3. **Export.** .docx (real Word citation fields only if achievable, otherwise formatted text plus bibliography), PDF, LaTeX plus `.bib`, Markdown, HTML; tested with a 60-page, 300-reference thesis in three styles.
4. ~~**LaTeX mode.**~~ **CUT, contributor issue.** Tectonic compile per the S4 decision, split editor and preview, BibTeX or BibLaTeX from the library, templates, error panel with jump to line, Git-friendly folder export. Works fully offline.
5. ~~**Git and Overleaf sync.**~~ **CUT, contributor issue.** Push and pull a project to a Git remote the user owns; document Overleaf's Git integration limits. The user's Git credentials stay in the OS keychain.
6. ~~**Spike S6: add-in bridge feasibility (founder gate).**~~ **CUT.** With no cloud library, a Word or Google Docs add-in has to talk to the desktop app on the same computer. Test: (a) Office.js task pane to a local HTTPS endpoint served by the desktop app on Windows, macOS and Word on the web; (b) Google Docs sidebar to the same endpoint from a normal browser, given current browser rules for requests to localhost and local networks; (c) what the user has to install and approve; (d) store review requirements and lead times (Microsoft AppSource, Google Workspace Marketplace and OAuth verification). Output `docs/spikes/addin-bridge.md` with a go, no-go or partial-go for each. **Founder decides** which of 7 and 8 get built now. **Start any marketplace paperwork the same week**; reviews take weeks and must not block v1.0.
7. ~~**Word add-in (only if S6 says go).**~~ **CUT, contributor issue.** Insert, edit and refresh citations and the bibliography from the desktop library via the local bridge; styles, locale, field updates; test on Word for Windows, Mac and web.
8. ~~**Google Docs add-on (only if S6 says go).**~~ **CUT, contributor issue.** Same features through the local bridge, with minimal scopes. If S6 says no-go, this item and item 7's web variant move to v1.1 or are dropped.
9. **Reference-list checker.** Integrates the Phase 7 checks into the manuscript view.

**Acceptance:** a 60-page, 300-reference thesis exports to Word and LaTeX with correct bibliographies in three styles; compile works offline; if built, add-ins insert and refresh citations reliably on the supported Office versions; S6's decision is recorded with evidence.

**Risks:** add-in feasibility and review timelines, Office quirks, CSL edge cases, browser restrictions on localhost.

**Tag:** `v0.9.0-writing`.

---

# Phase 9: Launch (replaced by stages O4 to O9)

> Struck items below are removed because nothing is paid or no server runs. The kept workstreams are re-specified in `prompts/commands/open-source-track-commands.md`.

**Goal:** a public launch of a free offline app with a paid AI plan, safe for strangers' data.

**Workstreams, in this order**

1. **9.1 Security.** Threat model (`docs/threat-model.md`) including the AI proxy, entitlement token, BYOK key storage and the local bridge from Phase 8; dependency and secrets audit; `security.txt` and a disclosure policy; an outside penetration test if budget allows (otherwise a documented self-review and the reason).
2. **9.2 Data safety (this replaces sync as the safety net).** Migration fuzzing from every released schema version; automatic pre-migration backups verified; **automatic local backups** to a folder the user picks (default off, one prompt) and one-click **restore**; **workspace export and import file** so people can move to another computer; integrity-check UX; crash recovery tests. No advice or feature that puts a live SQLite file inside a synced folder.
3. **9.3 Quality.** Accessibility audit with real assistive technology; UI string catalogue plus one test locale; performance regression suite in CI against the budgets; cross-OS matrix (macOS versions and both Mac architectures, Windows 10 and 11, display scaling, high DPI, dark mode).
4. **9.4 Release engineering (old 5.12).** Apple Developer ID signing and notarisation; Windows signing (certificate route decided from `docs/pricing.md`); signed updater with static manifest or small Worker, staged rollout and rollback tested; updater off until the user turns it on (one-time prompt); manual diagnostics bundle (no automatic crash reporting); release checklist. **Founder items:** F-1 Apple Developer enrolment (start early; approval takes days), F-2 Windows certificate (check individual eligibility), F-3 updater keypair.
5. ~~**9.5 Legal.**~~ **REPLACED by stage O8:** a privacy page and a software notice only. Struck: terms, refund and cancellation policy, subprocessor list, the Razorpay live switch. Terms, privacy policy, refund and cancellation policy, contact page, DPDP obligations, subprocessor list (OpenAI, Cloudflare, Razorpay, Google sign-in), AI data-handling statement (what is sent, when, to whom), third-party licence notices in the app. The agent drafts from the real behaviour of the code; **the founder gets a lawyer review (F-11)**; Razorpay will not activate a live account without these pages. After they are live: complete Razorpay KYC and switch from test to live keys in a separate, reviewed change.
6. **9.6 Product** (pricing page, plans, student verification and "four plans" are removed; see stage O8). Onboarding, in-app help and a docs site (Cloudflare Pages), changelog page, status page, support inbox and process, pricing page showing the four plans, student verification live, "AI is optional" copy everywhere.
7. **9.7 Release-candidate soak (replaces the university pilot).** Build the release candidate with the signed installers; install on clean machines (Windows 10, Windows 11, an Intel Mac or VM if available, an Apple-silicon Mac) and run the full manual checklist; you use it as your only tool for a week; fix the list. Zero known data-loss bugs is the gate.
8. **9.8 Launch.** Replace the landing page with the product page (real screenshots, pricing, downloads, honest comparison with Zotero, Mendeley and Heptabase), founder story, launch checklist with a written go or no-go, then tag `v1.0.0` and publish the release.

**Acceptance:** zero known data-loss bugs; all legal pages live; signed installers install on fresh machines without OS warnings; a real test-mode then live-mode purchase of each plan completes and the entitlement reaches a desktop; restore from an automatic backup and import of an export file both work on a clean machine; the signed-out app makes no request to our servers.

**Tag:** `v1.0.0`.

---

# Not planned (and what keeping the door open costs)

Online sync, cloud storage, teams and roles, real-time collaboration, shared libraries, publish to web, public API and MCP server, SAML and SCIM, end-to-end encrypted workspaces, and (since 2026-12-09) anything paid. If you ever want sync, the work already done is on tag `backup/before-reset` and tag `archive/phase-5-stage-c`, and the sync-ready columns kept on every table mean it would be an addition, not a rewrite. Before that, ask whether real users are asking for it.
