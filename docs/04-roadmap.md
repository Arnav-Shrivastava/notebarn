# 04 — Roadmap (founder's view)

The product scope is large. The way to ship a large product is to make every phase end with something that works, can be shown to users, and doesn't need rework later. Order is driven by dependency and risk: **the local data model first, then the surfaces that sit on top of it, then bring-your-own-key AI, then a safe public release.**

**Scope since 2026-12-09 (ADR `docs/adr/0010-open-source.md`):** Notebarn is **open source and nothing is paid**. The repository will be public under GPL-3.0-or-later, from a fresh history (`docs/license-audit.md`, `docs/secret-scan-report.md`). The app is fully usable offline with no account, and Notebarn runs no server for it; only a static website remains. Everything that asked for money or needed a Notebarn server was removed in stage O1 (`docs/removal-inventory.md`). AI stays, with the user's own OpenAI key only. **Cut and descoped** (they become `help wanted` GitHub issues): systematic review mode, the passage-support check, the Word and Google Docs add-ins and spike S6, LaTeX mode and Git or Overleaf sync, and email digests. The remaining work is stages O1 to O9, tracked in `docs/open-source-tracker.md` and written out in `prompts/commands/open-source-track-commands.md`. Earlier scope (ADR 0009 and the superseded `docs/decisions/0010-free-offline-app-ai-only-paid.md`): no online sync, cloud storage, team, real-time collaboration, publish to web, public API, MCP server, SSO or encrypted workspace; these stay **not planned**. The old paid-AI idea is archived in `docs/archive/pricing-hosted-ai.md` and is not used. The older outline for Phases 5 to 9 is `prompts/07-phases-5-to-9-outline.md`, with a banner.

Duration estimates below are my rough planning ranges for a solo founder working with a coding agent. They are not benchmarks. Expect real numbers to differ; re-estimate after Phase 1.

## Principles for sequencing

1. **De-risk before building.** The five riskiest assumptions are tested in Phase 1 spikes with explicit go/no-go decisions.
2. **Local-first, always.** Phases 1–4 deliver a complete offline product, and it stays complete: no later phase makes a feature depend on the network or an account. Notebarn runs no server for the app; the network is used only for lookups the user enabled, the user's own AI provider, and an opt-in update check.
3. **Trust features early enough to shape the product.** Citation verification (Phase 7) is the differentiator; its data hooks (highlights with page anchors, stable reference ids) are designed in Phases 1–2.
4. **Hardest integrations get time, not heroics.** ~~The Word and Google Docs add-ins depend on a feasibility spike (S6, Phase 8)~~ Cut on 2026-12-09: add-ins and spike S6 become contributor issues. Release engineering (O7) must not be left to the last week.
5. **Get real users early even though public launch waits.** A private alpha runs from the end of Phase 3. There is no university pilot; a release-candidate soak on clean machines (stage O9) replaces it.

## Founder-side tracks (run in parallel with engineering)

| Track | What | When |
|---|---|---|
| **Validation** | 15–20 interviews with students, PhDs, and postdocs. Questions: how do you capture, read, take notes, write, cite today? Which tools do you pay for? What breaks? Would you move a library of N papers, and what would stop you? Show the landing page and a prototype. | Start in Phase 0; repeat every two phases |
| **Kill/pivot criteria** | If fewer than about 6 of 15 interviewees say they would try it with their real library, or if Zotero import quality cannot be made trustworthy, revisit scope before Phase 4. | Gate at end of Phase 3 |
| **Legal** | A short set only: a privacy page that matches the code, and a software notice (license, no warranty, third-party notices, trademark policy). **No** terms of service, refund policy or subprocessor list, because nothing is sold. A knowledgeable person reads the privacy page before launch (F-11); trademark search and filing for "Notebarn"; license audit of dependencies (`docs/license-audit.md`). The agent drafts from the real behaviour of the code (O8); you do not get legal advice from it. | License choice at O0; pages at O8 |
| **Shut down the old hosted service** | Follow `docs/infra-teardown.md` (written in O1) after the stage is merged and tagged: close the payment account, delete the Workers, databases, buckets and secrets, keep the domain, the static site and Email Routing for a security address. Rotate everything listed in `docs/secret-scan-report.md`. | After O1 is merged |
| **Release keys and test machines** | No code-signing certificates: releases are not code-signed (`docs/adr/0011-unsigned-releases.md`). The founder keeps the update key and its backup, and tests the install steps on a clean Windows PC and a Mac. | O7 |
| **Open-source setup** | License chosen (GPL-3.0-or-later) and fresh public history chosen (both 2026-12-09); GitHub settings (Dependabot, secret scanning, push protection, branch protection; O6 and O9), a security address on Cloudflare Email Routing. Nothing is paid, so no payment, student-verification or spending-limit setup is needed. | O0 to O9 |
| **Community** | Founder write-ups, comparison pages, researcher ambassadors. | From the alpha onward |

