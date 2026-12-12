# Phase 2 — Library and Reader (Antigravity prompts)

**Goal:** replace Zotero for daily capture and reading, inside the Notion-style shell from Phase 1.

**Before you start:** Phase 1 is merged and tagged; spike results are in `docs/spikes/SUMMARY.md`. If any spike was NO-GO, resolve it first (the prompts below assume pdf.js, Rust-owned SQLite, and the Zotero mapping from S2/S3 are confirmed).

**Conventions for every prompt**
- Start: `git switch main && git pull --ff-only && git switch -c <branch>`.
- Read `AGENTS.md`, `docs/02-tech-stack.md`, `docs/03-design-system.md`, `docs/spikes/SUMMARY.md`.
- Finish: small Conventional Commits, `git push -u origin <branch>`, print PR link, do not merge.
- Report what changed, how you verified (with numbers), open questions.
- Tests with every behavior change. No new network call without it being listed in the PR description.

**Refresh rule:** before running each prompt, ask the agent: "Read the current repo and tell me whether this prompt still matches the code. List corrections before you start." Apply corrections, then run.

---

## Prompt 2.1 — Reference data model

Branch: `phase-2/reference-model`

```text
GOAL
Finalize the reference (item) model on top of schema v1.

REQUIREMENTS
- Item types: journal article, preprint, conference paper, book, book chapter, thesis, report, dataset, patent, web page, video, podcast, software, standard, other. Each type has a field list (title, creators with roles, container title, volume, issue, pages, publisher, year/date, DOI, ISBN, arXiv ID, PMID, URL, abstract, language, extra, custom fields).
- Creator model: first/last/literal names, roles (author, editor, translator, supervisor…), ORCID optional.
- Collections (nested), tags (with color), relations between items (related, cites, cited-by), notes attached to items, attachments (PDF, EPUB, snapshot, other) with content hash (SHA-256), source (imported/linked/downloaded), and text-extraction status.
- Canonical identifiers table (DOI/arXiv/PMID/ISBN, normalized) used for duplicate detection.
- Migration 2 with data-preserving upgrade from v1. FTS5 index over title, creators, abstract, tags, notes.
- CSL-JSON mapping functions both ways (Rust) with round-trip tests on 50 fixture items covering every type.

COMMITS
- `feat(db): add reference types, creators and identifiers migration`
- `feat(core): add csl-json mapping with round-trip tests`
- `docs(db): update schema diagram`

ACCEPTANCE
- Migration applies on an existing v1 database with a backup; round-trip test passes; IPC commands: create/get/update/delete/list item, add/remove creator, set collections/tags.
```

---

## Prompt 2.2 — Metadata resolvers

Branch: `phase-2/metadata-resolvers`

```text
GOAL
Resolve identifiers into complete metadata, politely and reliably.

REQUIREMENTS
- Identifier parser (Rust, shared tests in packages/citations too if needed in TS): DOI (many URL forms), arXiv (new and old), PMID/PMCID, ISBN-10/13 with checksum, URLs.
- Resolvers: Crossref (DOI), OpenAlex, Semantic Scholar, arXiv API, PubMed, Open Library/Google Books for ISBN, Unpaywall for open-access PDF links. Order of preference configurable; merge results with field-level provenance (which source supplied which field).
- Be a good API citizen: send a contact email in the User-Agent/mailto where the API asks for one (read from settings; ask me what to use), per-host rate limiting, exponential backoff with jitter, 429/5xx handling, request timeouts, an on-disk cache (SQLite table) with TTL, and an offline mode that fails gracefully ("Saved. Details will fill in when you're online.") and retries later through a job queue.
- Never send user data other than the identifier or search string.
- Settings: toggle each provider on/off; show which providers were contacted (transparency).
- Tests: recorded fixtures (no live network in unit tests), plus an opt-in live test command.

COMMITS
- `feat(library): add identifier parsing and normalization`
- `feat(library): add metadata resolvers with caching and rate limits`
- `feat(library): add retry queue for offline metadata lookup`
- `test(library): add fixtures and resolver tests`

ACCEPTANCE
- Adding a DOI, an arXiv ID, a PMID, and an ISBN each yields complete metadata with provenance; offline adds are queued and complete later; provider toggles work.
```

---

## Prompt 2.3 — Library UI (database-style table)

Branch: `phase-2/library-ui`

