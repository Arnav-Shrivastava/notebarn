# Phase 7 audit: repository state and prompt reconciliation (Integrity and discovery)

> **Scope change on 2026-12-09 (`docs/adr/0010-open-source.md`):** sub-prompts 7.7 (passage-support check) and 7.8 (systematic review) are Descoped, 7.5, 7.6 and 7.9 continue in reduced form as stage O2, and there are no email digests. `docs/open-source-tracker.md` is the live tracker for what remains; this file is the record of stages A and B.

- **Audit date**: 2026-12-04
- **Branch**: `docs/phase-7-reconcile`
- **Scope**: reconcile Phase 7 (Integrity and discovery) in `prompts/07-phases-5-to-9-outline.md` (section "Phase 7: Integrity and discovery") with the code that exists after Phase 6. Nothing was built.
- **Read first**: `AGENTS.md`, `docs/02-tech-stack.md`, `docs/03-design-system.md`, `docs/04-roadmap.md`, `docs/pricing.md`, `docs/spikes/SUMMARY.md`, `docs/phase-3-audit.md` to `docs/phase-6-audit.md`, `docs/phase-3-tracker.md` to `docs/phase-6-tracker.md`, `docs/phase-6-retro.md`, `prompts/commands/phase-07-integrity-commands.md`, `prompts/06-phase-5-accounts-billing.md`, `prompts/08-phase-6-ai.md`. There are no Phase 1 or 2 audit or tracker files.
- **Output**: `prompts/09-phase-7-integrity-discovery.md` (the prompts, with "Proposed changes for founder decision" at the end) and `docs/phase-7-tracker.md` (the tracker).

How to read this file: a statement with a path, a line or a command was checked in the repo on `main` at `archive@f5c0bff` (archive PR 107 merged; tag `v0.7.0-ai` exists; every manifest says 0.7.0). Statements about public services were read on 2026-12-04 from the pages named in section 9; **a statement marked "not verified" was not read or not run**. Nothing was run against Crossref, OpenAlex, PubMed, arXiv, DOAJ, GitLab or doi.org: no request was sent to any of them from the app.

IDs used below and in the prompts and tracker: contradictions `C-n.m` (n is the outline item, 0 for the whole phase), risks `R-n`, founder prerequisites `F-n` (numbering continues from Phase 6: F-30 onward are new), proposals `P-n` (new numbering for Phase 7, defined at the end of `prompts/09-phase-7-integrity-discovery.md`).

---

## 1. Executive summary

