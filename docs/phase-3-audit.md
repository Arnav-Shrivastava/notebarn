# Phase 3 Audit: Repository State, Schema, & Prompt Reconciliation

- **Audit Date**: 2026-11-16
- **Branch**: `docs/phase-3-reconcile`
- **Scope**: Reconcile Phase 3 (Editor and Databases) prompts with the existing Phase 0, Phase 1, and Phase 2 codebase.
- **Rules Followed**: `AGENTS.md`, `docs/01-product-context.md`, `docs/02-tech-stack.md`, `docs/03-design-system.md`, `docs/04-roadmap.md`, `docs/spikes/SUMMARY.md`.

---

## 1. Executive Summary

Phase 2 (Library and Reader) has concluded with the merging of archive PR 34 (`phase-2/duplicates-wrap`), delivering a full-fidelity reference manager, metadata resolvers, virtualized table UI, multi-format import/export, content-addressed PDF pipeline with PDFium extraction and Tesseract OCR, pdf.js reader with W3C TextQuote anchored highlights, unified FTS5 search, browser extension connector, and duplicate detection/merge.

Before Phase 3 execution begins, this audit establishes the baseline facts of the repository, records every discrepancy in the original Phase 3 prompt suite (`prompts/03-phase-3-editor-databases.md`), outlines the exact migration plan for transforming the Phase 2 library into a built-in database (Prompt 3.7), and presents the reconciled prompts grouped into five logical stages (A through E).

---

## 2. Database Migrations and Schema State

Notebarn uses SQLite in **WAL mode** (`PRAGMA journal_mode = WAL`, `PRAGMA synchronous = NORMAL`, `PRAGMA busy_timeout = 5000`) managed via `rusqlite` with a single-writer lock and an `r2d2` read pool.

Migration tracking is handled by the `schema_migrations` table (`version INTEGER PRIMARY KEY`, `name TEXT`, `applied_at TEXT`), with automated rolling backups created in the user data directory prior to applying migrations with version $> 1$.

### Existing Migrations (v1 through v9)

| Migration File | Version | Key Tables / Virtual Tables Created or Altered | Domain & Purpose |
|---|:---:|---|---|
| `0001_initial_schema.sql` | 1 | `workspace`, `page`, `database`, `property`, `row`, `view`, `reference`, `creator`, `collection`, `collection_item`, `tag`, `reference_tag`, `blob`, `attachment`, `annotation`, `link`, `canvas`, `canvas_item`, `sync_op`, `settings`, `reference_fts`, `annotation_fts` | Core schema v1 baseline from Phase 1. |
| `0002_reference_model.sql` | 2 | `reference` (altered with `volume`, `issue`, `pages`, `publisher`, `language`, `isbn`, `arxiv_id`, `pmid`), `creator` (rebuilt with `literal_name`, `orcid`), `attachment` (altered with `attachment_type`, `content_hash`, `source`, `text_extraction_status`), `reference_relation`, `reference_note`, `reference_identifier`, updated `reference_fts` | Complete reference data model for CSL-JSON parity. |
| `0003_metadata_resolvers.sql` | 3 | `metadata_cache`, `metadata_queue` | On-disk TTL cache and offline retry queue for Crossref, OpenAlex, Semantic Scholar, etc. |
| `0004_reference_status.sql` | 4 | `reference` (altered with `status TEXT DEFAULT 'to_read'`) | Reading status workflow (`to_read`, `reading`, `done`). |
| `0005_import_source_records.sql` | 5 | `source_record` | Source system key tracking (e.g. Zotero item keys) for idempotent re-import. |
| `0006_pdf_pipeline.sql` | 6 | `pdf_page_text`, `pdf_page_fts`, `background_job`, `unmatched_pdf` | Content-addressed PDF extraction, page-level FTS, background queue, unmatched inbox. |
| `0007_highlight_cards.sql` | 7 | `highlight_card` | Standalone thought cards linked to annotations with resilient missing-source handling. |
| `0008_unified_search.sql` | 8 | `page_fts`, `note_fts`, `saved_search`, `recent_search` | FTS5 unified search across pages, notes, references, and PDF text; smart collection saved searches. |
| `0009_duplicate_detection_and_merge.sql` | 9 | `duplicate_dismissal`, `merge_log` | Persistent "not a duplicate" pair dismissals and undoable merge audit logs. |