```text
GOAL
Build the Library screen: a fast, Notion-style table of items with collections, tags, filters, and a detail panel.

REQUIREMENTS
- Virtualized table (TanStack Table + Virtual) handling 20,000 rows smoothly. Columns: icon/type, title, creators, year, container, tags, status (To read / Reading / Done), date added, attachments indicator. Column show/hide, reorder, resize; saved views (name + filters + sort + columns).
- Left collections tree (nested, drag to organize, counts); "Unfiled", "Trash", and smart collections from saved searches.
- Filter builder (and/or groups, by any field), sort, group by (tag, year, status, collection).
- Item detail in the peek panel and full-page: editable properties as property rows, creators editor, abstract, tags, collections, attachments list, notes list, related items, "Open PDF".
- Multi-select, bulk edit (tags, collections, status, delete), keyboard navigation (arrows, Enter opens, Space previews, Cmd/Ctrl+A), context menu.
- Add item flow: paste DOI/URL/arXiv/PMID/ISBN anywhere in the library (global paste handler) or via "Add to library" dialog with tabs (identifier, PDF file, manual).
- Empty states with one action. Skeleton loading. Optimistic updates.
- Performance budget: scroll 20,000 rows at 60 fps; open detail in under 100 ms.

COMMITS
- `feat(library): add virtualized library table with views and filters`
- `feat(library): add collections tree and tag management`
- `feat(library): add item detail panel and editors`
- `feat(library): add add-item dialog, paste handler and bulk actions`

ACCEPTANCE
- Seed a database with 20,000 generated items (script in tools/seed.ts); measure scroll fps and detail-open time; all flows keyboard-accessible; light/dark parity.
```

---

## Prompt 2.4 — Import and export

Branch: `phase-2/import-export`

```text
GOAL
Make moving in and out of Notebarn safe and complete.

IMPORT
- Zotero (from the S3 spike, now production quality): choose a Zotero data directory; read a copy; map items, creators, collections (nested), tags, notes, attachments (stored and linked), annotations; preserve dates and Zotero keys in an `extra` or `source_ids` table for re-import idempotency (importing twice must not duplicate).
- BibTeX/BibLaTeX, RIS, CSL-JSON, EndNote XML, plain DOI list (CSV/TXT), Mendeley (via its BibTeX/RIS export and, if feasible, its local database; verify what is possible and tell me), Paperpile (BibTeX export).
- Import wizard with preview (counts, warnings, unmapped fields), progress, cancel, and a final report saved as a note. Imports run in a background job and are transactional per batch.

EXPORT
- BibTeX (with stable citation keys, configurable pattern), RIS, CSL-JSON, Markdown (one file per item with front matter), CSV, and "Full library backup" (zip: SQLite snapshot + files + manifest with checksums) plus "Restore from backup".
- Citation key generation: `authorYYYYtitleword` default, collision-safe, editable, stable once assigned.

TESTS
- Fixture libraries for each format; round-trip tests (export then import yields equal items); idempotent re-import; fuzz tests on malformed BibTeX/RIS (no crashes, clear errors).

COMMITS
- `feat(library): add zotero importer with idempotent re-import`
- `feat(library): add bibtex, ris, csl-json and endnote importers`
- `feat(library): add import wizard and report`
- `feat(library): add exporters and full backup and restore`
- `test(library): add round-trip and fuzz tests`

ACCEPTANCE
- Import my real Zotero library (path provided at run time) with a fidelity report matching S3 targets; import twice → no duplicates; full backup restores to an identical library (checksums match).
```

---

## Prompt 2.5 — PDF pipeline

Branch: `phase-2/pdf-pipeline`

