> **Superseded for Phase 5 onward (2026-11-23).** Phase 4 (Canvas) below is still valid. The sections for Phases 5 to 10 are **obsolete**: scope changed to a free offline app where AI is the only paid feature, with no online sync, teams or enterprise work (ADR 0009 and ADR 0010). Use `prompts/07-phases-5-to-9-outline.md` for Phases 5 to 9, `docs/pricing.md` for plans, and `prompts/commands/README.md` for the commands. Do not build from the old Phase 5 to 10 text.

# Phases 4–10 — Prompt Pack (condensed)

These prompts are deliberately shorter than Phases 0–3. By the time you reach them the real codebase will differ from today's assumptions, and detailed prompts written now would be partly wrong.

**How to use this file**
1. Before each phase, paste the phase section below into the agent with this instruction: *"Read AGENTS.md, docs/02-tech-stack.md, docs/04-roadmap.md, docs/spikes/SUMMARY.md and the current repo. Expand this phase into numbered prompts in the same format as prompts/03-phase-3-editor-databases.md (goal, branch, requirements, commits, acceptance). List where the repo contradicts this outline. Save the result to prompts/0X-phase-N-<name>.md and commit it as `docs(prompts): expand phase N prompts`. Do not start building."*
2. Review the expanded prompts, then run them one at a time using the same conventions as earlier phases (branch per prompt, Conventional Commits, push, no merge by the agent).
3. At the end of each phase run the exit check and tag the release.

**Common rules (all phases):** read AGENTS.md first; tests with every behavior change; performance budgets from docs/02-tech-stack.md; accessibility floor from docs/03-design-system.md; no new telemetry; document every new dependency (license, maintenance); never commit secrets.

---

## Phase 4 — Canvas (4–6 weeks)

**Goal:** Heptabase-style thinking surface on the same data.

**Build in this order**
1. Canvas data model: `canvas`, `canvas_item` (card, note, reference, highlight, image, database view, section, sticky, shape, text), connectors with labels and arrow types, z-order, groups; nested canvases. Yjs for item text content; row-level fields for geometry.
2. Rendering engine using the approach chosen in spike S1: viewport with spatial index, DOM cards virtualized, connectors on canvas/WebGL, minimap, zoom to fit, snap and align guides. Budget: 60 fps pan/zoom at 5,000 cards.
3. Interactions: drag/resize/multi-select/lasso, copy/paste, duplicate, group/ungroup, lock, auto-align, keyboard nudge, undo/redo, connector creation by dragging from card edge, connector rerouting.
4. Sources into canvas: drag a highlight from the reader or annotation sidebar to create a linked card; drag a reference from the library; drag a page; "Add all highlights from this paper"; cards show source chips and open the PDF at the exact page.
5. Sections with titles and colors, collapse/expand, "arrange section as grid/list/mind map", auto-layout suggestions (clustering by tags/links; accept or reject).
6. Multiple views of the same data: open any selection as table or graph; "Canvas from collection".
7. Export: PNG, PDF, SVG, and Markdown outline of sections and cards.
8. Presentation mode (optional if time): walk through sections as slides.

**Acceptance:** drag a highlight from the reader onto a canvas to create a linked card in one action; 5,000-card benchmark met on both OSes; reload restores exact layout; deleting a source marks cards "source missing", never deletes them.

**Risks:** webview performance, undo/redo across geometry and text edits, large nested canvases. Tag: `v0.5.0-canvas`.

---

## Phase 5 — Sync, accounts, billing (8–10 weeks)

**Goal:** the paid foundation. This is the highest-risk phase; protect time for testing.