### Schema Status for Phase 3 Start
- **Next Migration Version**: `10` (e.g. `0010_page_persistence.sql`).
- **Pre-existing Database Entities**: The tables `database`, `property`, `row`, `view`, `page`, and `link` were already defined in `0001_initial_schema.sql`. However, their columns and storage models reflect the initial v1 skeleton, not the full Phase 3 requirements (e.g. `page.position` is currently `REAL`, not fractional indexing strings; Yjs binary deltas and snapshot history are not yet modeled; formula configs and rollup caching tables do not exist).

---

## 3. Storage of Phase 2 Library Tables & Saved Views Today

An essential prerequisite for Prompt 3.7 is understanding how bibliographic references and library views are stored today:

1. **Source of Truth for References**:
   - Primary reference metadata resides in `reference` (with core indexed columns `title`, `doi`, `abstract`, `publication_title`, `date`, `citation_key`, `url`, `status`, etc., and `extra_fields` JSON for lossless preservation).
   - Related entities reside in normalized tables: `creator` (authors/editors), `collection` and `collection_item` (nested collections), `tag` and `reference_tag`, `attachment` (linked to `blob` store), `reference_identifier`, `reference_relation`, and `reference_note`.
   - IPC query: `ipc.listItems(workspaceId, collectionId, tagId, search)` executes SQL joins and aggregations directly in Rust (`src-tauri/src/db/references.rs`).

2. **Saved Views in Phase 2**:
   - **Storage Location**: Saved views are currently stored **client-side in `localStorage`** under keys:
     - `notebarn_library_saved_views` (array of `SavedView` objects containing view ID, name, filter groups, active search query, column visibility, column order, column sizing).
     - `notebarn_library_active_view` (ID string of the currently active view).
   - **Default Pre-configured Views**:
     - `view-all`: "All items" (no filters).
     - `view-to-read`: "To read" (filter: `status == to_read`).
     - `view-reading`: "Reading" (filter: `status == reading`).
     - `view-by-status`: "By status" (grouped layout).
   - **SQLite `view` Table**: Remains completely empty/unused in Phase 2.
   - **Smart Collections**: Saved search queries with scopes/operators are persisted in the SQLite `saved_search` table.

---

## 4. IPC Commands Inventory

The desktop app registers 85+ typed Tauri IPC commands in `apps/desktop/src-tauri/src/commands/mod.rs`, mirrored in `packages/core/src/index.ts` and `apps/desktop/src/lib/ipc.ts`:

- **Workspaces & Shell**: `create_workspace`, `list_workspaces`, `get_workspace`, `update_workspace`, `delete_workspace`, `get_app_info`, `run_integrity_check`, `list_backups`, `restore_from_backup`.
- **Pages (Phase 1 Baseline)**: `create_page`, `list_pages`, `get_page`, `update_page`, `delete_page`, `restore_page`, `list_trash`, `delete_page_permanent`.
- **References & Creators**: `create_item`, `get_item`, `update_item`, `delete_item`, `list_items`, `add_creator`, `remove_creator`, `set_item_collections`, `set_item_tags`, `bulk_update_status`, `bulk_delete_items`, `bulk_add_collection`, `bulk_remove_collection`, `bulk_add_tag`, `bulk_remove_tag`.
- **Metadata Resolvers**: `resolve_identifier`, `get_resolver_settings`, `save_resolver_settings`, `add_item_by_identifier`, `list_metadata_jobs`, `process_metadata_queue`.
- **Collections & Tags**: `list_collections`, `create_collection`, `update_collection`, `delete_collection`, `list_tags`, `create_tag`, `delete_tag`.
- **Attachments & Blobs**: `add_attachment`, `delete_attachment`, `get_attachment_bytes`, `get_attachment_path`, `store_attachment`, `check_attachment_status`, `relink_attachment`.
- **Annotations & Highlights**: `create_annotation`, `list_annotations`, `get_annotation`, `update_annotation`, `delete_annotation`, `list_all_annotations`.
- **Highlight Cards & Notes**: `create_card`, `list_cards`, `get_card`, `delete_card`, `add_note`, `delete_note`.
- **PDF Pipeline & OCR**: `enqueue_pdf_job`, `list_background_jobs`, `get_background_job`, `cancel_background_job`, `retry_background_job`, `process_next_pdf_job`, `resume_interrupted_jobs`, `search_pdf_pages`, `get_page_thumbnail`, `get_ocr_config`, `save_ocr_config`, `get_available_ocr_languages`, `run_ocr_for_attachment`, `get_watched_folder_config`, `save_watched_folder_config`, `scan_watched_folders`, `list_unmatched_pdfs`, `match_unmatched_pdf`, `create_reference_from_unmatched_pdf`, `dismiss_unmatched_pdf`, `find_open_access_pdf`, `download_open_access_pdf`, `get_institutional_proxy_config`, `save_institutional_proxy_config`, `format_proxied_url`.
- **Import & Export**: `preview_import`, `execute_import`, `export_library`, `create_full_backup`, `restore_full_backup`.
- **Unified Search**: `search_unified`, `list_saved_searches`, `create_saved_search`, `update_saved_search`, `delete_saved_search`, `list_recent_searches`, `record_recent_search`, `clear_recent_searches`, `check_search_integrity`, `rebuild_search_index`.
- **Connector Bridge**: `get_connector_status`, `generate_connector_token`, `revoke_connector_token`.
- **Duplicates**: `detect_duplicates`, `dismiss_duplicate`, `list_duplicate_dismissals`, `merge_references`, `undo_merge`, `list_merge_logs`.

### Commands Missing for Phase 3
- Yjs update persistence: `save_page_yjs_update`, `get_page_yjs_doc`, `compact_page_yjs_updates`.
- Page version history: `list_page_versions`, `get_page_version`, `restore_page_version`.
- Database CRUD & Query engine: `create_database`, `get_database`, `update_database`, `delete_database`, `create_property`, `update_property`, `delete_property`, `query_database_rows`, `create_row`, `update_row`, `delete_row`, `create_view`, `update_view`, `delete_view`.
- Backlinks & Graph index: `get_backlinks_for_page`, `get_graph_data`, `scan_unlinked_mentions`.

---

## 5. UI Components Inventory (`packages/ui`)

`packages/ui` provides Notion-styled accessible design primitives and composed components:

- **Primitives**: `Avatar`, `Badge`, `Button`, `Checkbox`, `ContextMenu`, `Dialog`, `Divider`, `DropdownMenu`, `EmptyState`, `IconButton`, `Input`, `Kbd`, `Popover`, `RadioGroup`, `Resizable` (`react-resizable-panels`), `ScrollArea`, `Select`, `Sheet`, `Skeleton`, `Switch`, `Tabs`, `Textarea`, `Toast` / `Toaster`, `Tooltip`.
- **Composed Components**: `BrandMark`, `Breadcrumbs`, `CommandPalette`, `PropertyRow`, `SidebarItem`.
- **Tokens**: `tokens.css` defines CSS variables for surfaces, text, borders, brand (`--accent: #b4372e`), status, shadows, and block/highlight color tokens (light/dark pairs meeting WCAG 4.5:1).
- **Self-Hosted Fonts**: Inter, JetBrains Mono, Source Serif 4 (WOFF2 formats with SIL Open Font License).
- **Iconography**: Lucide React icons exposed through centralized mappings.
- **Missing Composed Components needed in Phase 3**:
  - `SlashMenu` (Tiptap floating trigger menu).
  - `BlockHandle` (hover-revealed `+` and drag handle).
  - `FloatingSelectionToolbar` (contextual text format bar).
  - `DatabaseView` cell editors (select pill, date picker, relation link).
  - `BoardCard` for Kanban view.
  - `FilterBuilder` generalization (promote from `apps/desktop` to `packages/ui` or share).