## Phases

### Phase 0 — Repo and landing page (about 1 week)

**Goal:** a clean private repo, agent rules, and a live "coming soon" page on `notebarn.in` that already looks like the product.
**Deliverables:** repo bootstrapped with docs and rules; `apps/landing` (single static page, Notion-style, light/dark); Cloudflare Pages Git deployment with preview URLs; contact email routing; tag `v0.1.0-landing`.
**Exit criteria:** page live on the custom domain; Lighthouse ≥ 95 on mobile for performance, accessibility, best practices, SEO; zero third-party requests; looks correct at 360, 768, 1024, 1440 px and in both themes.
**Founder note:** with no email capture, the page generates no interest data. The optional waitlist prompt (0.8) exists for that reason. Decide deliberately.

### Phase 1 — Foundation (Completed: 2026-11-14)

**Goal:** a signed-off architecture running as a tiny desktop app, plus answers to the riskiest questions.
**Deliverables:** monorepo with CI; `packages/ui` with tokens and primitives; Tauri app shell on macOS and Windows (sidebar, tabs, command palette, theming, settings); Rust core with SQLite, migrations, FTS5, typed IPC; CI build matrix and release skeleton; five spikes with written results in `docs/spikes/SUMMARY.md` and ADRs 0001–0007.
**Exit criteria:** installable unsigned builds for both OSes from CI; schema v1 migrates cleanly; all five spikes have a go/no-go in `docs/spikes/`.
**Spike Outcome:** All five spikes succeeded (S1 GO-WITH-CHANGES, S2 GO, S3 GO, S4 GO, S5 GO). Performance on Microsoft Edge WebView2 drastically exceeded thresholds (113 fps canvas, 89.5 ms PDF open, 1,278 items/s Zotero import). **Electron fallback formally rejected.**

### Phase 2 — Library and reader (Completed: 2026-11-16)

**Goal:** replace Zotero for daily capture and reading.
**Re-estimate Rationale:** Spike S2 fully retired PDF highlight rendering, text layer line-wrap disambiguation, and W3C TextQuote re-anchoring (100% accuracy). Spike S3 validated Zotero SQLite snapshot extraction, topological collection tree ingestion, and `extra_fields` JSON schema mapping at 1,278 items/sec.
**Deliverables:** item model and types; metadata resolvers; table library with collections, tags, filters; import (Zotero, BibTeX, RIS, CSL-JSON); export; PDF pipeline (store, text, OCR, thumbnails); PDF reader with highlights, notes, area capture; full-text search; browser connector; duplicate merge; watched folder.
**Exit criteria:** import a real 5,000-item Zotero library with attachments, annotations, and collections with zero data loss; open and highlight a 300-page PDF smoothly; connector saves a paper in one click; search returns results across metadata, PDF text, and highlights within 200 ms on 5,000 items; duplicate detection in under 5 s on 20,000 items with side-by-side merge. All verified in `tools/phase2-exit-check.md`.

### Phase 3 — Editor and databases (Completed with deferrals: 2026-11-20)