1. **Nothing of Phase 7's checks exists.** There is no reference verification, no retraction data, no source-quality list, no pre-submission checklist, no citation explorer, no follows, no passage-support check and no systematic-review code. A grep for `retract`, `verification`, `hallucin`, `doaj`, `prisma`, `screening` in `apps/` and `packages/` finds only the words in comments and tests. Every outline item is a create. What exists are **parts** that Phase 7 reuses (section 2): the identifier resolvers, a title search of OpenAlex, "what this paper cites that I don't have", duplicate detection and merge, the page link index with citation sentences, the embeddings and retrieval of Phase 6, the AI gateway, the background worker, a link graph view, and the importers and exporters.
2. **The outline's central network rule cannot be met with what exists.** The outline says calls go to public services "only on the user's action or a setting they turn on; the Settings page lists exactly which hosts and what is sent". Today: the metadata settings (`get_resolver_settings`, `save_resolver_settings`, seven providers all on by default, a contact email defaulting to `hello@notebarn.in`) are registered as IPC commands but **have no wrapper in `lib/ipc.ts` and no Settings screen at all**; the only list of hosts is two lines in the AI tab (`ai.hosts_openai`, `ai.hosts_openalex`), and the second says "the contact email in your settings", which the person cannot see or change. At least five places build a `ReqwestTransport` with a hard-coded or default address (`commands/mod.rs:390`, `:408`, `:461`, `:507`, `:533`, `:1051`, `ai/collect/job.rs:65`), and `find_open_access_pdf` and `reader/open_access.rs:115` send `hello@notebarn.in` to Unpaywall whatever the settings say. Phase 7 therefore starts with a central host registry, a real "Online lookups" settings tab and a structure test (C-0.8, 7.1).
3. **The shared contact email is now a real problem, not a style point.** Crossref's 2026-07-21 change applies rate limits **by email address**, and says that people who share an address share the limit. Every Notebarn user currently sends the same `mailto=hello@notebarn.in` to Crossref and OpenAlex, so all users would share one polite-pool allowance (10 requests per second for DOI lookups, 3 per second for queries), and Crossref may contact the founder about anyone's traffic. The prompts send **no** email by default and a person's own address only if they type one (P-3; C-0.9). Unpaywall requires an address and keeps the shared one (the only call that does), and the Settings page says so.
4. **OpenAlex changed from "polite pool" to a dollar budget, and the code predates it.** Read on 2026-12-04: a key is optional; with no key the free budget is **$0.10 a day**, with a free key **$1 a day** (per key, resets at midnight UTC); a lookup of one work by DOI is free, a filtered list costs $0.0001 per request, a search costs $0.001 per request. The code sends no key and still sends `mailto`, which the pages read do not mention (C-0.10). A 300-reference check that has to search by title for 100 of them would spend the whole keyless day. The prompts add an optional key in the OS keychain (never shared, never sent to our servers), cost accounting from the response headers, an estimate before each batch and a clear "today's free allowance is used up" state that is never reported as "Not found".
5. **Crossref's limits in the code are wrong.** `resolvers/rate_limiter.rs` allows Crossref one request every 20 ms ("polite pool allows ~50 req/sec"). The page read on 2026-12-04 says: public 5 per second for one-record lookups and **1 per second for queries and filters**, concurrency 1; polite 10 and 3 per second, concurrency 3. A 429 means over the limit, 403 means blocked. The limiter also has no concurrency limit and does not read `x-rate-limit-*` headers. Fixed in 7.1 (C-0.11).
6. **Title search for existence checks does not exist, except at OpenAlex.** Resolvers look up by identifier only. `resolvers/search.rs` searches OpenAlex works by words (built for Phase 6's find-and-collect). A reference with no DOI (books, theses, many conference papers, and every hallucinated reference) has no existence check today: Crossref `query.bibliographic`, PubMed `esearch`, arXiv `search_query` are all new (C-1.2).
7. **There is no notification centre.** `reminder_scheduler.rs` shows operating-system notifications for task reminders; `lib/notifications.ts` only handles permission. Nothing stores notifications or shows a list. 7.2 and 7.6 both need one: it is built in 7.2 (C-2.2).
8. **"Openly licensed predatory-journal lists" probably do not exist.** Read on 2026-12-04: Beall's list (archive), Predatory Journals (`predatoryjournals.org`) and Retraction Watch's Hijacked Journal Checker all state **no licence**; copying them into an app is not safe. The only openly licensed list found is DOAJ's journal CSV (CC0 waiver), which is a list of **vetted** open-access journals, not of bad ones, and "not in DOAJ" says nothing about quality. The prompts bundle no predatory list, use DOAJ only as a neutral positive fact, and let a person import a list with its own name, source and date (C-3.1, P-6). Founder may ask the owners for permission (F-32).
9. **The retraction data has a good source, with one unread licence.** Retraction Watch's database is public through Crossref (a daily-updated CSV in a GitLab repository, and in the REST API as `update-to` / `updated-by`); OpenAlex carries `is_retracted` (CC0, from the same source plus Crossref and PubMed). The repository's `README` and `LICENSE` could not be read (the page needs JavaScript); the Crossref page asks for a citation but states no licence. **The build agent must read the licence before bundling or using it** and stop if it forbids use in an app (C-2.1, F-31). Using a downloaded copy also keeps the person's reading list on the computer, which per-DOI lookups would not.
10. **Citation style is a global browser-storage setting with four styles.** `lib/citationStyle.ts` keeps one style in `localStorage` (`apa`, `ieee`, `chicago`, `nature`); there is no per-document style, and `@notebarn/citations` is a lightweight formatter that Phase 8 replaces with citeproc. "Missing fields for the chosen style" and "inconsistent styles" in the pre-submission checklist therefore mean: the current global style, and a field-requirement table for those four. Phase 8 replaces the table (C-4.1, C-4.2).
11. **The text layer is lossy and 7.7 depends on it.** Phase 6's retro: `lopdf` drops ligature glyphs; only 3 of 8 matrix quotes were found on the page text. The passage-support check judges a sentence against extracted PDF text, so some "Not found" results will be extraction failures. 7.7 measures this and says so in the UI and in `docs/integrity.md` (C-7.4, R-7, P-13).
12. **Duration.** Outline: 6 to 8 weeks. Roadmap (re-estimated 2026-12-03): 2 to 4 weeks. The roadmap is newer and wins (C-0.1). The prompts do not depend on either number.

---

## 2. What earlier phases built that Phase 7 uses

| Piece | Where | State | What Phase 7 does with it |
|---|---|---|---|
| Identifier resolvers: Crossref, OpenAlex, arXiv, PubMed, Open Library, Google Books, Unpaywall | `src/resolvers/providers/*.rs`; `resolve_identifier_with_transport` in `resolvers/mod.rs` | Built (Phase 2). By identifier only. Semantic Scholar removed (archive PR 95) | Verification by DOI, arXiv id and PMID reuses them and their cache. They are extended, not duplicated |
| Transport and rate limiter | `resolvers/transport.rs` (`Transport` trait, `ReqwestTransport`, `MockTransport`), `resolvers/rate_limiter.rs` | GET only; one delay per host; retries 429 and 5xx with back-off; user agent `Notebarn/<version> (mailto:<email>)` | Needs per-kind limits, concurrency, response headers, an optional header for keys (C-0.11) |
| Resolver cache | `resolvers/cache.rs`, table `metadata_cache` (7-day TTL, successes only) | Built | Reused for discovery responses; a 404 is never cached, so "Not found" is re-asked each time |
| Metadata queue | `queue/mod.rs`, table `metadata_queue`; IPC `process_metadata_queue` | Built, **never called from the UI** (grep `processMetadataQueue` finds nothing) | Not used. Verification has its own job type |
| OpenAlex works search and DOI lookup | `resolvers/search.rs` (`search_works`, `lookup_doi`), tidy text via `ai::safety::plain_text` | Built (Phase 6, 6.8) | Reused by verification (title search) and discovery; its comment says it needs no key |
| "What this paper cites that I don't have" | `cited/mod.rs`; IPC `find_cited_references`, `compare_listed_references`, `add_cited_reference` | Built (Phase 6, P-18: free, "Phase 7 reuses it") | 7.5 extends it (cited-by, related, whole library) and keeps its compare and add logic |
| Duplicate detection and merge | `db/duplicates.rs` (`detect_duplicates`, `merge_references`, `undo_merge`, dismissals), tables `duplicate_dismissal`, `merge_log` | Built (Phase 2). Benchmark: under 5 s on 20,000 items | 7.3 "duplicate-source detection" reuses it and adds preprint and published pairs. Not rebuilt |
| Reference model | `reference` (doi, arxiv_id, pmid, isbn, publication_title, date, `extra_fields` JSON, `status` = reading status), `creator` (orcid), `reference_identifier`, `reference_relation` (`related`, `cites`, `cited-by`, written by nothing today) | Built | `reference.status` is the reading status, **not** a verification status (C-1.1). `reference_relation` can hold `preprint-of` |
| Link index with citation sentences | `db/links.rs`, table `link` (`link_type` `citation`, `label`, `context` = surrounding text), IPC `sync_page_links`, `get_backlinks`, `list_broken_links`, `get_graph_data` | Built (Phase 3) | The sentence around each citation is already stored: 7.4 and 7.7 read it instead of parsing documents again |
| Citation node and bibliography | `components/editor/research/CitationNode.tsx` (attrs `referenceId`, `locator`, `annotationId`, `attachmentId`, `pageNumber`, `fallbackLabel`), `BibliographyBlock.tsx`, `researchIndex.ts` | Built (Phase 3). A deleted source shows `fallbackLabel` and "missing" | 7.2 adds a retraction warning to the chip; 7.4 lists missing and unused citations |
| Citation formatter | `packages/citations` (`formatter.ts`, four styles) and `lib/citationStyle.ts` (global, `localStorage`) | Built; Phase 8 replaces it with citeproc | Field-requirement table for the four styles (C-4.2) |
| Link graph view | `components/graph/GraphCanvas.tsx`, `GraphView.tsx`, `LocalGraph.tsx`, `useGraphData.ts`; 5,000 nodes about 60 fps (Phase 3) | Built; fed by `get_graph_data` (pages and links) | 7.5 reuses the canvas for a citation neighbourhood. Whether it takes arbitrary nodes and edges must be read first (C-5.3) |
| Embeddings, hybrid search, retrieval | `src/search/`, `ai/retrieval.rs` (`retrieve(db, runtime, workspace_id, Scope::Paper{..}, question, limit) -> Passage {page_number, text, score, ...}`), `search_pdf_pages` (FTS) | Built (Phase 6); free, local | 7.7 finds candidate passages in the cited paper's PDF with it, falling back to FTS when the model is not ready |
| AI gateway and feature registry | `ai/gateway.rs`, `ai/features.rs` (ids `sample`, `chat`, `reading`, `explain`, `references`, `matrix`, `writing`, `study`, `collect`), Worker `apps/api/src/ai/features.ts` (must match; a test reads the Rust file), `tests/ai_structure_tests.rs`, `ai/safety/`, `tests/ai_eval/` | Built and Verified (Phase 6) | 7.7 adds one feature (`support`) through the gateway. No second path |
| Batch AI jobs with preview | Matrix fill (6.6): batch preview with share line, one grant per run, job with progress and cancel | Built | 7.7 reuses the pattern for "check every citation on this page" |
| Background worker | `queue/background.rs`, `queue/worker.rs`, `queue/control.rs` ("Pause background work"), table `background_job`; `runnable_job_types_with(embedding_ready, ai_ready)` | Built (Phase 6, 6.3) | User-started batches (verification, link check, library-wide discovery) run as jobs with progress and cancel |
| Task reminder loop | `reminder_scheduler.rs` (15-second thread), `tauri-plugin-notification`, `lib/notifications.ts` | Built (Phase 3) | The model for "while the app is open" timers. Not a notification centre |
| Importers and exporters | `importers/`: BibTeX, RIS, CSL-JSON, EndNote XML, DOI list, Zotero; `exporters/`; IPC `preview_import`, `execute_import`, `export_library` | Built (Phase 2) | 7.8 import of search results and export of included studies. **No MEDLINE (`.nbib`) importer** (C-8.2) |
| Databases and the literature-review matrix | `db/databases.rs`, views (table, board, list, gallery, calendar, timeline), `db/literature_review.rs` | Built (Phase 3) | 7.8 screening can reuse the board view idea, but records live in their own tables (P-14) |
| Local search and saved searches | `search_unified`, `saved_search`, `recent_search`, `search/saved_searches.rs` | Built (Phase 2), local only | **Name clash**: outline 7.6 "saved searches" means online searches that find new papers. The prompts call them follows and keep local saved searches as they are (C-6.1) |
| OS keychain | `keyring` 4.2.0, `ai/keys.rs`, `account::SecretStore` | Built | OpenAlex key entry `openalex_api_key` |
| Settings modal | `components/settings/SettingsModal.tsx` tabs: appearance, library, import, workflow, account, ai, search, connector, backups, shortcuts, about | Built | New tab "Online lookups" (C-0.8) |
| i18n | `lib/i18n.ts` (`messages`, `MessageKey`) | Built | Every new string goes through it; sentence case |
| `packages/ui` | primitives plus `usage-meter.tsx` (Phase 6) | Built | A notification list, a status badge with icon and text and a "why" disclosure are new; build in `packages/ui` with tests |
| Evaluation harness | `tests/ai_eval/` (`rig.rs`, `metrics.rs`, `thresholds.json`, `samples.json`, labelled questions), `tools/ai-eval/fetch-samples.mjs`, `.github/workflows/ai-eval.yml`, `docs/ai-evals.md` | Built (Phase 6) | 7.9 follows the same shape for integrity (`tests/integrity_eval/`, `docs/integrity-evals.md`) |

---

## 3. Database migrations and tables

### Desktop (SQLite, Rust owns it)

Migrations `0001` to `0021` in `apps/desktop/src-tauri/migrations/`, registered in `src/migrations/mod.rs`; `migrations/backup.rs` backs up before any migration above version 1. **Next desktop migration: 22.** The outline gives no numbers. The prompts assign them per prompt so two stages never take the same number:

| Number | Prompt | Tables (all with UUIDv7 id, `workspace_id`, `created_at`, `updated_at`, `deleted_at`, `hlc`) |
|---|---|---|
| 22 | 7.1 | `reference_verification`, `integrity_dismissal` (shared by every check) |
| 23 | 7.2 | `app_notification` (the notification centre), `retraction_alert` |
| none | 7.2, 7.3 | The retraction list and the journal lists are **derived per-device files** in the library folder (`index/retractions.sqlite`, `index/journals.sqlite`), like `index/embeddings.sqlite` (Phase 6 P-14): rebuilt if missing, never needed to start the app |
| 24 | 7.3 | `reference_source_note` (added during Stage B on 2026-12-08: the Library column and filter, and what a lookup said about a published version, need it) |
| 25 | 7.4 | `link_check` (cache of checked addresses) |
| 26 | 7.6 | `follow`, `feed_item` |
| 27 | 7.7 | `citation_support_check` |
| 28 | 7.8 | `review_project`, `review_search`, `review_record` |
| none | 7.5, 7.9 | 7.5 caches OpenAlex answers in `metadata_cache`; 7.9 adds no table |

Existing tables that matter: `reference`, `reference_identifier` (types doc'd as `doi`, `arxiv`, `pmid`, `isbn`; free text, so `issn` needs no migration), `reference_relation`, `creator`, `attachment` (`content_hash`, `text_extraction_status`), `pdf_page_text`, `link` (with `context`), `page`, `page_yjs_*`, `metadata_cache`, `metadata_queue`, `background_job`, `duplicate_dismissal`, `merge_log`, `saved_search`, `settings` (global rows have `workspace_id` NULL; `get_global_flag` / `set_global_flag` in `db/settings.rs`), the `ai_*` tables, `study_*`, `collect_run`. There is **no** table named `citation_check` although `docs/02-tech-stack.md` lists it as a core entity (C-0.6): the prompts use the names above and 7.1 corrects that line.

ISSN: not an indexed column and not captured by the Crossref or OpenAlex resolvers; only Zotero imports carry it in `extra_fields`. 7.3 captures it into `reference_identifier` (C-3.3).

### Server (D1, `apps/api/drizzle/`)

`0000_initial` to `0008_ai_proxy`. **Phase 7 adds no D1 migration.** 7.7 adds one hosted feature id to `apps/api/src/ai/features.ts` (data, with the test that ties it to the desktop registry); the Worker must then be deployed to staging for a hosted run (F-34).

---

## 4. IPC commands

`lib.rs` registers **276** commands (212 at the Phase 6 audit; Phase 6 added about 60). Each has a typed wrapper and a browser mock in `lib/ipc.ts`, **except `get_resolver_settings` and `save_resolver_settings`, which are registered and have no wrapper** (section 1 item 2). Types are generated by `ts-rs` into `packages/core/src/generated/types.ts`.

Relevant: `resolve_identifier`, `add_item_by_identifier`, `process_metadata_queue`, `list_metadata_jobs`, `find_open_access_pdf`, `download_open_access_pdf`, `find_cited_references`, `compare_listed_references`, `add_cited_reference`, `add_collect_candidates`, `detect_duplicates`, `dismiss_duplicate`, `list_duplicate_dismissals`, merge commands, `sync_page_links`, `get_backlinks`, `list_broken_links`, `get_graph_data`, `check_attachment_status`, `preview_import`, `execute_import`, `export_library`, `search_unified`, saved and recent search commands, background job commands, `check_my_plan`, the `ai::commands::*` family.

**Phase 7 needs about 40 new commands**: verification (run, status, apply a value, cancel), online-lookup settings (get, set, key save and delete, host list), retraction list (status, download, remove, check now), notifications (list, mark read, dismiss), dismissals (set, clear, list), source hints, journal list (download, import, remove), checklist (run, locate), link check, explorer (references, cited by, related, expand, missing from library), follows (create, list, check now, feed list and state), passage-support (plan, run, state), review projects (create, import, dedupe, screen, counts, PRISMA, export) and the evaluation helpers. Every AI command must be in the feature registry (the structure test fails otherwise).

---

## 5. API routes

`apps/api/src/app.ts` mounts health, version, auth, desktop sign-in, account, account deletion and export, billing, entitlement, webhooks, admin and the AI routes (`POST /v1/ai/complete`, `GET /v1/ai/usage`). **Phase 7 adds no route.** A signed-out or free app makes no request to our servers (existing rule) and none of Phase 7's free checks may change that (R-6).

---

## 6. UI state and components

### `packages/ui`

Primitives and composed parts: `Avatar`, `Badge`, `BrandMark`, `Breadcrumbs`, `Button`, `Checkbox`, `CommandPalette`, `ContextMenu`, `Dialog`, `Divider`, `DropdownMenu`, `EmptyState`, `IconButton`, `Input`, `Kbd`, `Popover`, `PropertyRow`, `RadioGroup`, `Resizable`, `ScrollArea`, `Select`, `Sheet`, `SidebarItem`, `Skeleton`, `Switch`, `Tabs`, `Textarea`, `Toast`/`Toaster`, `Tooltip`, `UsageMeter`.

**Missing for Phase 7**: a status chip with icon, text and a "why" disclosure (status is never shown by colour alone), a list of notifications, a labelled "Beta" marker. Build them in `packages/ui` with tests. The Phase 4 environment note still applies: tests use `getByRole('status')` in strict mode, so do not add another always-present `role="status"` region to the app shell (a notification bell is a button with a count, not a live region).

### `apps/desktop/src`

- Settings tabs listed in section 2. **No screen for the metadata sources** (section 1 item 2).
- Reader opens a tab at a page (`initialPage`), which passage chips and "open the passage" can reuse.
- Library table, item detail panel (`components/library/ItemDetailPanel.tsx`), built-in References database.
- Editor with citation chips; page peek panel; graph components.
- Sidebar: no Feed, Notifications or Review entries exist.

---

## 7. Features built in earlier phases (what Phase 7 builds on)

Phases 1 to 6 as in `docs/phase-6-audit.md` section 7, plus the Phase 6 additions: the AI gateway, local semantic search, grounded chat, reading help, the matrix, writing and study tools, find-and-collect, the safety suite and the evaluation. Open items carried in (`docs/phase-6-retro.md`): macOS never run (F-12, deferred by the founder); 12 Phase 6 tracker rows In progress (real-app runs, the 1,000-PDF run, founder verdicts); two small unexplained errors in the app log (`NotFound { entity: "reference" }`, and a start-up warning "Could not queue text extraction for existing PDFs: FOREIGN KEY constraint failed"); the lossy PDF text layer; GitHub Actions is working again (CI ran green on 2026-12-02) but Playwright, `cargo test` and Windows jobs still run only by hand.

---

## 8. Dependencies and licences

### Already present and useful

| Package | Version | Licence | Use in Phase 7 |
|---|---|---|---|
| `reqwest` (Rust) | 0.13.5, rustls, json, blocking | MIT / Apache-2.0 | all service calls, through the `Transport` trait |
| `tokio`, `async-trait`, `fastrand` | 1.54.1, 0.1.92, 2.3.0 | MIT / Apache-2.0 | back-off, timers, jitter |
| `quick-xml` | 0.42.0 | MIT | arXiv Atom (present), PubMed XML if used |
| `rusqlite` (bundled) | 0.43.0 | MIT | derived list files and new tables |
| `keyring` | 4.2.0 | MIT / Apache-2.0 | the optional OpenAlex key |
| `sha2`, `base64`, `uuid` v7, `chrono`, `serde_json`, `regex`, `url` | | MIT / Apache-2.0 | checksums, ids, parsing |
| `zip` | 9.5.1 | MIT | reading a downloaded list if it comes zipped |
| `tract-onnx`, `tokenizers`, `sqlite-vec` | 0.23.11, 0.23.2, 0.1.9 | MIT or Apache-2.0 | retrieval for 7.7 (already built) |
| `tauri-plugin-notification` | 2.8.1 | MIT / Apache-2.0 | optional system notification |
| `pdfjs-dist`, `@tiptap/*`, `yjs`, `lucide-react`, `@tanstack/react-virtual`, `@tanstack/react-table` | present | Apache-2.0 / MIT | UI |

### Candidates for Phase 7 (checked 2026-12-04; pin exact versions at install time and re-run `cargo audit`)

| Package | Version seen | Licence | Why, and the catch |
|---|---|---|---|
| `csv` (Rust) | 1.4.0 (`cargo search`, 2026-12-04) | Unlicense OR MIT (from memory; **re-check at install**) | The Retraction Watch file has quoted, multi-line fields and semicolon-separated lists inside fields; a hand-rolled split would corrupt rows. Small, maintained by BurntSushi. Needed in 7.2 and for the 7.8 log export |
| An in-house title and author similarity (token set, Jaro-Winkler style) | n/a | n/a | `db/duplicates.rs` already has Levenshtein and `normalize_title`. Prefer extending it over adding `strsim` or `unicode-normalization`; add a crate only if accent folding cannot be done with what exists (state why and licence) |

**Do not add:** a PRISMA or graph library (the diagram is drawn as SVG by our own code, and the graph canvas exists), any SDK for Crossref, OpenAlex or PubMed, an HTTP client besides `reqwest`, `git2` (the Retraction Watch list is fetched as a file, not cloned), analytics or tracing of any kind, Semantic Scholar clients (licence; archive PR 95).

---

## 9. Third-party scholarly services

Everything below was read on **2026-12-04** from the pages named. "Not verified" means the page could not be read or the figure was not found. Terms can change: each prompt that calls a service re-reads its page on build day and writes the date in `docs/integrity.md`.

**What every request sends, in all cases:** the destination host, the IP address of the person's computer, a user agent `Notebarn/<version>` (plus `(mailto:<email>)` only when the person entered an email, P-3), and the lookup values listed below. Never sent: notes, highlights, PDF text or files, abstracts of the person's own items, the library's size, the person's name or account. A library-wide action sends many identifiers, so its preview states the count first (P-4).

### Crossref: `api.crossref.org`

| | |
|---|---|
| Used for | Existence and metadata by DOI (`/works/{doi}`); by title and author (`/works?query.bibliographic=...&rows=5`); retraction and correction notices (`updated-by`, `update-to`, `filter=update-type:retraction`); preprint to published links (`relation`); ISSN. Phase 7: 7.1, 7.2 (fallback), 7.3 |
| Terms | "Anyone can access the REST API, no signup or registration is required" (access page, last updated 2025-10-16). A licence or attribution statement for the metadata was **not found** on the pages read (the site footer is CC BY 4.0 for the site itself); Crossref's blog says metadata is free to reuse (**not verified on a terms page**). Read the metadata terms on build day |
| Limits | Public: 5 requests/s for a single record, **1/s for queries and filters**, concurrency 1. Polite (`mailto` parameter or `agent` header): 10/s single record, **3/s queries**, concurrency 3. Plus (paid, API key): 150/s. Over limit: HTTP 429; blocked: 403. Headers `x-rate-limit-limit`, `x-rate-limit-interval`, `x-concurrency-limit`, `x-rate-limit-type`. Changed **2026-07-21** (community post): limits now vary by request type and are applied **by email address**; shared addresses share the limit; invalid addresses repeated can be blocked. A web search result mentioned a polite concurrency of 5 for one record; the access page says 3 (**discrepancy, use the lower**) |
| Email or key | Neither required. Email (polite pool) recommended "so that we can contact you if there is an issue" |
| A request sends | The DOI in the path, or the title and first author's surname in `query.bibliographic`, a `rows` and a `select`, and `mailto` only if the person set one |
| Code today | `crossref.rs:191` sends `mailto=hello@notebarn.in`; limiter 20 ms (wrong, section 1 item 5) |

### OpenAlex: `api.openalex.org`

| | |
|---|---|
| Used for | Existence by DOI or search; `is_retracted`; citation graph (`referenced_works`, `cites:` filter, related works); venue (`primary_location.source`, `is_in_doaj`); follows (author and topic filters). Phase 7: 7.1, 7.2, 7.3, 7.5, 7.6 |
| Terms | Data released under **CC0**; "you may store it, index it, display it to your own users, build products on it and redistribute it, commercially or not, with no written consent"; attribution welcome, not required. The **Terms of Service** (a PDF) govern the API and keys; the file was saved and **not read**: the build agent reads it before 7.1 (F-31 if it cannot). "One app, one key"; users may bring their own keys, each used only for its owner |
| Limits and cost | Key optional. **No key: $0.10 a day. Free key: $1 a day.** Per key; resets at midnight UTC. Per second: no key 10 (per IP), free key 30; heavy searches and semantic search 1 per second. Prices per request: one work by id or DOI **free**; list or filter (`cites:`, `doi:a|b|c` up to 100 values, `openalex:` ids) **$0.0001**; search (`search=`) **$0.001**. The free $1 a day buys about 10,000 filter calls or 1,000 searches; $0.10 buys about 1,000 filter calls or 100 searches. Cost per call is in `meta.cost` and `X-RateLimit-Credits-Used`. Older pages still describe a credit system (100,000 credits a day with a key); they are out of date. What a refusal looks like when the day's budget is used up: **not verified** (treat 429 and 402/403 with a body that names the budget as "limit reached") |
| Email or key | Key optional; sent as `api_key=` or `Authorization: Bearer`. The pages read do not mention `mailto` or a polite pool (the code still sends `mailto`) |
| A request sends | DOI(s), OpenAlex ids, search words, filters (author id, topic id, date), `select`; the key if the person set one. Prefer the `Authorization` header so the key never appears in a URL |
| Code today | `search.rs`, `cited/mod.rs`, `providers/openalex.rs`: no key, `mailto=hello@notebarn.in`, limiter 100 ms; a test asserts the URL has no `api_key` (updated in 7.1) |

### PubMed (NCBI E-utilities): `eutils.ncbi.nlm.nih.gov`

| | |
|---|---|
| Used for | Existence by PMID (`esummary`) and by title (`esearch` then `esummary`); publication type "Retracted Publication" and notices (`[pt]` search); Phase 7: 7.1, 7.2 (fallback) |
| Terms | Policies page: "Make no more than 3 requests every 1 second"; use `email` and `tool` parameters "for distributed software, so that we can track your project and contact you if there is a problem"; for series of more than 100 requests, run on weekends or 9 pm to 5 am Eastern on weekdays; "NLM does not claim the copyright on the abstracts in PubMed; however, journal publishers or authors may"; NCBI's Disclaimer and Copyright notice "must be evident to users of your service". The E-utilities guide (`NBK25497`) **could not be read** (a browser check page): the build agent tries again; otherwise F-31 |
| Limits | 3 requests per second per IP without an API key; 10 per second with one (NCBI's key page, via search; **not read**). Over limit: an error and possible block |
| Email or key | Neither required. `tool` and `email` requested. The code sends neither |
| A request sends | The PMID, or the title words (and first author) in `term=`; `db=pubmed`; `retmode=json`; `tool=Notebarn`; `email` only if the person set one |
| Phase 7 default | Do not store or display PubMed abstracts from verification (only the fields compared); show the NCBI notice in the Online lookups tab |

### arXiv: `export.arxiv.org`

| | |
|---|---|
| Used for | Existence by arXiv id (`id_list`) and by title (`search_query=ti:"..."`); journal reference and DOI of a later published version. Phase 7: 7.1, 7.3 |
| Terms | Terms of Use (`info.arxiv.org/help/api/tou.html`): "no more than one request every three seconds, and limit requests to a single connection at a time", counted across all machines under the person's control; metadata free to use under **CC0 1.0** ("retrieve, store, transform, and share descriptive metadata"); do not "represent your project as endorsed or supported by arXiv.org"; do not store and serve e-prints; "please cache your results". The attribution sentence in some guides ("Thank you to arXiv for use of its open access interoperability") was **not found** on the two pages read; show it anyway (harmless) |
| Limits | 1 request per 3 seconds, one connection; users on arXiv's group report 429s even under this (anecdotal) |
| Email or key | No key, no email, no user-agent rule documented |
| A request sends | The arXiv id or the title words in `search_query` |
| Code today | `arxiv.rs:167` uses **`http://export.arxiv.org`** (not https): changed to https in 7.1 (P-17) |

### Services that are new to the app in Phase 7

| Host | Used for | Terms and limits | Sends |
|---|---|---|---|
| `doi.org` (Handle API `/api/handles/{doi}`) | Does a DOI exist at all (7.4), and for "Possibly hallucinated" (7.1) | Public; limits **not verified**; one request per second per host in our limiter | the DOI |
| `gitlab.com` (`crossref/retraction-watch-data`, a raw CSV) | Retraction Watch list, downloaded on the person's action (7.2) | Daily-updated CSV; **licence not read** (README and LICENSE need JavaScript); file name and size **not verified** | nothing about the library; a normal download (with `If-None-Match` when refreshing) |
| `doaj.org` (`/csv`, journal list) | A neutral "listed in DOAJ" fact (7.3) | Journal metadata under **CC0** (DOAJ Terms v1.6, 2025-12-08); the CSV is open to everyone (24.85 MB, last updated 2026-11-02); full dumps are by request only; the name and logo are restricted | nothing about the library |
| Publisher and other web addresses | Link check of addresses in references (7.4), only if the person ticks it (P-9) | Unknown per site | a HEAD request with no cookies |

### Services that exist in the app and stay: Unpaywall (`api.unpaywall.org`, an email is **required** in the query; the shared address stays for this one call), Open Library (`openlibrary.org`), Google Books (`www.googleapis.com/books`), OpenAI (AI tab), Notebarn's API (signed in only). The Online lookups tab lists **all** of them (C-0.8).

**Semantic Scholar is not used** (licence, archive PR 95). Beall's list, Predatory Journals and the Hijacked Journal Checker are **not used** (no licence; section 1 item 8).

---

## 10. CI workflows

- `ci.yml`: on pull requests and pushes to `main` (docs, `**/*.md` and `prompts/**` ignored): format, lint, typecheck, core unit tests; API tests, `db:check`, schema agreement, bundle check; Rust fmt and clippy. **Playwright, `cargo test` and the Windows Rust job run only on `workflow_dispatch`** (`docs/ci-and-launch.md`). Run `pnpm verify` locally before every merge.
- `ai-eval.yml`: runs the AI evaluation on prompt or model changes (ran green on archive PR 105). 7.9 adds an `integrity-eval` job in the same style (recorded mode only; a live run is by hand).
- `desktop-build.yml`, `release.yml`: unchanged.
- This branch adds only docs and prompts, so CI does not run for it.
- **Live tests against Crossref, OpenAlex, PubMed, arXiv, DOAJ and GitLab must never run in CI by default** (their limits, and AGENTS rule 3). Tests use recorded responses (`MockTransport`); a live run is a flag the person sets.

---

## 11. Open TODOs and known defects

- No `TODO` or `FIXME` in `apps/` or `packages/` source (checked: the earlier grep for `.ts`, `.tsx`, `.rs`, `.sql` finds none).
- **Seen, not fixed (out of scope except where the prompt says so):**
  - Resolver settings have no screen and no IPC wrapper (fixed by 7.1: it is the Online lookups tab).
  - The default contact email is shared by every user (7.1, P-3).
  - Crossref limiter is 50 times too generous for queries (7.1).
  - `http://export.arxiv.org` (7.1, P-17).
  - PubMed requests carry no `tool` or `email` (7.1).
  - `ApiClientError::Network` still says changes "will sync", and the "No AI" toolbar button flags the built-in Library database, which covers none of its papers (Phase 6 retro; not Phase 7).
  - The lossy PDF text layer (ligatures): measured and stated in 7.7; a fix is a separate branch (P-13).
  - `process_metadata_queue` and the metadata queue are never driven by the UI (not used by Phase 7).
  - Unexplained `NotFound { entity: "reference" }` errors and the FOREIGN KEY start-up warning (Phase 6 retro): watch for them in Phase 7 real-app runs; report, do not fix here.
  - `prompts/commands/phase-07-integrity-commands.md` exists (the Phase 6 audit said the folder did not). Its wrap-up has no version bump, audits, exit-check document or alpha-guide step (the gap that cost Phase 6 a follow-up); the prompts add a wrap-up prompt 7.10 with them (P-21). The command file itself is not edited here.

---

## 12. Contradictions and missing assumptions, per outline item

Source: `prompts/07-phases-5-to-9-outline.md`, "Phase 7: Integrity and discovery", items 1 to 9, the acceptance line and the risks line.

### Whole phase

- **C-0.1 Duration.** Outline 6 to 8 weeks; roadmap 2 to 4 weeks (re-estimated 2026-12-03). Roadmap wins.
- **C-0.2 Phase 6 is closed with deferrals.** `v0.7.0-ai` is tagged; manifests say 0.7.0. Phase 7 starts from `main` at `archive@f5c0bff`. The 12 open Phase 6 rows do not block it. This phase's wrap-up bumps to 0.8.0.
- **C-0.3 A command file exists** (`prompts/commands/phase-07-integrity-commands.md`): stage names, branches `phase-7/stage-a` to `-f`, the stage rules text and the wrap-up. Branch names in the prompts follow it: one branch and one pull request per stage. Its Stage D rules mention secrets (right: 7.7 needs staging, F-34); its stage rules say "Free users get no AI at all" (right) but never mention the new network rule (C-0.8).
- **C-0.4 The webview has no network** (CSP `connect-src 'self' ipc: http://ipc.localhost`). Every scholarly request goes from Rust through `Transport`. The CSP is not loosened.
- **C-0.5 Sync-ready columns** (UUIDv7 id, `workspace_id`, `created_at`, `updated_at`, `deleted_at`, `hlc`) on every new desktop table (outline common rule). Derived per-device files and caches may omit them if `docs/db-schema.md` says why.
- **C-0.6 Table names.** `docs/02-tech-stack.md` lists a core entity `citation_check` that does not exist; the prompts name tables for what they hold (section 3) and 7.1 fixes the tech-stack line. `reference.status` is reading status, not verification (C-1.1).
- **C-0.7 Commit scopes.** `commitlint.config.mjs` has no `integrity` scope. Use `library` for verification, retraction, source hints, checklist, discovery, follows and systematic review; `ai` for 7.7; `db` for migrations; `ui` for `packages/ui`; `search` only for retrieval changes; `deps` for dependencies; `docs`, `prompts`. Do not invent scopes (P-19 offers adding one).
- **C-0.8 The network rule and the Settings page** (section 1 item 2). The outline's sentence cannot be met without: a host registry in Rust, an "Online lookups" tab, a switch per service, the contact email and key fields, the exact "what is sent" text per host, and a structure test that fails when a host is used that is not listed. 7.1 builds it; every later prompt adds its hosts and a test.
- **C-0.9 The shared contact email** (section 1 item 3). P-3.
- **C-0.10 OpenAlex pricing and key** (section 1 item 4). P-4.
- **C-0.11 Rate limits in code are stale** (section 1 item 5). P-18.
- **C-0.12 "Only on the user's action or a setting they turn on".** Existing lookups already run only on a person's action. Phase 7 adds **timers** (retraction re-check, follows): they are off until the person turns them on, with one offer after the first related action, and an idle test proves zero requests with every switch off (P-7; AGENTS rule 3).
- **C-0.13 "Checks that need no AI work for a free user with no account"** while they use the network: "work" means available with no plan and no account, and they say "Could not check: you are offline" when offline. What works with **no** network: the checklist (except dead links), duplicates, local retraction matching after a download, journal list hints, reading the feed, screening, PRISMA. A signed-out app makes no request to **our** servers; requests to public services are on the person's action and listed.
- **C-0.14 Flags, never verdicts** (AGENTS 6, `docs/02-tech-stack.md` risk 6). The outline status "Possibly hallucinated" is kept as a label but the prompts bind it to explicit rules, to coverage limits (books, theses, non-English and reports are never "Possibly hallucinated") and to a plain "why". The prompts add two states that are not outcomes of a check: "Could not check" and "Not checked yet", so a service failure never reads as "Not found" (P-2).
- **C-0.15 Beta labels before the evaluation.** 7.9 "sets the threshold below which a check ships labelled beta", but 7.1 to 7.7 ship first. All checks ship labelled Beta (one registry) until 7.9 sets the thresholds and updates it (P-1).
- **C-0.16 No place records "dismissed with a reason" for flags.** One shared table `integrity_dismissal` (migration 22) serves 7.1, 7.3, 7.4 and 7.7, keyed by a fingerprint of the thing flagged so a flag returns only if the data changes.
- **C-0.17 Copy.** Every new string goes through `lib/i18n.ts`; sentence case; plain words; statuses carry icon and text. Never "verified" for a check that only compared metadata, never "fake", "fabricated" or "predatory" as a statement of fact.
- **C-0.18 Accessibility** (AGENTS 5): keyboard path for every action including dismiss and undo, 2 px focus, 4.5:1, `prefers-reduced-motion`; the graph needs a list alternative; keyboard screening in 7.8.
- **C-0.19 No Mac** (F-12). Nothing is measured on macOS; those rows stay open.

### Item 1: Reference verification (7.1)

- **C-1.1** Statuses are new. `reference.status` already exists and means reading status (`to_read`, ...). The prompts use `reference_verification.status`. The Library gets a new column; the existing status column is untouched.
- **C-1.2** "Existence against Crossref, OpenAlex, PubMed and arXiv": only identifier lookups exist, plus an OpenAlex title search. Title search at Crossref, PubMed and arXiv is new; PubMed and arXiv are only asked when the item looks like theirs (a PMID, a biomedical journal match, an arXiv id or `arXiv` in the venue).
- **C-1.3** "Metadata comparison with field diffs and a similarity score" has no code. `db/duplicates.rs` has `normalize_title`, `normalize_author`, `levenshtein_distance`, `string_similarity`; extend there or beside it. Authors in `creator` rows may be literal names or first/last; ORCID exists.
- **C-1.4** "Network calls ... only on the user's action or a setting they turn on; Settings lists exactly which hosts and what is sent": C-0.8.
- **C-1.5** Applying a service's value changes the person's data: never silent, per field, with undo through the existing update path; the reference keeps a note of where the value came from (`extra_fields.provenance`, as the resolvers already write).
- **C-1.6** The resolver cache stores only successes for 7 days. A verification must say how old the answer is and offer "check again"; "Not found" is never cached.
- **C-1.7** Coverage: books, theses, reports, standards, many conference papers, non-English works and web pages are poorly covered by these four services. The outline does not say what to do; the prompts do (C-0.14).
- **C-1.8** PubMed sends no `tool` and no email; arXiv uses http (section 9).

### Item 2: Retraction and correction monitoring (7.2)

- **C-2.1** "Open retraction datasets": the Retraction Watch CSV through Crossref's GitLab, Crossref REST (`updated-by`, `update-to`) and OpenAlex `is_retracted` (section 9). Licence of the CSV **unread** (F-31, stop rule in 7.2). Caveats the Crossref page states: expressions of concern and corrections are "not as comprehensive"; DOIs may be blank, `unavailable` or `Unavailable`; PubMed ids may be blank or 0; `RetractionNature` has its own values (Retraction, Correction, Expression of concern, Reinstatement).
- **C-2.2** "Notification centre with links to affected pages": **there is no notification centre.** Built in 7.2 (`app_notification`, a bell with a count, a panel). Links to affected pages come from the `link` table (`link_type` `citation`, target the reference).
- **C-2.3** "Periodic re-check while the app is open (no server)": no scheduler exists beyond the reminder loop. A timer is new; off by default (C-0.12). "Within the configured schedule" needs a setting (daily, weekly, off) and a fake-clock test.
- **C-2.4** An alert about a paper the person cites must also show where it is cited: a warning on the citation chip (icon and text) and in the reference panel.

### Item 3: Source-quality hints (7.3)

- **C-3.1** "Predatory-journal lists from openly licensed sources only (source and date shown)": no such list was found (section 1 item 8). Default: none bundled; DOAJ (CC0) as a neutral fact; person-imported lists with their own provenance (P-6, F-32). Wording never says "predatory" as a fact; it says "appears on a list you imported".
- **C-3.2** "Preprint versus published status": data comes from the DOI prefix (`10.48550` arXiv, `10.1101` bioRxiv and medRxiv, others), Crossref `type: posted-content` and `relation.is-preprint-of`, arXiv's `journal_ref` and `doi`, OpenAlex locations. After Phase 6 removed Semantic Scholar, an arXiv or PubMed lookup no longer fills a preprint's journal details (Phase 6 retro), so this is new work.
- **C-3.3** ISSN is needed to match a journal against a list reliably and is not captured (section 3). Title-only matches are marked weak.
- **C-3.4** "Duplicate-source detection" exists (Phase 2). Phase 7 reuses it, and adds pairs that differ by DOI (preprint and published).

### Item 4: Pre-submission checklist (7.4)

- **C-4.1** "Missing citations", "unused references", "inconsistent styles" are not defined in the outline, and a document has no list of intended references or its own style. The prompts define them (P-8): missing = a citation chip whose source is gone, plus typed citation-like text with no chip (marked "maybe"); unused = items in a collection the person chooses as "this document's reading list" that no page of the document cites; inconsistent = typed styles mixed, typed citations mixed with chips, and journal-name or date-format variants across the bibliography.
- **C-4.2** "Missing fields for the chosen style": the style is the global one of four; the prompts add a field-requirement table to `@notebarn/citations`. Phase 8 (citeproc) replaces it.
- **C-4.3** "Dead DOIs and links": needs network (doi.org Handle API for DOIs; other addresses only if ticked, P-9). New host `doi.org`. Cached in `link_check` (migration 25).
- **C-4.4** The page document and the "document" boundary: a page and, if chosen, its sub-pages. Citation sentences already exist in `link.context`.

### Item 5: Discovery (7.5)

- **C-5.1** OpenAlex only (no Semantic Scholar). Cost model in section 9; a 300-paper library's "missing from my library" is 3 to 6 filter requests of 100 DOIs plus follow-up id lookups, within the keyless allowance; searches are not needed.
- **C-5.2** "Related papers", "cited-by and references explorer", "seed-paper expansion" and "missing from my library": only the references of one paper exist (Phase 6). `reference_relation` can store `cites` and `cited-by` and nothing writes it; the prompts cache OpenAlex answers instead and write relations only if the person adds a paper (P-10).
- **C-5.3** "Graph view": `components/graph` draws the page link graph. Whether `GraphCanvas` accepts arbitrary nodes and edges must be read first; if it does not, a small adapter is part of 7.5. Budget: 60 fps at 1,000 nodes, and a list alternative.
- **C-5.4** OpenAlex's `related_works` field name and its availability: **not verified** (read the Work object page on build day).

### Item 6: Saved searches and follows (7.6)

- **C-6.1** Name clash with local saved searches (section 2). Online searches are follows of kind `search`.
- **C-6.2** "The app checks while it is open": timer, off by default, one offer, at most once a day per follow, stops when OpenAlex's day budget is used up (C-0.12).
- **C-6.3** "No email digests ... say so in the UI": a visible sentence in the Feed and in the follow dialog (P-11).
- **C-6.4** Each follow reveals an author id, topic or search words to OpenAlex every day; Settings and the follow dialog say so.
- **C-6.5** A new-paper filter: `from_publication_date` plus a seen-set is robust; `from_created_date` may need a key (**not verified**).

### Item 7: Passage-support check (7.7)

- **C-7.1** Requires the AI gateway (exists): new feature `support`; Worker feature list; zero-request tests per block; preview; "No AI" flags; per-feature limits; cost report row. Free users: off with the reason; nothing else changes (AGENTS 7).
- **C-7.2** Citation sentences are in `link.context`; "the cited paper's PDF" is the reference's attachment with extracted text; "No PDF to check" when none.
- **C-7.3** Statuses: Supported, Weakly supported, Not found, No PDF to check, plus "Could not check" and "Skipped (No AI)". "Flag only, never a verdict": the copy says what the model said and shows the passage; never "verified" or "unsupported claim".
- **C-7.4** The lossy text layer and scanned PDFs make "Not found" partly an extraction failure (section 1 item 11). The prompts require saying so next to every "Not found", and measuring it.
- **C-7.5** A sentence from the person's own page is sent to the AI: it needs the page's "No AI" check and appears in the preview.
- **C-7.6** Prompt injection through the cited PDF: passage text is data; the adversarial suite (Phase 6) gets support-specific cases.
- **C-7.7** Cost: one request per (sentence, reference) pair, about 2,000 to 3,000 input tokens each (the estimate to be replaced by a measured number; `docs/pricing.md` has no row for it). A 100-citation page is about 100 requests; at the `gpt-5-mini` prices in `docs/pricing.md` that is roughly $0.10 to $0.15 (**an estimate, not measured**); the batch preview shows the hosted share line as the matrix does.
- **C-7.8** "Every flag dismissible with a remembered reason": shared `integrity_dismissal` with a preset list of reasons and optional text.

### Item 8: Systematic review mode (7.8)

- **C-8.1** Nothing exists; builds on databases, importers, duplicates, exporters and the SVG export path of the canvas. Own tables (P-14) so thousands of unscreened records do not fill the Library.
- **C-8.2** "Import search results": RIS, BibTeX, CSL-JSON and EndNote XML importers exist; PubMed's native export (MEDLINE, `.nbib`) and CSV exports of Scopus or Web of Science do not. MEDLINE is added; the other two are handled through their RIS and BibTeX exports (state it). Records lack DOIs often, so deduplication needs title, year and author rules plus the existing duplicate logic.
- **C-8.3** PRISMA 2020 flow numbers must reconcile (identified − duplicates − excluded ... = included); the diagram is drawn by our code from the database, with the PRISMA 2020 statement cited. The licence of any published template is not used: we draw our own boxes.
- **C-8.4** "Single-reviewer mode (no dual-reviewer: that needs sharing)": the UI says plainly that dual screening is not supported and why.
- **C-8.5** "Build last; if the schedule slips, this is what moves to v1.1": **decided 2026-12-04 (P-15):** run order A, B, C, D, F, E; the founder decides after Stage F (F-36) and leans to v1.1. The prompts do not descope it; only a recorded founder decision can.

### Item 9: Evaluation (7.9)

- **C-9.1** `docs/integrity-evals.md` and a labelled set do not exist. Sample papers for support cases exist (six CC BY papers, Phase 6). The real citations must be the founder's (command file, Before you start).
- **C-9.2** "Targets set after the first measurement" invites tuning to the same data. The prompts fix a development split and a held-out test split before the first run and report the test split once (P-16).
- **C-9.3** Public services change and rate-limit: CI runs recorded responses; a live run is on demand with polite pacing. Recorded Crossref, OpenAlex and arXiv metadata may be stored (CC0 or free to reuse; Crossref's terms to be read); PubMed abstracts are not stored.
- **C-9.4** Small samples: report intervals, not only percentages; say who labelled each row (Phase 6: a model judging a model is weak).
- **C-9.5** "Set the threshold below which a check ships labelled beta": the registry from C-0.15.

### Acceptance and risks lines

- All five acceptance items of the outline and the three exit criteria of the roadmap are kept and mapped in the tracker (traceability tables). "Targets set after the first measurement" is owned by 7.9; "retraction alerts appear within the configured schedule" by 7.2 (fake clock) plus a real-app run; "checks that need no AI work for a free user with no account" by every stage and the wrap-up.
- The outline's risks (false confidence, rate limits and terms, licensing) are R-1, R-2 and R-4.
- No wrap-up item exists in the outline; prompt 7.10 holds the exit check, version 0.8.0, retro and the founder-run tag, as 6.11 did.

---

## 13. Risks and founder-only prerequisites by stage

| Stage | Prompts | Founder-only prerequisites | Key risks and mitigations |
|---|---|---|---|
| **Before A** | n/a | Merge this reconcile; decide or accept defaults for P-1 to P-21 (especially P-3 contact email and P-4 OpenAlex key); start collecting real citations for the labelled set (F-30) | **R-1** False confidence: a real but obscure reference shown as "Possibly hallucinated". Coverage rules, "Could not check" state, Beta labels, evaluation in F. **R-2** Service limits and terms |
| **A** | 7.1, 7.2 | F-31 (read, or paste, the OpenAlex Terms of Service, the NCBI E-utilities guide, the Retraction Watch repository's LICENSE) if the agent cannot read them; F-33 optional OpenAlex key of the founder's own for live runs | **R-2** Shared email bucket at Crossref, OpenAlex's day budget, arXiv 1 per 3 s, NCBI 3 per second: per-service limits, estimates before a batch, "limit reached" states. **R-4** Retraction Watch licence unread: stop rule. **R-5** Privacy: identifiers leave the computer; preview with counts; the retraction check runs locally on a downloaded list. **R-6** Idle network activity: timers off by default, idle test |
| **B** | 7.3, 7.4 | F-32 optional permission emails (Retraction Watch hijacked list, Predatory Journals); none needed otherwise | **R-4** Licensing: nothing bundled without a licence; DOAJ attribution and trade-name rules. **R-1** A hint read as a verdict: wording rules. Checklist scope disagreements: P-8 |
| **C** | 7.5, 7.6 | F-33 helpful for live runs (a keyless account is limited to $0.10 a day) | **R-2** OpenAlex budget: cost accounting and caps. **R-5** Follows reveal interests: disclosure. **R-6** Timers |
| **D** | 7.7 | F-34 staging Worker deploy with the new feature id, a staging hosted test account, an OpenAI budget for the real-model run; F-30 progress (the founder's real cited sentences) | **R-7** Wrong "support" judgements, lossy text, prompt injection through PDFs, cost. AI gateway, preview, flags only, evaluation in F. Next stage is F, not E (P-15) |
| **E** (runs after F) | 7.8 | F-35 a real PubMed search export (200 to 300 records) and, if possible, a researcher who has done a systematic review; F-36 go or slip decision, made after Stage F | **R-8** Scale (10,000 records) and counts that do not reconcile. **R-9** Scope: this is the stage that may move to v1.1 |
| **F** | 7.9 | **F-30** the labelled citation set (real examples are the founder's, a fixed test split judged by the founder); F-34 budget; the founder's confirmation of the Beta rule before the first run | **R-3** The founder's time to judge; overfitting to the development split; small numbers. Recorded responses for CI, live run by hand |
| **Wrap-up** | 7.10 | Say "tag it"; the real-app and Windows runs the tracker leaves open | **R-10** Open Phase 6 rows and unexplained log errors; **R-11** nothing on macOS, Playwright and `cargo test` by hand |

---

## 14. Founder-only list

Nothing here is created by the agent. Keys go into the OS keychain through the app or into Wrangler or GitHub secrets, never into the repo or the chat.

| ID | Item | Needed before | State at the audit |
|---|---|---|---|
| F-11 | Lawyer review; add the public services (Crossref, OpenAlex, NCBI, arXiv, DOAJ, GitLab) and what each receives to the privacy page | Phase 9 | Open (Phase 5) |
| F-12 | A Mac | wrap-up | Deferred by the founder (macOS after the Windows launch) |
| F-30 | The labelled citation set: real references from your own libraries (60 or more, including hard cases: books, theses, conference papers, non-English, preprints), the judgement of the held-out test split, and a few retracted papers you know. The agent builds the altered and invented ones; you review them | 7.9 (collect during A to D) | Not started |
| F-31 | Read, or paste into the tracker, the licence text of: Retraction Watch data (`gitlab.com/crossref/retraction-watch-data`, README and LICENSE), the NCBI E-utilities usage guide (`NBK25497`), the OpenAlex Terms of Service PDF. **Only if the agent cannot read them** (it tries the raw file URLs and the saved PDF first) | 7.1 (OpenAlex, NCBI), 7.2 (Retraction Watch) | Not started |
| F-32 | Optional: ask Retraction Watch (Hijacked Journal Checker) and Predatory Journals for written permission to bundle their lists, stating how they would be shown (source and date). Default is to bundle none (P-6) | 7.3 only if you want a bundled list | Not started |
| F-33 | Optional: a free OpenAlex key of your own, typed into the app (never into chat), for live runs and the evaluation. Notebarn never ships a shared key; every user brings their own (P-4) | live runs in 7.5, 7.6, 7.9 | Not started |
| F-34 | Deploy the Worker to staging with the new `support` feature id; a staging AI Plus test account; an OpenAI budget for the 7.7 real-model run and the 7.9 evaluation (reuse F-25); raise the OpenAI limit above $5 before the first paying hosted customer (Phase 6 retro) | 7.7 hosted run, 7.9 | Not started |
| F-35 | A real PubMed search export (MEDLINE and RIS, 200 to 300 records) for a topic you know; optionally a researcher who has done a systematic review to try screening | 7.8 | Not started |
| F-36 | After Stage F, say "build 7.8 now" or "move 7.8 to v1.1" (the only way it is Descoped). Lean at 2026-12-04: v1.1 | Stage E | Not started |

Secrets (names only): optional OpenAlex key in the desktop keychain entry `openalex_api_key`; optional `OPENAI_EVAL_API_KEY` as in Phase 6. No DNS record, no Cloudflare change and no new Wrangler secret is needed.

---

## 15. Proposed changes

Every proposal (P-1 to P-21) is in `prompts/09-phase-7-integrity-discovery.md`, section "Proposed changes for founder decision", with the default each prompt implements. None is applied as a decision; the prompts build the stated default until the founder says otherwise.

Nothing in the outline was weakened: every outline item, the five acceptance criteria and the risks line, and the three roadmap exit criteria appear in the prompts and the tracker. Three things are **added** and are not in the outline (each marked as an addition): the states "Could not check" and "Not checked yet" (P-2), the Online lookups settings tab and host registry (C-0.8), and wrap-up prompt 7.10 (P-21).