---

## 6. Features Built in Earlier Phases

- **Phase 0 (Landing Page)**:
  - Notion-style responsive landing page deployed on Cloudflare Pages (`notebarn.in`).
  - Lighthouse scores $\ge 95$ across performance, a11y, best practices, SEO.
  - Zero third-party tracker requests.
- **Phase 1 (Foundation)**:
  - Tauri v2 shell on macOS and Windows with auto window-state preservation.
  - SQLite WAL database engine, migration runner, automated backups.
  - Spikes S1–S5 completed and documented in `docs/spikes/SUMMARY.md` (all GO / GO-WITH-CHANGES). Electron fallback rejected.
  - CI build matrix for desktop builds and releases.
- **Phase 2 (Library and Reader)**:
  - 15 reference item types with 50-item round-trip CSL-JSON validation.
  - Rate-limited metadata resolvers with offline retry queue.
  - Virtualized library table with collections tree, tag filtering, and item detail panel.
  - Multi-format import (Zotero, BibTeX, RIS, CSL-JSON, EndNote XML, DOI list) and full backup/restore.
  - PDF storage, PDFium background text extraction, Tesseract OCR, watched folder, open-access lookup.
  - pdf.js reader with W3C TextQuote anchored highlights, sticky notes, thumbnails, and deep linking (`notebarn://`).
  - Highlight-to-note quotes, standalone highlight cards, and dedicated highlights view.
  - Unified FTS5 search with boolean operators, facet filtering, and saved searches.
  - Browser extension (Chrome, Edge, Firefox, Safari) with token-paired loopback bridge.
  - Duplicate detection engine with fuzzy matching and reversible merge audit logs.

---

## 7. Dependency and License Audit

All dependencies adhere to NoteBarn's Non-Negotiable #3 (Zero Telemetry, Privacy First) and open-source licensing rules:

| Package / Crate | Ecosystem | Version | License | Status & Usage |
|---|---|---|---|---|
| `react`, `react-dom` | npm | `19.0.0` | MIT | Core UI library. |
| `@radix-ui/react-*` | npm | Various (`^1.3.1`–`^2.4.1`) | MIT | Headless accessible UI primitives. |
| `@tanstack/react-table` | npm | `^8.21.3` | MIT | Virtualized table logic. |
| `@tanstack/react-virtual` | npm | `^3.14.26` | MIT | High-performance list/table virtualization. |
| `@tauri-apps/api`, plugins | npm | `^2.12.4` | MIT / Apache-2.0 | Native desktop bridge. |
| `lucide-react` | npm | `^1.71.0` | ISC | UI iconography. |
| `pdfjs-dist` | npm | `4.10.38` | Apache-2.0 | PDF rendering and text layer traversal. |
| `pdf-lib` | npm | `^1.17.1` | MIT | Burn-in annotation PDF export. |
| `rusqlite` | Cargo | `0.41.1` | MIT | Embedded SQLite database. |
| `r2d2` | Cargo | `0.8.10` | MIT / Apache-2.0 | SQLite connection pooling. |
| `tokio` | Cargo | `1.54.1` | MIT | Asynchronous runtime. |
| `lopdf` | Cargo | `0.47.0` | MIT | PDF parsing and metadata sniffing. |
| `tiny_http` | Cargo | `0.12.0` | MIT / Apache-2.0 | Local loopback connector bridge. |
| `keyring` | Cargo | `4.2.0` | MIT / Apache-2.0 | OS keychain token storage. |
| `ts-rs` | Cargo | `12.0.1` | MIT | Rust-to-TypeScript type generation. |