**Goal:** Notion-quality pages and databases that the library is built on.
**Re-estimate Rationale:** Spike S5 proved Yjs document state storage, binary delta persistence, and SQLite FTS5 synchronization. Schema v1 already includes tables for pages, blocks, databases, properties, rows, and views.
**Deliverables:** page tree; block editor and research blocks; backlinks and wiki links; databases with typed properties, relations, rollups, formulas; table/board/list/gallery/calendar/timeline views; templates; trash; local version history; built-in databases (References, Highlights, Notes, Projects, Tasks); imports from Notion export and Obsidian vaults.
**Exit criteria:** type latency under 16 ms in a 10,000-word page; database with 10,000 rows scrolls smoothly; undo/redo reliable across the workspace; keyboard-complete; a first-time user can build a literature-review table in under 5 minutes.
**Gate:** private alpha opens. Run the kill/pivot check.
**Outcome:** built in five stages merged between 2026-11-17 and 2026-11-20, about four calendar days against the 7–9 week estimate. 93 of 107 tracker items are verified; 14 are deferred with a reason and an owner in `docs/phase-3-tracker.md`. Measured: typing latency 5.19 ms (budget 16 ms), 10,000-row scroll 60.0 fps, 5,000-node graph about 60 fps, 0 axe violations in 11 scans. **Not met:** opening a 10,000-word page took 412–449 ms against a 300 ms budget (cause unknown); undo is per page, not workspace-wide. **Not verified:** the global shortcut and system notification on a real desktop, anything on macOS, the first-ten-minutes user test. **The gate is not evaluated:** there are 0 of 15 interviews on record (`docs/gate-phase3.md`). Phase 4 should not start until the founder has decided. Retro and risks: `docs/phase-3-retro.md`.

### Phase 4 — Canvas (Completed with deferrals: 2026-11-22)