```text
GOAL
Store PDFs safely and make their text searchable.

REQUIREMENTS
- Content-addressed file store (SHA-256) under the library folder; dedupe identical files; keep original file names as metadata; never modify original PDFs.
- Background job queue (Rust, tokio) with priorities, retries, cancellation, and a progress UI: text extraction (PDFium), page count, thumbnails (first page + on-demand), metadata sniffing (title/DOI from first pages) to suggest item matches.
- OCR for scanned PDFs (Tesseract) queued only when text layer is missing; language packs selectable; results stored as a hidden text layer in our database (not by rewriting the PDF).
- Full-text index: per-page text in FTS5 with page numbers, so search can jump to a page and snippet.
- "Link vs copy" option for attachments; relink missing files flow; watched folder (settings): new PDFs in a folder are imported, deduped, and matched to metadata; show a review inbox for unmatched ones.
- Open-access PDF fetch: if an item has a DOI and the file is missing, offer "Find PDF" using Unpaywall results, with explicit user action (no automatic downloads). Institutional proxy URL setting for paywalled links (open in the user's browser; we never store their credentials).

COMMITS
- `feat(reader): add content-addressed file store`
- `feat(reader): add job queue with text extraction and thumbnails`
- `feat(reader): add ocr pipeline for scanned pdfs`
- `feat(library): add watched folder and unmatched pdf inbox`
- `feat(library): add find pdf via unpaywall and proxy setting`

ACCEPTANCE
- Import 500 PDFs: extraction completes in the background without freezing the UI; scanned sample gets OCR text; search finds a phrase and shows page + snippet; app restart resumes unfinished jobs.
```

---

## Prompt 2.6 — PDF reader and annotations

Branch: `phase-2/pdf-reader`

```text
GOAL
Build the reader and make every highlight a durable, linkable object.

REQUIREMENTS
- pdf.js viewer in a tab (and split view next to a page): continuous scroll, zoom (fit width/page), rotate, thumbnails sidebar, outline/TOC, in-document search with highlights, dark mode (inverted/sepia options), remember position per file.
- Annotations: highlight (5 colors from the token set: yellow, green, blue, purple, red), underline, note (sticky), area/figure capture (rectangle), freehand ink. Stored with {page, normalized rects, text anchor (quote, prefix, suffix), color, comment, created_at} using the approach validated in spike S2; re-anchor on zoom/text-layer rebuild.
- Rust IPC commands and backend storage: leverage existing SQLite `annotation` table (0001_initial_schema.sql) and `annotation_fts`, adding IPC commands for CRUD (create, list, update, delete) and `get_attachment_bytes`.
- Annotation sidebar: list grouped by page, filter by color/type/text, edit comment, delete, jump to location. Keyboard: select text → press 1–5 to highlight; `N` adds a note.
- Deep links: `notebarn://item/<id>?page=14&annotation=<id>` (and `notebarn://attachment/<id>`) opens the PDF at the highlight; copy-link action.
- Highlights are first-class rows in `annotation` table that other features reference (cards, citations, verification, AI sources). Do not embed them only in the PDF.
- Export annotations: Markdown (quotes with page numbers and comments) and "PDF with annotations burned in" (copy of the PDF via pdf-lib; original untouched in content-addressed store).
- EPUB basic reader and web-snapshot reader (store single-file HTML snapshot with its URL and capture date) with the same highlight model if feasible; if not, clearly mark as follow-up.
- Performance: open a 300-page PDF in < 1 s; highlight response < 50 ms; memory stable after scrolling the full document.

COMMITS
- `feat(reader): add pdf viewer with zoom, search and outline`
- `feat(reader): add highlight and note annotations with anchoring`
- `feat(reader): add annotation sidebar and deep links`
- `feat(reader): add area and ink annotations`
- `feat(reader): add annotation export`
- `feat(reader): add epub and snapshot readers` (or note why deferred)

ACCEPTANCE
- Create 100 highlights across a document, restart, zoom/rotate: ≥ 98% re-anchor correctly (reuse the S2 measurement script); deep links open the right page and highlight.
```

---

## Prompt 2.7 — Highlight → card/note

Branch: `phase-2/highlight-to-note`

```text
GOAL
Make "turn a highlight into a thought" one action.