### Dependencies to Add in Phase 3
- `@tiptap/react`, `@tiptap/pm`, `@tiptap/core`, `@tiptap/starter-kit` (MIT) — Block editor.
- `yjs` (MIT) & `y-prosemirror` (MIT) — Collaborative text CRDT engine.
- `shiki` (MIT) — Offline syntax highlighting.
- `katex` (MIT) — Offline LaTeX math rendering.
- `mermaid` (MIT) — Diagram rendering.
- `@dnd-kit/core`, `@dnd-kit/sortable` (MIT) — Drag-and-drop block and board manipulation.
- `fractional-indexing` (MIT) or promote spike S5 implementation.

---

## 8. CI Workflows State

- `.github/workflows/ci.yml`:
  - Runs on PRs and pushes to `main`.
  - Quality jobs: Biome formatting and linting, TypeScript typecheck (`turbo typecheck`), Playwright desktop E2E tests.
  - Rust quality jobs: Linux WebKit dependencies, `cargo fmt --check`, `cargo clippy -D warnings`, `cargo test`.
  - Windows Rust job: `cargo test` on `windows-latest` on pushes to `main`.
- `.github/workflows/desktop-build.yml`:
  - Builds unsigned Universal macOS DMG (`universal-apple-darwin`) and Windows NSIS/MSI installers.
- `.github/workflows/release.yml`:
  - Runs on `v*` tags with secrets configured for Apple Notarization, Windows Authenticode signing, and Tauri updater private keys.

---

## 9. Open TODOs and Dead Code

- A full search across `apps/` and `packages/` revealed **zero** `TODO` or `FIXME` comments in active application code.
- All code follows strict TypeScript and Rust Clippy guidelines with zero dead code.

---

## 10. Source Prompt Contradictions & Missing Assumptions

Every prompt in `prompts/03-phase-3-editor-databases.md` was audited against the current repository state:

### Prompt 3.1: Page model and persistence
- **Contradiction with Schema**: Assumes creating the page table. Table `page` already exists in `0001_initial_schema.sql` with columns `(id, workspace_id, parent_page_id, title, icon, cover_url, is_favorite, position, created_at, updated_at, deleted_at, hlc)`.
- **Migration Number**: Must be migration `10` (`0010_page_persistence.sql`), not migration 1 or 2.
- **Position Column**: Existing `position` is `REAL` (f64), whereas Prompt 3.1 requires fractional indexing strings. A migration is required to introduce `order_key TEXT` or migrate `position`.
- **Missing Page Columns**: `page_font`, `width`, `is_locked` do not exist on `page`.
- **Missing Tables**: `page_yjs_snapshot`, `page_yjs_update`, and `page_version` do not exist.
- **Search Index Collision**: `page_fts` was already created in `0008_unified_search.sql` indexing `(page_id, title)`. It must be extended or supplemented to index body content extracted from Yjs documents.
- **CRDT Architecture**: Rust does not have `yrs` installed. Storing base64 or binary deltas (`BLOB`) in SQLite managed via IPC is the approach validated in Spike S5.

### Prompt 3.2: Block editor core
- **Missing Dependencies**: `@tiptap/react`, `@tiptap/core`, `@tiptap/pm`, `@tiptap/starter-kit`, `y-prosemirror`, `yjs`, `shiki` are not in `apps/desktop/package.json`.
- **Existing Page View**: `PageView.tsx` already exists from Phase 1/2 with title editing, icon picker, cover image picker, and a card list. The block editor must replace the placeholder `<textarea>` and static body without breaking the existing page header or drag-and-drop highlight cards.

### Prompt 3.3: Research blocks
- **Missing Dependencies**: `katex` and `mermaid` are not in `package.json`.
- **Pre-existing Highlight Cards**: Phase 2 Prompt 2.7 already built `highlight_card` and `create_card` IPC. Prompt 3.3 must integrate directly with these existing structures rather than creating a competing schema.
- **Citation Engine**: Full `citeproc-rs` is scheduled for Phase 8. Prompt 3.3 correctly specifies a lightweight `CitationFormatter` interface in `packages/citations`.

### Prompt 3.4: Links, backlinks, graph index
- **Table Exists**: The `link` table already exists in `0001_initial_schema.sql` with `(id, workspace_id, source_id, source_type, target_id, target_type, link_type, created_at, updated_at, deleted_at, hlc)`.
- **Missing**: Incremental link extraction from Yjs documents, backlinks query IPC, and graph force-directed layout engine (Canvas/WebGL).