**Build in this order**
1. `apps/api` on Workers: Hono + Zod, environment config for local/dev/prod via Wrangler, D1 schema and migrations with drizzle-kit, structured logging, error envelope, rate limiting, request IDs.
2. Auth with **Better Auth**: email + password with verification, Google sign-in, passkeys, 2FA (TOTP), session handling, bearer tokens for the desktop app, device list and revoke. Desktop sign-in through the system browser with a `notebarn://auth` deep link; tokens stored in the OS keychain. Enable only the plugins you need. Review the library's security advisories before and during the build.
3. Email sending behind an interface (`Mailer`): Cloudflare Email Service as the first implementation; templates for verification, password reset, receipts. Deliverability test plan (SPF, DKIM, DMARC) in docs.
4. Sync protocol (docs/sync-protocol.md first, reviewed by me): workspace, device ids, HLC, op log for row-level changes, Yjs update streams, snapshots, blob manifests, tombstones, compaction, schema version negotiation, backpressure.
5. Durable Object per workspace: WebSocket hibernation, authenticated connections, Yjs room for each page/canvas document, op log append, periodic snapshots to R2, per-connection limits, idempotent message handling, metrics.
6. Blob sync: content-addressed uploads to R2 via presigned URLs, resumable multipart, dedupe by hash, quotas per plan, background transfer manager in Rust with pause/resume and bandwidth setting.
7. Desktop sync client (Rust): queue, retry with backoff, offline detection, conflict policies from the S5 spike, sync status UI (idle, syncing, offline, error with details), "sync now", per-workspace enable.
8. Version history restore on the server for pages (retention by plan), account deletion and data export endpoints.
9. Optional end-to-end encrypted workspaces: client-held key (derived from a passphrase + recovery key), SQLCipher locally, encrypted blobs and Yjs updates; document the tradeoffs (no server-side search or AI for that workspace).
10. Billing with Razorpay: plans (Free, Pro, Team), Subscriptions API, checkout, webhooks with signature verification, idempotency keys, plan limits (storage, AI credits), proration rules, failed-payment grace period, GST invoices, cancel/resume, student verification flow. Lapse behavior: library fully usable and exportable; sync pauses with a clear message.
11. Updater service: signed update manifest served from a Worker, binaries on R2, staged rollout percentage, rollback.
12. Admin basics: internal admin page (separate auth) to look up an account, plan, usage; every admin action audit-logged.
13. Ops: staging and production environments, secrets management, backups of D1 (scheduled exports to R2), uptime checks, runbook docs/ops.md.

**Acceptance:** automated tests: two devices edit the same note and the same reference field offline, reconnect, converge deterministically with no loss; interrupted blob upload resumes; webhook replays don't double-charge or double-credit; a lapsed subscription leaves the library usable and exportable; load test of 1,000 concurrent sync connections on staging with results recorded.

**Risks:** sync correctness, Durable Object limits and cost, auth security, billing edge cases. Tag: `v0.6.0-sync`. Secrets and certificates must exist before release builds (see docs/release-signing.md).

---

## Phase 6 — AI (6–8 weeks)

**Goal:** AI that earns trust: grounded, cited, controllable, cheap enough to sell.

**Build in this order**
1. Provider abstraction `LlmProvider` (chat, embeddings, structured output) with implementations for managed AI (through the Worker proxy) and bring-your-own-key (direct from desktop; keys in the OS keychain; never sent to our servers). Settings: provider choice, model choice, key test, per-workspace AI on/off, per-document "no AI" flag that blocks any AI access to that content.
2. Managed AI proxy: Worker validates session and plan, meters credits atomically (Durable Object counter), enforces per-minute and per-day limits, logs usage without storing prompt or content, handles provider failures and fallbacks, and exposes a usage endpoint for the UI meter.
3. Local embeddings: small ONNX model in Rust (optional download with checksum), chunking by page/paragraph with overlap, vectors in sqlite-vec, incremental indexing, rebuild tool. Hybrid search = BM25 + vector (plug into `SearchProvider`).
4. Grounded chat: scope selector (this paper, a collection, a canvas, a page, the whole library); retrieval with page-level provenance; answers must cite chunks as `{item, page, annotation?}` chips that open the source; refuse or say "not supported by your sources" when retrieval is weak; show retrieved passages on demand; conversation history stored locally.
5. Reading help: summary, key claims, methods and limitations, explain a selection, glossary, "what does this paper cite that I don't have".
6. Literature-review matrix: AI fills database columns (Research question, Method, Sample, Findings, Limitations) with each cell linked to its source passage; every cell is editable and shows a "AI-generated, check source" marker until the user confirms.
7. Writing help: rewrite, shorten, change tone, outline, translate; never inserts citations the library doesn't contain; "AI-free" documents blocked.
8. Study tools: flashcards and quizzes from highlights, spaced-repetition scheduler.
9. Agents: "find and collect" (searches OpenAlex/Semantic Scholar from a prompt, proposes candidates into a staging database for the user to accept); long tasks run through Queues with progress and cancel.
10. Cost and safety: prompt injection defenses for retrieved text (treat sources as data), PII-free logs, per-user credit caps, abuse detection, test suite of adversarial PDFs.
11. Evaluation harness: a labeled set of questions over sample libraries; track groundedness (answer claims supported by cited passages), citation accuracy, refusal rate; run in CI on prompt or model changes; results in docs/ai-evals.md.