REQUIREMENTS
- From a highlight: "Send to note" (appends a quote block with page chip and citation chip to a chosen page or the item's default note), "Create card" (creates a standalone card object in the Highlights database with quote, comment, source link, tags).
- Drag a highlight from the annotation sidebar into any page (editor arrives in Phase 3; for now store as a quote card record and render it in a simple read-only card list on the item page).
- Every card keeps a live link to {item id, page, annotation id}; clicking opens the PDF at the exact place; deleting the highlight shows a "source missing" state on cards, never deletes the card.
- A "Highlights" built-in database view lists all highlights across the library, filterable by item, color, tag, and text.

COMMITS
- `feat(reader): add send-to-note and create-card actions`
- `feat(library): add highlights database view`
- `test(reader): add source-link integrity tests`

ACCEPTANCE
- One-click flow from selecting text to a linked card; deleting a highlight leaves the card with a clear missing-source indicator; Highlights view handles 10,000 highlights smoothly.
```

---

## Prompt 2.8 — Search

Branch: `phase-2/search`

```text
GOAL
Fast, trustworthy search across everything.

REQUIREMENTS
- Unified search in the command palette and a full Search page: scopes (library, PDF text, highlights, notes, pages), filters (collection, tag, year, author, type, status), operators (`author:`, `year:2020..2024`, `tag:`, quoted phrases, `-exclude`), recent and saved searches.
- Results show type icon, title, snippet with highlighted terms, page numbers for PDF hits, and keyboard navigation. Enter opens at the exact location.
- Ranking: BM25 from FTS5 with boosts for title/author matches; recency tie-breakers.
- Performance: results in < 200 ms for 5,000 items with 1.5 million words of PDF text; incremental index updates.
- Semantic search is added in Phase 6; leave a clean provider interface (`SearchProvider`) so it plugs in.
- Index maintenance: rebuild command in Settings → Library, with progress and integrity check.

COMMITS
- `feat(search): add unified fts5 search with operators`
- `feat(search): add search page, saved searches and palette integration`
- `perf(search): add incremental indexing and rebuild tool`
- `test(search): add ranking and operator tests`

ACCEPTANCE
- Benchmarks reported against the budget; searching a phrase inside a PDF jumps to its page; saved searches work as smart collections.
```

---

## Prompt 2.9 — Browser connector

Branch: `phase-2/browser-connector`

```text
GOAL
One-click capture from Chrome, Edge, Firefox, and Safari.

REQUIREMENTS
- apps/extension: Manifest V3 WebExtension. Detect scholarly pages (Highwire/citation_* meta tags, DOI, arXiv, PubMed, publisher pages, Google Scholar results) and generic web pages. Toolbar button shows what will be saved (type, title, authors). Options: save item only, save item + PDF, save a single-file snapshot, choose collection and tags.
- Desktop bridge: a loopback HTTP/WebSocket server inside the Tauri app bound to 127.0.0.1 only, random port written to a known file, requests authenticated by a pairing token created in Settings → Connector (shown once, stored in the OS keychain in the app and in extension storage). Reject requests without the token, validate Origin, rate limit, and cap payload sizes. Alternatively use native messaging if the spikes show it is more robust; justify the choice in an ADR.
- When the app isn't running: queue the capture in extension storage and show "Saved, will import when Notebarn opens"; or launch via deep link.
- Safari: wrap the extension in a Safari Web Extension project (document the Xcode steps; building requires macOS and an Apple Developer account).
- Privacy: no remote servers, no analytics, no remote code. Minimal permissions; explain each in the README.

COMMITS
- `feat(ext): add mv3 extension with scholarly page detection`
- `feat(desktop): add local bridge with pairing token`
- `feat(ext): add capture options and offline queue`
- `docs(ext): add install and safari packaging guide`

ACCEPTANCE
- Capturing a journal article, an arXiv page, and a news article each creates a correct item with PDF/snapshot as chosen; an unpaired or wrong-token request is rejected; works with the app closed (queued).
```

---

## Prompt 2.10 — Duplicates, wrap-up

Branch: `phase-2/duplicates-wrap`

```text
TASKS
1. Duplicate detection: match on identifiers first (DOI/arXiv/PMID/ISBN), then normalized title + first author + year with fuzzy tolerance and a confidence score. UI: Duplicates screen with side-by-side comparison, per-field merge choices, "Merge", "Not a duplicate" (remembered), undo window. Merge preserves attachments, notes, tags, collections, annotations (re-pointed), and records a merge log.
2. Performance test: detect duplicates among 20,000 items in under 5 s.
3. Phase 2 exit check script `tools/phase2-exit-check.md`: step-by-step manual checklist (import real library, highlight 300-page PDF, connector capture, search speed, backup/restore) with expected results and a place to record actuals.
4. Update docs/04-roadmap.md, START-HERE.md, CHANGELOG.md (0.3.0). After I merge: tag `v0.3.0-library` and release.

COMMITS
- `feat(library): add duplicate detection and merge`
- `test(library): add duplicate detection benchmarks`
- `docs: add phase 2 exit checklist and update roadmap`

REPORT
Results of the exit checklist, plus the top three issues found.
```