### Prompt 3.5: Database engine
- **Tables Exist**: Tables `database`, `property`, `row`, `view` already exist in `0001_initial_schema.sql`, and Rust structs exist in `src-tauri/src/models/database.rs`.
- **Missing**: No CRUD functions, IPC commands, query engine, or formula parser exist.
- **Built-in Database Projection**: The prompt specifies exposing built-in tables (References, Highlights, Notes) as virtual projections. In Phase 2, `reference`, `annotation` / `highlight_card`, and `reference_note` tables exist, but Projects and Tasks do not exist until Prompt 3.8.

### Prompt 3.6: Database views
- **Dependencies Present**: TanStack Table and TanStack Virtual are already installed.
- **Missing Dependencies**: `@dnd-kit/core` and `@dnd-kit/sortable` are required for Kanban board view dragging.

### Prompt 3.7: Rebuild Library on database engine
- **Saved Views Reality**: Phase 2 library saved views are currently in browser `localStorage`, not SQLite `view`. The migration must migrate `localStorage` views into the SQLite `view` table under the built-in References database.
- **Custom Properties**: Custom reference properties must be stored without mutating the core `reference` table schema.

### Prompt 3.8: Workflow databases and templates
- **Missing Native Plugins**: Global shortcut capture requires `@tauri-apps/plugin-global-shortcut`. Local reminders require `@tauri-apps/plugin-notification`.

### Prompt 3.9: Importers from Notion/Obsidian, trash, wrap-up
- **Existing Trash Support**: `list_trash`, `restore_page`, and `delete_page_permanent` already exist for pages. Prompt 3.9 must expand trash support to include cascade behavior, auto-purge (30 days), and database entities.

---

## 11. Risks & Founder-Only Prerequisites by Stage

| Stage | Sub-prompts | Founder-Only Prerequisites | Key Technical Risks & Mitigations |
|---|---|---|---|
| **Stage A** | 3.1 + 3.2 | • Clarify Rust vs TS boundary for Yjs compaction.<br>• Provide 10,000-word benchmark test document. | • *Risk*: Typing latency degradation in 10,000-word documents.<br>• *Mitigation*: Tiptap block memoization; unmount off-screen DOM nodes if necessary. |
| **Stage B** | 3.3 + 3.4 | • Select standard CSL style definitions (APA 7th, IEEE, Nature).<br>• Provide 5,000-node graph test dataset. | • *Risk*: Layout reflows caused by inline KaTeX/Mermaid during typing.<br>• *Mitigation*: Debounced rendering and isolated shadow-DOM / container blocks. |
| **Stage C** | 3.5 + 3.6 | • Define formula expression syntax specification.<br>• Provide 10,000-row database benchmark dataset. | • *Risk*: $N+1$ query cascades during relation and rollup evaluation.<br>• *Mitigation*: Batch projection queries with SQLite indexed views and memoized rollup caches. |
| **Stage D** | 3.7 | • Test library dataset (5,000–20,000 references from Phase 2 testing). | • *Risk*: UI regression or scroll latency in virtualized library table.<br>• *Mitigation*: Zero changes to core `reference` table; strict benchmarking against Phase 2 budget (<100 ms detail open, 60 fps scroll). |
| **Stage E** | 3.8 + 3.9 | • Recruit 10–15 private alpha testers for the Phase 3 gate interview.<br>• Obtain sample Notion export zip and Obsidian vault.<br>• Verify legal readiness: trademark filing and privacy policy. | • *Risk*: Malformed Notion CSV or non-standard Obsidian wikilink syntax.<br>• *Mitigation*: Strict preview wizard with unmapped item reporting and transactional batching. |

---

## 12. Migration Plan: Turning Phase 2 Library into a Built-in Database (Prompt 3.7)