**Acceptance:** every answer shows page-level sources; unsupported questions are declined; BYOK traffic never touches our servers (verified by network inspection); credit metering has no double-spend under concurrent requests; eval scores recorded and reviewed.

**Risks:** hallucination, cost overruns, prompt injection through PDFs. Tag: `v0.7.0-ai`. University pilot begins after this phase.

---

## Phase 7 — Integrity and discovery (6–8 weeks)

**Goal:** the differentiator (trustworthy citations) plus the discovery loop.

**Build in this order**
1. Reference verification: existence check against Crossref/OpenAlex/PubMed/arXiv, metadata comparison (title, authors, year, venue, DOI) with field-level diffs and a similarity score; statuses: Verified, Details differ, Not found, Possibly hallucinated.
2. Retraction and correction monitoring: use retraction datasets from Crossref and other open sources; periodic re-check in the background; alerts in a notifications center with links to the affected pages.
3. Passage-level support check (flag-only): for each citation in a document, retrieve candidate passages from the cited paper (if the PDF is in the library) and ask the model whether the passage plausibly supports the sentence; output "Supported / Weakly supported / Not found / No PDF to check" with the passage shown; never present as a verdict; make every flag dismissible with a remembered reason.
4. Source-quality hints: predatory-journal lists (use openly licensed sources only; show source and date), preprint-versus-published status, duplicate-source detection.
5. Pre-submission checklist: missing citations (sentences with claim patterns but no citation), unused references, inconsistent styles, dead links/DOIs, missing fields for the chosen style.
6. Discovery: related papers from the citation graph (OpenAlex), "cited by / references" explorer with graph view, seed-paper expansion, "missing from my library" suggestions; saved searches and follows (authors, topics, seed papers) with a feed; email/in-app digests through Cron + Queues.
7. Systematic review mode: protocol page, import search results, deduplicate, screening queues (title/abstract then full text), include/exclude with reasons, dual-reviewer conflicts (single-user mode first), PRISMA flow diagram generator, export of included studies.
8. Evaluation: build a labeled test set of citations (real, altered, fabricated); measure precision/recall for existence and support checks; publish numbers internally in docs/integrity-evals.md; set the threshold below which a check ships as "beta".

**Acceptance:** on the labeled set, existence and metadata checks meet the targets you set after the first measurement; every flag explains why; false flags dismiss in one click; retraction alerts reach the user within the configured schedule.

**Risks:** false confidence, API rate limits, licensing of third-party lists. Tag: `v0.8.0-integrity`.

---

## Phase 8 — Writing and citations (10–14 weeks)

**Goal:** finish the paper in Notebarn or the user's usual editor.

**Build in this order**
1. Real citation engine: citeproc-rs (or citeproc-js) with the CSL styles repository; locale support; style picker with search and preview; custom style import; correctness tests against known outputs for APA, MLA, Chicago, IEEE, Vancouver, Harvard, Nature, and your top 20 styles; replace the temporary `CitationFormatter` from Phase 3.
2. Manuscript editor mode: document structure outline, auto-numbered figures/tables/equations, cross-references, word-count goals, comments and suggestions-ready, track "cited sources" panel, journal and thesis templates (own content).
3. Export: .docx (using the `docx` library, with real Word citation fields only if achievable; otherwise formatted text plus bibliography), PDF, LaTeX (+ `.bib` from the library), Markdown, HTML; test with a 60-page thesis of 300 references in three styles.
4. LaTeX mode: Tectonic-based compile per the S4 decision, split editor/preview, BibTeX/BibLaTeX sync from the library, templates, error panel with jump-to-line, project export to a Git-friendly folder.
5. Overleaf/Git sync: push/pull a project to a Git remote the user owns; document Overleaf's Git integration constraints.
6. Word add-in (Office.js): insert, edit, refresh citations and bibliography from the library; works with the desktop app via the bridge if feasible, else via the cloud API (paid); handle styles, locale, and field updates; test on Word for Windows, Mac, and web; prepare for Microsoft AppSource review early.
7. Google Docs add-on (Workspace add-on): same features through the cloud API; Google OAuth verification process started early (it takes time); document scopes minimization.
8. Reference-list checker integrated with Phase 7 checks.

**Acceptance:** a 60-page, 300-reference thesis exports to Word and LaTeX with correct bibliographies in three styles; add-ins insert and refresh citations reliably across the supported Office versions; compile works fully offline.