**Goal:** Heptabase-style thinking surface backed by the same data.
**Phase 3 re-estimate:** Phase 3's five stages were built in about four days, and the stage-by-stage method with a tracker works. Phase 4 is smaller than Phase 3 and the engine is already proven, so the build is about one week. The rest is what Phase 3 showed is the real cost: checking on real desktops (Phase 3 never ran on macOS and never pressed a real hotkey), fixing what the checks find, and paying the page-open regression before the canvas builds on pages. Plan a short Stage 0 for the deferred Phase 3 items that touch the canvas (page-open time, a canvas IPC so `[[` can link canvases).
**Re-estimate Rationale:** Spike S1 already implemented, benchmarked, and validated the core engine: Approach B (Custom Transform Viewport + `rbush` 2D spatial index + HTML5 2D canvas connectors) operating at 113 fps at 5,000 rich cards with only 30.7 MB heap. Core math, viewport culling, and card dragging are solved.
**Deliverables:** infinite canvas, cards from highlights/notes/references, sections, nested canvases, connectors, sticky notes, shapes, grouping; multiple views of the same data; export to PNG/PDF/SVG.
**Exit criteria:** 60 fps pan/zoom at 5,000 cards (virtualized) on both OSes; drag a highlight from the reader onto a canvas to create a linked card in one action.
**Outcome:** built in three stages merged on 2026-11-21 and 2026-11-22 (archive PRs 57, 58, 59), about 24 hours between the first and last build commit against the 2–3 week estimate. Prompts 4.1–4.8 are built, including the optional presentation mode. Of 138 tracker rows, the wrap-up leaves 123 verified and 15 open or not applicable, each with a reason and an owner in `docs/phase-4-tracker.md`. **Exit criteria, honestly:** 60 fps at 5,000 cards is shown on Windows only (59.8 fps headless on a quiet day, 86.5 fps in the real app's development build; the automated 58 fps gate failed at 55–57 fps on later runs, cause not proven), and **not run on macOS**; the one-action highlight drag works in Chromium (a real HTML5 drag and synthetic events) and is **not verified in the desktop app on either OS**. Also not verified: saving exports in the real app, most new commands over the real Tauri bridge. Other results: open of a 5,000-item canvas 61 ms (budget 300 ms), undo and redo exact over a 20-step sequence, zero axe violations in the canvas scans, no network use. Retro and Phase 5 risks: `docs/phase-4-retro.md`.

### Phase 5 — Accounts and the hosted service (descoped 2026-12-09, removed in O1)

> **Descoped on 2026-12-09 (ADR `docs/adr/0010-open-source.md`):** nothing is paid, so accounts, the hosted API and everything built for them were removed in stage O1 ("removed: nothing is paid"). Phase 5 was completed with deferrals on 2026-11-30 (archive PRs 63 to 83). Its record is archived: `docs/archive/phase-5-tracker.md`, `docs/archive/phase-5-audit.md` and `docs/archive/phase-5-retro.md`. The code stays reachable through the tag `archive/hosted-api` and git history. Online sync was dropped earlier (ADR 0009, ADR 0010).

### Phase 6 — AI (complete with deferrals: 2026-12-03; own-key only since 2026-12-09)

> **Changed on 2026-12-09 (ADR `docs/adr/0010-open-source.md`):** the route that sent AI requests through a Notebarn server, and everything around it, were removed in stage O1. **AI stays, bring-your-own-key only**: the user's own OpenAI key in the OS keychain, the "what will be sent" preview, the per-workspace AI switch and the per-document "no AI" flag. The text below is the historical record, reworded where it described what was removed.

**Goal:** AI that earns trust: grounded, cited and controllable. Optional: with no key, AI is off and nothing else changes.
**Deliverables:** `LlmProvider` interface with the person's own OpenAI key (calls go from the computer to OpenAI); per-workspace AI switch, per-document "no AI" flag and a "what will be sent" preview before each AI action; local embeddings and hybrid search; grounded chat with page-level sources; reading help; literature-review matrix; writing help and study tools; find-and-collect agent; safety suite against prompt injection; evaluation harness and a cost report.
**Exit criteria:** every answer shows page-level sources; unsupported questions are declined with "not supported by your sources"; AI traffic goes only from the computer to OpenAI (network inspection, recorded); with no key, AI is off and everything else keeps working.
**Risks:** hallucination, prompt injection through PDFs, OpenAI model changes.
**Tag:** `v0.7.0-ai` (the founder tags after merge).

**Outcome:** reconciled on 2026-11-30 and built in six stages merged between 2026-12-01 and 2026-12-03 (archive PRs 97, 99, 101, 102, 104, 105, plus fixes archive PR 98, archive PR 100, archive PR 103). Of 152 tracker rows, 139 are Verified, 12 are In progress and 1 is Not started, each with a reason and an owner in `docs/phase-6-tracker.md`. **Exit criteria, honestly:** page-level sources and declining unsupported questions are Verified (tests plus the founder's real-app runs on Windows). The first real-model evaluation (2026-12-03, `gpt-5-mini`, $0.16): 8.9 % false declines, 28 of 29 unanswerable questions declined, 74.7 % citation accuracy (aim 80 %), groundedness on a sample of 30 claims 26 supported, 3 partly, 1 not (judged by Claude and approved by the founder, **not judged by the founder**). **Not verified:** anything on macOS, the 1,000-PDF run, the real-window cold start and typing latency, and the founder's own groundedness verdicts. **Also done in the wrap-up:** version 0.7.0 in every manifest, `cargo audit` (0 vulnerabilities) and `pnpm audit`, the licence review, and the alpha guide. **Not done:** the exit-check document. Retro: `docs/phase-6-retro.md`.

### Phase 7 — Integrity and discovery (stages A and B merged 2026-12-08 and 2026-12-09; the rest is stage O2)

**Goal:** the differentiator (trustworthy citations) plus a discovery loop. Everything is free; nothing in this phase needs AI.
**Deliverables:** reference existence and metadata checks against public scholarly services (on the user's action, with the hosts listed in Settings); retraction and correction monitoring while the app is open; source-quality hints (openly licensed predatory-journal lists, preprint versus published, duplicate sources); pre-submission checklist; related papers and a citation graph; "missing from my library"; saved searches and follows with an in-app feed (no email digests, because they would need a server-side copy of what the user follows); ~~passage-support check as flags (AI plan)~~ **cut, contributor issue**; ~~systematic-review mode (screening queues, reasons, single-reviewer, PRISMA diagram)~~ **cut, contributor issue**.
**Exit criteria:** precision and recall on a small labelled citation set (`tests/eval`) are measured and recorded; every flag says why and dismisses in one click; every check works with no account.
**Risks:** false confidence, API rate limits and terms of use, licensing of third-party lists. Phase 6's retro ranks them: false confidence from the checks, the public services' limits and terms, and the founder's time to judge a labelled set (`docs/phase-6-retro.md`).
**Tag:** `v0.8.0-integrity`.

**Progress:** stages A (verification, retraction monitoring) and B (source-quality hints, pre-submission checklist) are merged. Stage O2 builds discovery and in-app follows and a reduced evaluation set; sub-prompts 7.7 and 7.8 are Descoped.

### Phase 8 — Writing and citations (reduced to "Phase 8 lite", stage O3)

**Goal:** finish the paper inside Notebarn. Free, fully offline, no add-ins.
**Deliverables:** citation engine with CSL styles (each bundled style's license checked); manuscript mode with `@`-citations, auto bibliography and sections composed from pages; export to .docx, PDF and Markdown with a correct bibliography; reference-list checker (missing, unused and duplicate entries, and entries whose verification status is altered, retracted or not found). ~~LaTeX mode with live preview (Tectonic sidecar)~~, ~~Git and Overleaf sync~~, ~~spike S6 (add-in bridge feasibility)~~, ~~the Word add-in~~ and ~~the Google Docs add-on~~ are **cut and become contributor issues** (`docs/contributing-ideas-phase8.md`, written in O3).
**Exit criteria:** a manuscript with 150 citations exports to DOCX and PDF with a correct bibliography in at least three styles; citation insertion and export work with the network off; the reference-list checker finds every seeded problem; the performance numbers are recorded.
**Tag:** `v0.9.0-writing`.

### Phase 9 — Open-source launch (stages O4 to O9)

**Goal:** a public, open-source v1.0.0 of a free offline app, safe for strangers' data and for a stranger who reads all the source.
**Deliverables:** threat model that assumes the attacker has the source, dependency and supply-chain review, `SECURITY.md` (O4); automatic local backups with one-click restore, verified backup before migrations, documented library export and import (O4); accessibility audit, performance gates, cross-OS matrix, first-run onboarding, string extraction (O5); license headers, `THIRD_PARTY_LICENSES`, secrets and history decision, community files, `TRADEMARK.md`, clean-clone build test, starter issues (O6); installers that are not code-signed, with checksums, build attestations, install instructions and an opt-in updater served from GitHub Releases (O7); privacy page, software notice, user docs and the landing page for open source (O8); release-candidate soak, then the go-public checklist (O9).
**Exit criteria:** zero known data-loss bugs; zero Blockers in the release-candidate checklist; the installers install on fresh machines by following `INSTALL.md`, including the operating-system warnings it describes; restore from a backup and import of an export file both work on a clean machine; gitleaks and trufflehog clean on the tree and on the history to be published; a stranger can build from the README alone; Notebarn runs no server for the app and no request leaves the app except the three opt-in kinds in ADR 0010.
**Risks:** people put off by the warnings on installers that are not code-signed, the history and secrets decision, a data-loss bug found late.
**Tag:** `v1.0.0`.

## Not planned

Online sync, cloud storage, teams and roles, real-time collaboration, shared libraries, publish to web, public API and MCP server, SAML SSO and SCIM, end-to-end encrypted workspaces, and (since 2026-12-09) **anything that costs money or needs an account**. These are not "later"; they are not on the roadmap. The features cut on 2026-12-09 (systematic review mode, the passage-support check, the Word and Google Docs add-ins, LaTeX mode, Git and Overleaf sync, email digests) are not built by the founder for v1.0; they become `help wanted` issues and may be built by contributors. The sync-ready columns (UUIDv7 ids, `workspace_id`, `hlc`, `deleted_at`) stay on every table because they cost nothing and keep the door open. The archived sync work is on tag `archive/phase-5-stage-c`. What would make us reconsider is in `docs/adr/0010-open-source.md` and, for the sync and paid-tier decisions, `docs/decisions/0010-free-offline-app-ai-only-paid.md`.

## Total

Remaining work is stages O1 to O9 (`docs/open-source-tracker.md`). Earlier estimates for Phases 7 to 9 (18–26 weeks) no longer apply: the hosted product, passage-support check, systematic review, LaTeX, Git sync and add-ins are cut. Do not scale the later stages (O4 to O9) down by the pace of the earlier phases: they depend on signing enrolment, checks on real documents in real apps on clean machines, a knowledgeable reader for the privacy page, and the founder's decisions (license, history, signing route, final go), none of which run at coding speed.

## Status board

| Phase | Status | Tag | Notes |
|---|---|---|---|
| 0 | Complete | `v0.1.0-landing` | Clean repo, Notion-style landing page on notebarn.in, Cloudflare Pages CI/CD. |
| 1 | Complete (2026-11-14) | `v0.2.0-foundation` | Tauri v2 shell, UI tokens/primitives, SQLite core + migrations, CI matrix, 5 spikes GO. |
| 2 | Complete (2026-11-16) | `v0.3.0-library` | Prompts 2.1–2.10 complete (library model, resolvers, table UI, import/export, PDF reader, unified search, browser connector, duplicate merge). |
| 3 | Complete with deferrals (2026-11-20) | `v0.4.0-editor` (set after merge) | Prompts 3.1–3.9 merged (archive PRs 36–archive PR 45). 93 of 107 tracker items verified, 14 deferred with owners (`docs/phase-3-tracker.md`). **Gate not evaluated:** 0 of 15 interviews (`docs/gate-phase3.md`). Missed budget: page open 412–449 ms vs 300 ms. Not verified: real-desktop hotkey and notification, macOS, first-ten-minutes user test. Numbers: `tools/phase3-exit-check.md`. Retro: `docs/phase-3-retro.md`. |
| 4 | Complete with deferrals (2026-11-22) | `v0.5.0-canvas` (set after merge) | Prompts 4.1–4.8 merged (archive PRs 57–archive PR 59); wrap-up on `phase-4/wrap-up`. 123 of 138 tracker rows verified, the rest open with owners (`docs/phase-4-tracker.md`). **Not verified:** anything on macOS (so 60 fps at 5,000 cards is Windows-only), the one-action highlight drag in the desktop app, saving exports in the real app, most new commands over the real Tauri bridge. Automated 58 fps gate failed at 55–57 fps on later runs (cause not proven). Gate decision from Phase 3 stands (founder decided to continue, 2026-11-21; interview evidence not on file). Numbers: `docs/phase-4-tracker.md`, `tools/phase4-exit-check.md`. Retro: `docs/phase-4-retro.md`. |
| 5 | Complete with deferrals (2026-11-30); **Descoped 2026-12-09, removed in O1** | `v0.6.0-accounts` (set after merge) | The hosted service for accounts; no sync (re-scoped 2026-11-23). archive PRs 63 to 83. Removed because nothing is paid; the record is in `docs/archive/phase-5-retro.md`. |
| 6 | Complete with deferrals (2026-12-03); **hosted parts removed in O1, BYOK AI stays** | `v0.7.0-ai` (set after merge) | AI with the person's own key: gateway and consent, search by meaning, grounded chat, reading help, matrix, writing and study tools, find-and-collect, safety suite, evaluation and cost report. archive PRs 90 to 105. 139 of 152 tracker rows Verified, 12 In progress and 1 Not started, each with an owner (`docs/phase-6-tracker.md`). First real evaluation: `gpt-5-mini`, 74.7 % citation accuracy, 28 of 29 unsupported questions declined. **Not verified:** macOS, the 1,000-PDF run, three actions' real cost, the founder's own groundedness verdicts. **Not done:** exit-check document. Version 0.7.0, audits and alpha guide done. Retro: `docs/phase-6-retro.md`. |
| 7 | Stages A and B merged (2026-12-08, 2026-12-09); rest is O2 | `v0.8.0-integrity` | Verification, retraction monitoring, source-quality hints and the pre-submission checklist are built. O2 adds discovery and in-app follows and a small evaluation set. 7.7 (passage-support check) and 7.8 (systematic review) are Descoped. |
| 8 | Planned as "Phase 8 lite" (O3) | `v0.9.0-writing` | Citation engine, manuscript mode, DOCX, PDF and Markdown export, reference-list checker. LaTeX, Git and Overleaf sync, spike S6 and the add-ins are Descoped. |
| 9 | Planned (O4 to O9) | `v1.0.0` | Security, backups, export and import, quality, open-source readiness, release engineering, privacy page and docs, release-candidate soak, then the public release. |
| O0 | In review (2026-12-09) | n/a | Open-source decision (`docs/adr/0010-open-source.md`), license audit, secret scan, tracker. License and history decisions recorded 2026-12-09; awaits merge. |

Old tags `v0.6.0-sync` and `v0.10.0-teams` and old Phase 10 are not used.