### Architecture & Non-Negotiable Source of Truth
The Phase 2 `reference` table (along with `creator`, `collection`, `tag`, `attachment`, `reference_identifier`, `reference_relation`, and `reference_note`) remains the **uncompromised source of truth** for all bibliographic data. Bibliographic rows are never duplicated or flattened into generic database row tables.

### Step-by-Step Migration Strategy

1. **Migration 0012 (Built-in References Database)**:
   - Insert a singleton database record into SQLite:
     ```sql
     INSERT OR IGNORE INTO database (id, workspace_id, name, description, created_at, updated_at, hlc)
     VALUES ('db-references-builtin', 'default-ws', 'References', 'Built-in reference library database', datetime('now'), datetime('now'), '000000000000:0000:node0');
     ```
   - Insert built-in system `property` records representing core bibliographic fields (`title`, `item_type`, `creators`, `date`, `publication_title`, `status`, `doi`, `citation_key`, `tags`, `collections`, `attachments`). Each is flagged as `is_system = 1`.

2. **Custom Properties Storage**:
   - Create a dedicated extension table for custom properties added to references:
     ```sql
     CREATE TABLE IF NOT EXISTS reference_custom_property (
         id TEXT PRIMARY KEY NOT NULL,
         workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
         reference_id TEXT NOT NULL REFERENCES reference(id) ON DELETE CASCADE,
         property_id TEXT NOT NULL REFERENCES property(id) ON DELETE CASCADE,
         value_json TEXT NOT NULL DEFAULT 'null',
         created_at TEXT NOT NULL,
         updated_at TEXT NOT NULL,
         hlc TEXT NOT NULL
     );
     CREATE UNIQUE INDEX IF NOT EXISTS idx_ref_custom_prop ON reference_custom_property(reference_id, property_id);
     ```
   - Users can add custom properties (e.g. "Methodology", "Relevance rating", "Read date") which live cleanly in this table without altering the `reference` schema.

3. **Query Engine Projection Provider (`ReferenceProjection`)**:
   - In Rust (`src-tauri/src/db/projections/references.rs`), implement a query handler for `database_id == 'db-references-builtin'`.
   - Executes a high-performance query joining `reference` with aggregated `creator` strings, tags, and custom property JSON, returning a unified `DatabaseRow` shape.

4. **Saved Views Migration**:
   - On first startup of Phase 3, a one-time migration in the desktop app reads `localStorage.getItem('notebarn_library_saved_views')`.
   - For each view (e.g. `view-all`, `view-to-read`, `view-reading`), a record is inserted into the SQLite `view` table referencing `database_id = 'db-references-builtin'`.
   - `localStorage` keys are retained as a backup.

5. **Frontend Zero-Regression Mount**:
   - `LibraryView.tsx` wraps the shared `<DatabaseView databaseId="db-references-builtin" />`, keeping the existing `CollectionsTree` sidebar on the left, the top toolbar, `AddItemDialog`, and `ItemDetailPanel`.

---

## 13. Proposed Changes for Founder Decision

1. **Yjs Persistence Engine**:
   - *Proposal*: Handle Yjs binary encoding and doc manipulation in the webview via `yjs` (npm), sending binary updates (`doc_binary`) to Rust over IPC for persistence in SQLite. Rust manages atomic transactions, compaction triggers, and snapshot tables.
   - *Rationale*: Avoids adding the heavy and still-evolving `yrs` Rust crate, eliminates potential cross-language CRDT serialization drift, and directly reuses the architecture validated in Spike S5.

2. **Formula Language Architecture**:
   - *Proposal*: Implement a lightweight sandboxed expression evaluator in TypeScript for immediate reactive UI evaluation, paired with a matching evaluator in Rust for offline background query filtering.
   - *Rationale*: Guarantees instant formula recalculation during table cell editing without round-trip IPC latency.

3. **Kanban Drag-and-Drop Library**:
   - *Proposal*: Adopt `@dnd-kit/core` and `@dnd-kit/sortable` (MIT license) in `packages/ui` and `apps/desktop`.
   - *Rationale*: Fully accessible, lightweight, and specifically designed for React 19 virtualized lists and boards.