**Risks:** add-in review timelines, Office quirks, CSL edge cases, localhost restrictions. Tag: `v0.9.0-writing`.

---

## Phase 9 — Teams and enterprise (8–12 weeks)

**Goal:** labs and institutions.

**Build in this order**
1. Workspace members and roles (owner, admin, editor, commenter, viewer); page-level permissions and inheritance; guest access; link sharing with expiry and password; permission-change audit.
2. Real-time collaboration: Yjs awareness (presence, cursors, selection colors), conflict-free editing in pages and canvases, offline merge, comment threads, mentions, suggestions mode, notifications (in-app + email digests), activity feed.
3. Shared libraries: group libraries with roles, shared collections, attachment storage quotas per workspace, "copy to my library" semantics.
4. Publish to web: public read-only pages served by a Worker from R2/D1 snapshots; custom domain per workspace (later); robots control; unpublish; no indexing by default.
5. Admin console (web app on Pages + Workers): members, roles, usage, billing, audit log viewer, export, retention settings, domain verification.
6. SAML SSO and OIDC for institutions (verify what Better Auth supports in the version you use, and whether a plugin is community-maintained; review its security posture), SCIM provisioning, enforced 2FA policy, session controls.
7. Audit logs (security-relevant events, immutable, exportable), data-retention controls, legal hold flag, data residency options (describe what Cloudflare can and cannot guarantee; verify current features before promising anything), DPA template.
8. Public API (REST, versioned, token auth, rate limits, OpenAPI spec), webhooks (signed), MCP server so users' own AI tools can query their library (read-only by default; scoped tokens; no write access without explicit opt-in), plugin system v1 (sandboxed, permissioned, local-only first).

**Acceptance:** 10 simultaneous editors on one page without conflicts; permission changes effective within seconds; audit log covers all security events; SSO login works against at least two identity providers in testing; API and MCP tokens are scoped and revocable.

**Risks:** real-time correctness at scale, permission model bugs (the most dangerous class), SSO edge cases. Tag: `v0.10.0-teams`.

---

## Phase 10 — Hardening, beta, launch (8–12 weeks)

**Goal:** public launch with confidence.

**Workstreams**
1. **Security:** threat model (docs/threat-model.md), dependency audit, secrets audit, third-party penetration test (budget for it), fix and retest, security.txt and disclosure policy, bug bounty (optional).
2. **Reliability:** load tests for sync, AI proxy, and auth; chaos tests (kill connections mid-sync, corrupt a blob, full disk, clock skew); backup/restore drills for D1, R2, and local libraries; disaster-recovery runbook with measured recovery times.
3. **Data safety:** migration fuzzing (upgrade from every released schema version), automatic pre-migration backups verified, crash recovery tests, integrity-check UX.
4. **Quality:** accessibility audit with real assistive tech; localization pass (UI strings catalog; at least one non-English locale as a test); performance regression suite in CI against the budgets in docs/02-tech-stack.md; cross-OS QA matrix (macOS versions, Windows 10/11, display scaling, high-DPI, dark mode).
5. **Release engineering:** signed and notarized installers, auto-update with staged rollout, update rollback tested, crash reporting (opt-in) via your own endpoint, diagnostics bundle, release checklist.
6. **Legal and compliance:** terms, privacy policy, DPA, cookie/consent (website), data-deletion process with SLAs, subprocessors list, export-on-request process, India data-protection obligations and any institutional requirements reviewed by a lawyer, third-party license notices in-app.
7. **Product:** onboarding polish, in-app help and docs site (Cloudflare Pages), changelog page, status page, support inbox and process, pricing page, student verification, referral or lab-invite mechanism.
8. **Beta and pilot:** pilot with at least 50 users; measure activation, weekly retention, crash-free sessions (target above 99.5%), sync conflict reports, AI satisfaction, verification false-flag reports; weekly triage meeting; ship fixes weekly.
9. **Launch:** launch site rewrite (replace the coming-soon page with the real product page, real screenshots, pricing, download buttons), comparison pages (Notebarn vs Zotero, Mendeley, Heptabase), founder story, communities and university library outreach, launch checklist with a go/no-go meeting.

**Acceptance:** zero known data-loss bugs; all legal documents live; penetration-test findings resolved or accepted with rationale; pilot metrics meet the thresholds you set at the start of the phase; signed installers install cleanly on fresh machines without OS warnings. Tag: `v1.0.0`.
