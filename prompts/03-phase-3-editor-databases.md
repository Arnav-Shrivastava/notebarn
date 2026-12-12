# Phase 3 — Editor and Databases (Antigravity prompts)

**Goal:** Notion-quality pages and databases, with research blocks, backlinks, and the library rebuilt on the same database engine so researchers can customize everything.

**Before you start:** Phase 2 is merged and tagged `v0.3.0-library`. Decision confirmed with the audit: the Library table from Phase 2 becomes a *built-in database* in this phase. The reference tables (`reference`, `creator`, `collection`, `tag`, `attachment`, `reference_identifier`, `reference_relation`, `reference_note`) remain the uncompromised source of truth and are exposed as a database with computed properties and a custom properties extension table (`reference_custom_property`), rather than duplicating data.

**Conventions for every prompt**
- Start: `git switch main && git pull --ff-only && git switch -c <branch>`.
- Read `AGENTS.md`, `docs/02-tech-stack.md`, `docs/03-design-system.md`, `docs/spikes/SUMMARY.md`, `docs/phase-3-audit.md`.
- Finish: small Conventional Commits, `git push -u origin <branch>`, print the PR link, do not merge.
- Refresh rule: before running each prompt, ask the agent: "Read the current repo and tell me whether this prompt still matches the code. List corrections before you start." Apply corrections, then run.
- Performance budgets (`docs/02-tech-stack.md`): typing latency under 16 ms in a 10,000-word page; 10,000-row database scrolls at 60 fps; open large page under 300 ms.
- Local-first & Zero Data Loss: all mutations apply locally first with HLC timestamps; backups created before migrations $\ge 2$.

---

# Stage A — Page Model & Block Editor Core

## Prompt 3.1 — Page model and persistence

Branch: `phase-3/page-model`

```text
GOAL
Define how pages are stored, ordered, and versioned on top of the existing schema.

REQUIREMENTS
- Database Migration 10 (`0010_page_persistence.sql`):
  - Table `page` already exists from 0001_initial_schema.sql. Alter `page` to add: `order_key TEXT NOT NULL DEFAULT 'a0'`, `page_font TEXT NOT NULL DEFAULT 'sans'`, `width TEXT NOT NULL DEFAULT 'default'`, and `is_locked INTEGER NOT NULL DEFAULT 0`.
  - Add tables for Yjs CRDT document binary persistence:
    - `page_yjs_snapshot` (`id TEXT PRIMARY KEY`, `workspace_id TEXT REFERENCES workspace(id) ON DELETE CASCADE`, `page_id TEXT NOT NULL REFERENCES page(id) ON DELETE CASCADE`, `doc_binary BLOB NOT NULL`, `state_vector BLOB`, `created_at TEXT NOT NULL`, `hlc TEXT NOT NULL`).
    - `page_yjs_update` (`id TEXT PRIMARY KEY`, `workspace_id TEXT REFERENCES workspace(id) ON DELETE CASCADE`, `page_id TEXT NOT NULL REFERENCES page(id) ON DELETE CASCADE`, `update_binary BLOB NOT NULL`, `created_at TEXT NOT NULL`, `hlc TEXT NOT NULL`).
  - Add table for local version history:
    - `page_version` (`id TEXT PRIMARY KEY`, `workspace_id TEXT REFERENCES workspace(id) ON DELETE CASCADE`, `page_id TEXT NOT NULL REFERENCES page(id) ON DELETE CASCADE`, `title TEXT NOT NULL`, `doc_binary BLOB NOT NULL`, `word_count INTEGER NOT NULL DEFAULT 0`, `snapshot_reason TEXT NOT NULL DEFAULT 'auto'`, `created_at TEXT NOT NULL`, `hlc TEXT NOT NULL`).
    - Indices on `(page_id, created_at DESC)`.
- Fractional indexing for sibling order: use fractional indexing strings (e.g. 'a0', 'a1', 'a05') with deterministic `(order_key ASC, id ASC)` sorting.
- Cycle prevention when re-parenting: Rust validation query to ensure a page cannot be made a child of itself or any of its descendants.
- Cascade behavior for trash/restore: soft-deleting a page recursively soft-deletes all descendant child pages with the same tombstone HLC; restoring a page restores its descendants (or re-parents orphaned children to workspace root if parent remains trashed).
- Local version history: store periodic snapshots (every 5 minutes of continuous edits, on page close, or on explicit Ctrl/Cmd+S save) with retention policy (keep last 50 versions or 30 days). IPC to list versions, read a version snapshot, and restore (restoring applies as a new version transaction, never destructive).
- Yjs compaction: compact incremental updates from `page_yjs_update` into `page_yjs_snapshot` on page unload and idle timeout (>30 seconds of inactivity).
- Search index hooks: extend `page_fts` (created in migration 0008) to index extracted plain text alongside page titles; debounced text extraction hook triggered when Yjs document updates are saved.
- IPC commands: `save_page_yjs_update`, `get_page_yjs_doc`, `compact_page_yjs_updates`, `list_page_versions`, `get_page_version`, `restore_page_version`, `duplicate_page`, `create_page_from_template`.
- Tests: Rust unit and integration tests covering Yjs binary persistence round-trip, compaction, version snapshot restore, fractional index reordering, and re-parenting cycle detection.

COMMITS
- `feat(db): add page persistence, yjs snapshots and version history migration`
- `feat(editor): add yjs binary storage, compaction and fts hooks`
- `feat(editor): add version history and restore IPC`
- `feat(editor): add page templates and deep duplication`
- `test(editor): add persistence, ordering and cycle prevention tests`

ACCEPTANCE
- Kill the app mid-edit: no more than 1 second of edits lost upon relaunch; restore a version works cleanly; re-parenting operations never create cycles; fractional ordering tie-breaking is deterministic.
```

### Pause and verify (Prompt 3.1)
- [ ] Run `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml --test migration_tests` to ensure Migration 10 applies cleanly on top of 0009 with automated backup.
- [ ] Run `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml` to verify round-trip tests for Yjs blob persistence, snapshot compaction, and cycle prevention.
- [ ] Run `pnpm typecheck` to confirm generated TS bindings for new IPC commands.

---

## Prompt 3.2 — Block editor core

Branch: `phase-3/editor-core`

```text
GOAL
Build the Notion-style block editor on Tiptap/ProseMirror with Yjs.

REQUIREMENTS
- Install production dependencies in `apps/desktop/package.json` with pinned versions: `@tiptap/react`, `@tiptap/core`, `@tiptap/pm`, `@tiptap/starter-kit`, `yjs`, `y-prosemirror`, `shiki`.
- Blocks: paragraph, heading 1–3, bulleted list, numbered list, to-do list (checkbox with strikethrough), toggle block (collapsible content), quote block, callout block (icon picker + token-based background color), divider, code block (Shiki syntax highlighting, language selector, copy-to-clipboard button), table block (inline cell editing, resize columns, header row/column toggles), image block, file block, bookmark block, embed block (allow-listed sandboxed iframe for YouTube/Vimeo/PDF), multi-column layout (2–4 columns), synced block (reusable block referencing a single source block across multiple pages).
- Interactions:
  - Slash command menu triggered by `/`, filterable by typing, navigable with arrow keys and Enter, dismissible with Esc.
  - Hover block handle (`+` to add block below, `⋮⋮` six-dot handle to drag and drop) appearing with a 100 ms fade; drop insertion line showing target location.
  - Multi-block selection via Shift+Click and mouse marquee drag.
  - Markdown input shortcuts: `#`, `##`, `###`, `-`, `1.`, `[]`, `>`, `---`, backticks `code`, `**bold**`, `*italic*`.
  - Floating selection toolbar for inline formatting (bold, italic, underline, strikethrough, code, link, highlight color, text color).
  - "Turn into" dropdown menu on block handle to morph between paragraph, headings, lists, toggle, callout, and quote.
  - Paste handling: HTML paste sanitization, Markdown-to-blocks conversion, plain text, and clipboard image paste (automatically stored as a content-addressed blob).
  - Copy as Markdown action for selected blocks or full page.
- Page header integration:
  - Integrate with the existing `PageView.tsx` page header: page title (single-line textarea with Enter focusing the first block), icon picker, cover image picker, and page settings (font: sans/serif/mono, width: default 720px/wide 1100px/full width).
- Undo / Redo: scoped per page via `y-prosemirror` UndoManager, reliable across transactions.
- Accessibility: semantic HTML elements (`<h1>`–`<h3>`, `<ul>`, `<ol>`, `<blockquote`), visible focus rings, full keyboard block manipulation (Alt+Up/Down to move blocks, Tab/Shift+Tab to indent/outdent lists).
- Performance budget: typing latency under 16 ms in a 10,000-word page; open large page in under 300 ms.
- Automated tests: Vitest component tests in `packages/ui` / `apps/desktop` and Playwright E2E tests for core editing flows.

COMMITS
- `feat(editor): add tiptap editor core with yjs binding and text blocks`
- `feat(editor): add slash menu, block handles and drag and drop reordering`
- `feat(editor): add lists, toggles, callouts, tables and columns`
- `feat(editor): add shiki code blocks, media, embeds and synced blocks`
- `feat(editor): add floating selection toolbar, shortcuts and paste handlers`
- `test(editor): add component and e2e tests for editing flows`

ACCEPTANCE
- A tester unfamiliar with the app can create a page with headings, lists, a table, and a callout using only the slash menu in under 3 minutes; typing latency budget (<16 ms) met on a 10,000-word page; keyboard-only flow works without mouse interaction.
```

### Pause and verify (Prompt 3.2)
- [ ] Run `pnpm --filter desktop test` to run Playwright E2E tests for slash menu, block drag-and-drop, and formatting.
- [ ] Profile typing latency in Chrome DevTools on a 10,000-word page; verify frame times remain $\le 16.6\text{ ms}$.
- [ ] Run `pnpm format:check && pnpm lint && pnpm typecheck`.

---

### Try it yourself (Stage A)
1. Launch the desktop app: `pnpm --filter desktop dev`.
2. Create a new page from the sidebar (`+` icon).
3. Type `/h1`, press Enter, and type a heading. Press Enter to drop down to a paragraph.
4. Type `/table`, customize cells, and type `/callout` to insert a highlighted callout with an icon.
5. Select multiple blocks and drag them using the six-dot handle to reorder.
6. Open page options: switch font from Sans to Serif to Mono, and switch content width to Wide.
7. Disconnect network / force kill the app; relaunch and verify all content is completely intact.

---

# Stage B — Research Blocks, Links & Graph

## Prompt 3.3 — Research blocks

Branch: `phase-3/research-blocks`

```text
GOAL
Add the specialized academic and scientific blocks that make Notebarn a research tool.

REQUIREMENTS
- Dependencies: install `katex` (with KaTeX CSS bundled locally) and `mermaid` (MIT) in `apps/desktop/package.json`.
- Citation chip:
  - `@` trigger opens the unified reference search dialog (leveraging `ipc.searchUnified`).
  - Selecting an item inserts an inline citation chip referencing the item ID (not static text).
  - Chip displays formatted author-year (e.g. "Shannon, 1948") using the active citation style setting.
  - Hover card displays reference title, authors, container title, year, DOI, and an "Open PDF" button.
  - Clicking the chip opens the item in the peek panel.
  - Pin to highlight: support pinning citation to a specific page or highlight (e.g. "@Shannon1948, p. 14") with a direct link to the `annotation` ID.
- Quote block from highlight:
  - Specialized research quote node displaying quote text, source reference chip, page number chip, and left color bar matching the highlight color token.
  - Clicking the page chip opens the PDF reader at the exact highlight location.
  - Missing source resilience: if the source annotation is deleted, the card displays a clear "Source missing" amber badge while preserving the quote text intact (reusing `highlight_card` model from Phase 2).
  - Drag-and-drop: dragging a highlight from the PDF Reader annotation sidebar into the editor inserts this quote block.
- Math blocks:
  - Inline math `$…$` and display math block `$$…$$` powered by KaTeX.
  - Interactive editing popover with live rendered preview; copy as LaTeX button.
  - Automatic equation numbering option with `\label{eq:name}` cross-referencing.
- Figure block:
  - Image block with caption, automatic figure numbering ("Figure 1: ..."), and `@fig:name` mention cross-referencing.
- Theorem / Definition / Proof blocks:
  - Styled callout blocks with automatic numbering and category headers (Theorem 1, Lemma 2, Definition 3, Proof).
- Footnotes & Navigation:
  - Inline footnote anchor (`[^1]`) automatically compiling into a bottom footnote area.
  - Live Table of Contents block generated from page headings with smooth scroll jumping.
  - Mermaid diagram block with source code editor and live rendered diagram preview.
  - Simple drawing block: basic shapes (rect, circle, arrow, text) and freehand canvas drawing.
- Bibliography block:
  - Dynamically lists all references cited via `@`-chips on the current page.
  - Formats citations using `CitationFormatter` interface in `packages/citations` with support for common styles (APA, IEEE, Chicago, Nature). Full citeproc-rs arrives in Phase 8.

COMMITS
- `feat(editor): add citation chips, hover cards and highlight anchors`
- `feat(editor): add quote-from-highlight block with live reader links`
- `feat(editor): add katex math, theorem and equation numbering blocks`
- `feat(editor): add figure, footnote, toc and mermaid diagram blocks`
- `feat(editor): add bibliography block with citation formatter interface`
- `test(editor): add research blocks rendering and citation tests`

ACCEPTANCE
- Insert a citation with `@`, change the active workspace citation style, verify chips and bibliography update immediately; deleting a source item shows a clear "missing reference" indicator without corrupting the document; KaTeX equations and Mermaid diagrams render correctly offline.
```

### Pause and verify (Prompt 3.3)
- [ ] Run `pnpm --filter desktop test` to verify citation chip insertion and math block parsing.
- [ ] Verify offline isolation: disconnect internet, create a page with KaTeX math and a Mermaid diagram, and ensure all assets render without network requests.
- [ ] Verify quote block source deletion: create a quote block linked to a highlight, delete the highlight in the PDF reader, and verify the quote block displays the "Source missing" warning while keeping the quote text.

---

## Prompt 3.4 — Links, backlinks, graph index

Branch: `phase-3/links-graph`

```text
GOAL
Make all pages, items, and highlights cross-linkable, index relationships, and visualize the workspace graph.

REQUIREMENTS
- Wikilinks and mentions:
  - `[[` trigger opens an omni-picker searching across pages, reference items, highlight cards, and canvases.
  - Inserts a bidirectional wikilink storing target ID and target type (rename-safe; renaming the target page automatically preserves the link).
  - `@` trigger offers mentions for pages, dates, and references.
- Link index table:
  - Use existing SQLite `link` table from `0001_initial_schema.sql` (`source_id`, `source_type`, `target_id`, `target_type`, `link_type`, `created_at`, `updated_at`, `hlc`).
  - Incremental link parser: on page save/Yjs update, parse links from document state, compute delta against `link` table, and update atomically.
  - Broken-link detection: flag links pointing to deleted or non-existent targets with visual broken-link badge and repair suggestions.
- Backlinks panel:
  - Collapsible Backlinks section in the page footer and in the Peek Panel.
  - Lists all pages and references linking to the current page, grouped by source, with a contextual 100-character text snippet surrounding the link.
  - Unlinked mentions: background scan matching current page title in other pages' text, offering a one-click "Link" button to convert text to a wikilink.
- Graph view:
  - Interactive force-directed network graph view rendered via HTML5 2D Canvas / WebGL.
  - Nodes: pages (colored by tag/collection), references, highlight cards. Edges: wikilinks, relations, citations.
  - Controls: zoom/pan, filter by entity type, filter by tag/collection, search node, depth slider (1–3 hops).
  - Local graph: embedded graph card showing immediate neighbors of the active page.
  - Node hover preview card; clicking node navigates to the page or opens item peek.
  - Performance: smooth 60 fps pan and zoom with 5,000 nodes.
- Rename / Delete integrity:
  - Renaming a page updates backlinks instantly without breaking references.
  - Deleting a page leaves a tombstone link indicator rather than an invisible deletion.

COMMITS
- `feat(editor): add wikilinks parser and omni-picker`
- `feat(db): add link indexing with atomic incremental updates`
- `feat(editor): add backlinks panel and unlinked mentions scanner`
- `feat(graph): add interactive force-directed graph view`
- `test(graph): add graph performance benchmarks and link integrity tests`

ACCEPTANCE
- Rename a page: all incoming wikilinks update their display text while preserving link targets; graph view renders 5,000 nodes interactively at $\ge 55\text{ fps}$; backlinks panel loads in under 100 ms.
```

### Pause and verify (Prompt 3.4)
- [ ] Run `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml` to verify link index triggers and broken link queries.
- [ ] Test wikilink renaming: create Page A with `[[Page B]]`, rename Page B to Page C, and verify the link in Page A reflects the new title.
- [ ] Benchmark graph view with 5,000 nodes; verify pan/zoom runs smoothly above 55 fps.

---

### Try it yourself (Stage B)
1. Open a page in Notebarn. Type `@` and select a paper from your library; verify the citation chip appears with a hover card.
2. Open a PDF in a split tab, highlight a paragraph, and drag the highlight into your editor; verify a styled quote block appears.
3. Type `[[` and link to another page in your workspace.
4. Open the target page: expand the Backlinks section at the bottom to see the incoming link and snippet.
5. Open the Workspace Graph from the sidebar: zoom in and out, drag nodes, and click a node to jump to its page.

---

# Stage C — Database Engine & Views

## Prompt 3.5 — Database engine

Branch: `phase-3/database-engine`

```text
GOAL
Build the Notion-style database query and formula engine that powers custom databases and built-in projections.

REQUIREMENTS
- Database Migration 11 (`0011_database_engine.sql`):
  - Tables `database`, `property`, `row`, `view` already exist from `0001_initial_schema.sql`.
  - Alter `database` to add: `is_builtin INTEGER NOT NULL DEFAULT 0`, `icon TEXT`, `cover_url TEXT`.
  - Alter `property` to add: `is_system INTEGER NOT NULL DEFAULT 0`, `description TEXT`.
  - Create table `property_relation_config` (`id TEXT PRIMARY KEY`, `property_id TEXT NOT NULL REFERENCES property(id) ON DELETE CASCADE`, `target_database_id TEXT NOT NULL REFERENCES database(id) ON DELETE CASCADE`, `is_two_way INTEGER NOT NULL DEFAULT 0`, `two_way_property_id TEXT`, `created_at TEXT NOT NULL`, `hlc TEXT NOT NULL`).
  - Create table `property_rollup_config` (`id TEXT PRIMARY KEY`, `property_id TEXT NOT NULL REFERENCES property(id) ON DELETE CASCADE`, `relation_property_id TEXT NOT NULL REFERENCES property(id) ON DELETE CASCADE`, `target_property_id TEXT NOT NULL REFERENCES property(id) ON DELETE CASCADE`, `calculation TEXT NOT NULL`, `created_at TEXT NOT NULL`, `hlc TEXT NOT NULL`).
- Property types:
  - Title, text, number, select (with color tokens), multi-select, status (to-do, in-progress, done groups), date (with range, time, reminders), checkbox, URL, email, phone, files & media, created_time, last_edited_time, ID.
  - Relation: one-way and two-way relations linking rows across databases.
  - Rollup: count, sum, average, min, max, unique values, percent checked, earliest date, latest date computed over related rows.
  - Research-specific types: citation (link to `reference`), page range, DOI, rating (1–5 stars).
- Sandboxed formula language:
  - Expression engine with zero `eval()` and zero unsafe code execution.
  - Functions: math (`abs`, `round`, `floor`, `ceil`, `min`, `max`, `sum`), text (`concat`, `contains`, `substring`, `length`, `lower`, `upper`, `replace`), dates (`now`, `dateAdd`, `dateBetween`, `formatDate`), logic (`if`, `and`, `or`, `not`, `empty`), prop references (`prop("Property Name")`), and lists (`slice`, `join`).
  - Static type-checking with informative error messages pointing to column spans.
  - Document formula syntax in `docs/formulas.md`; comprehensive fuzz tests and property tests.
- High-performance Query Engine (Rust):
  - Structured queries supporting nested `AND`/`OR` filter groups, multi-column sorts, grouping, and limit/offset pagination.
  - Dynamic SQL generation querying SQLite indexed columns and JSON cell projections.
  - Incremental relation and rollup caching with invalidation triggers when related rows change.
- Built-in database projections:
  - Engine provides a unified query trait (`DatabaseProvider`) allowing built-in databases (References, Highlights, Notes) to expose their domain tables as virtual database rows without data duplication.
- Performance: query 10,000 rows with 3 filters, sort, and grouping in under 100 ms; incremental recomputation of rollups.

COMMITS
- `feat(db): add database engine migration and relation rollup configs`
- `feat(db): add rust query engine with filters, sorts and aggregations`
- `feat(db): add sandboxed formula parser and evaluator`
- `feat(db): add relations and rollups with incremental cache invalidation`
- `test(db): add query engine benchmarks, formula fuzz tests and rollup tests`

ACCEPTANCE
- Create a custom database with relations, rollups, and formulas; formula engine rejects malformed expressions with user-friendly errors; 10,000-row benchmark executes in $< 100\text{ ms}$; relation and rollup updates recompute incrementally.
```

### Pause and verify (Prompt 3.5)
- [ ] Run `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml` to verify formula parser test cases and fuzz tests.
- [ ] Run database query benchmarks on 10,000 generated rows; verify execution latency remains $< 100\text{ ms}$.
- [ ] Verify SQL injection protection: ensure formula queries and dynamic filters use parameterized bindings exclusively.

---

## Prompt 3.6 — Database views

Branch: `phase-3/database-views`

```text
GOAL
Give databases the flexible views researchers need: Table, Board, List, Gallery, Calendar, and Timeline.

REQUIREMENTS
- Install dependencies: `@dnd-kit/core`, `@dnd-kit/sortable` in `apps/desktop/package.json`.
- Database views:
  - **Table View**: virtualized via `@tanstack/react-virtual`, inline cell editors, frozen first title column, column resize with persistent sizing, column reordering, custom row heights, footer aggregation row (sum, average, count).
  - **Board View (Kanban)**: grouped by select, multi-select, or status property; drag-and-drop cards between columns with `@dnd-kit`; column collapse; card property toggles.
  - **List View**: clean minimal vertical list with configurable inline metadata properties.
  - **Gallery View**: card grid with cover images (from attachment thumbnail, PDF cover, or image property), card sizing (small/medium/large).
  - **Calendar View**: monthly and weekly calendar grid mapped to a date property; drag card to reschedule; multi-day date ranges.
  - **Timeline View (Gantt)**: horizontal schedule view mapped to start and end date properties; zoom levels (hours, days, weeks, months); drag bar to move or resize dates.
- View settings & persistence:
  - Filter builder supporting nested groups, any property type, and operators (`equals`, `contains`, `is_empty`, `is_between`).
  - Sort configuration (multiple criteria, ascending/descending).
  - Group by property with collapsible groups.
  - Visible properties checklist per view.
  - Persist views to SQLite `view` table (`filter_query`, `sort_query`, `group_by`, `layout_config`, `position`).
  - View management: tabs for switching views, add view, duplicate view, rename view, delete view.
- Row editing & Page integration:
  - Every row is a page: clicking a row opens it as a page with property rows at the top and the full block editor below.
  - Open modes: Peek panel (side sheet), Center modal, or Full page.
  - Inline database block: databases can be embedded inside any page document as a block node (`/database`).
  - Linked database views: embed a filtered/sorted view of an existing database inside any page.
- Interactions & UX:
  - Multi-select rows with bulk property update and bulk delete.
  - Copy/paste cells from external spreadsheets (tab-separated / CSV).
  - Keyboard navigation: arrow keys to navigate grid, Enter to edit cell, Esc to cancel.
  - Undo/redo for cell value edits.

COMMITS
- `feat(views): add virtualized table view with inline cell editing`
- `feat(views): add kanban board view with drag and drop`
- `feat(views): add gallery, list, calendar and timeline views`
- `feat(views): add view configuration, persistence and filter builder`
- `feat(views): add inline and linked database editor blocks`
- `test(views): add e2e tests for view switching, drag and drop and cell edits`

ACCEPTANCE
- Switch a database across Table, Board, Gallery, Calendar, and Timeline views without data loss or layout jitter; drag a card between board columns to update its status; 10,000-row table scrolls at 60 fps; inline database block renders cleanly inside a document.
```

### Pause and verify (Prompt 3.6)
- [ ] Run `pnpm --filter desktop test` for Playwright E2E view switching and drag-and-drop tests.
- [ ] Verify 60 fps scrolling on a 10,000-row table view using Chrome Performance DevTools.
- [ ] Verify cell clipboard operations: paste a 10x5 table from Excel/Google Sheets into the table view and confirm correct cell population.

---

### Try it yourself (Stage C)
1. In the sidebar, click `+` and choose "New database". Name it "Grant Applications".
2. Add properties: "Funder" (Select), "Amount" (Number), "Deadline" (Date), "Status" (Status: Draft, Submitted, Awarded), "Related Papers" (Relation to References).
3. Add a formula property: `if(prop("Amount") > 100000, "Major Grant", "Standard Grant")`.
4. Create a "Board" view grouped by "Status": drag a card from "Draft" to "Submitted" and verify the status property updates immediately.
5. Create a "Timeline" view: view your grant deadlines across a monthly calendar.
6. Open any document page: type `/database` and select "Linked view of database" -> "Grant Applications" to embed it directly in your notes.

---

# Stage D — Rebuild the Library on the Database Engine

## Prompt 3.7 — Rebuild the Library on the database engine

Branch: `phase-3/library-as-database`

```text
GOAL
Retire the bespoke Phase 2 library table and power the Library with the new database engine, keeping reference tables as the uncompromised source of truth.

REQUIREMENTS
- Database Migration 12 (`0012_builtin_references_database.sql`):
  - Insert singleton database record `id = 'db-references-builtin'`, `name = 'References'`, `is_builtin = 1`.
  - Insert built-in system `property` records for core bibliographic fields: Title (`title`), Item Type (`item_type`), Authors/Creators (`creators`), Publication Date (`date`), Container Title (`publication_title`), Reading Status (`status`), DOI (`doi`), Citation Key (`citation_key`), Tags (`tags`), Collections (`collections`), Attachments (`attachments`). All marked `is_system = 1`.
  - Create table `reference_custom_property` (`id TEXT PRIMARY KEY`, `workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE`, `reference_id TEXT NOT NULL REFERENCES reference(id) ON DELETE CASCADE`, `property_id TEXT NOT NULL REFERENCES property(id) ON DELETE CASCADE`, `value_json TEXT NOT NULL DEFAULT 'null'`, `created_at TEXT NOT NULL`, `updated_at TEXT NOT NULL`, `hlc TEXT NOT NULL`).
  - Unique index on `(reference_id, property_id)`.
- Source of truth preservation:
  - Core reference data remains in `reference`, `creator`, `collection`, `tag`, `attachment` tables. Zero bibliographic duplication into generic row tables.
  - Rust `ReferenceProjection` provider maps query engine requests on `'db-references-builtin'` to high-speed SQLite queries joining `reference` with aggregated creators, tags, and custom property JSON.
- Saved views migration:
  - Automated one-time migration on desktop startup reading Phase 2 saved views from `localStorage` (`notebarn_library_saved_views`, `notebarn_library_active_view`).
  - Inserts equivalent records into the SQLite `view` table referencing `database_id = 'db-references-builtin'`.
  - Default views (`view-all`, `view-to-read`, `view-reading`, `view-by-status`) preserved with 100% fidelity.
- Custom user properties on References:
  - Users can click `+` in the library header to add custom properties (e.g. "Relevance rating", "Methodology", "Read date", "Key takeaway").
  - Custom properties appear alongside core bibliographic columns in Table, Board, Gallery, and List views.
  - Editing a built-in property updates `reference` (or creator/tag); editing a custom property updates `reference_custom_property`.
- Literature-review matrix template:
  - Pre-built literature review template featuring columns: Research Question, Methodology, Sample Size, Key Findings, Limitations, Relevance.
  - One-click action: "Create literature review from collection" pre-fills matrix rows with items from the selected collection.
- Phase 2 UI parity:
  - Keep 100% of Phase 2 features intact: CollectionsTree on the left (nested collections, drag-and-drop, counts), AddItemDialog, ItemDetailPanel peek, "Open PDF" actions, bulk tagging/status updates, and global paste handler.
- Regression performance budget:
  - Scroll 20,000 items at 60 fps; open item detail in $< 100\text{ ms}$.

COMMITS
- `feat(db): add builtin references database and custom properties migration`
- `feat(library): add reference projection provider for database engine`
- `feat(library): migrate localstorage saved views to sqlite views`
- `feat(library): add custom reference properties and literature review template`
- `refactor(library): render library screen through database views engine`
- `test(library): add regression benchmarks and feature parity tests`

ACCEPTANCE
- All Phase 2 exit checklist items continue to pass without regression; custom properties appear and edit cleanly across Table, Board, and Gallery views; literature review template pre-fills from a collection; 20,000-row scroll performance budget met.
```

### Pause and verify (Prompt 3.7)
- [ ] Run `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml` to verify `ReferenceProjection` query execution and custom property updates.
- [ ] Verify `localStorage` migration: start app with existing Phase 2 views in `localStorage`, verify they are written to SQLite `view`, and verify active view loads correctly.
- [ ] Run `pnpm bench` to verify 20,000-item scroll remains at 60 fps and detail opens in under 100 ms.

---

### Try it yourself (Stage D)
1. Open the Library view: verify your existing collections, tags, and items load identically to Phase 2.
2. In the table header, click `+` to add a new column: choose "Rating" (1–5 stars) and name it "Quality".
3. Rate three papers; switch to the "By status" board view: verify the "Quality" stars display on the cards.
4. Select a collection with 5 papers, right-click, and choose "Create literature review table": verify a new database page opens pre-populated with those 5 papers and columns for Methodology and Findings.
5. Open a paper's detail panel: verify both standard metadata and your custom "Quality" property appear and can be edited.

---

# Stage E — Workflow Databases, Importers & Alpha Gate

## Prompt 3.8 — Workflow databases and templates

Branch: `phase-3/workflow-templates`

```text
GOAL
Ship research workflow scaffolding: Projects, Tasks, Quick Capture, and academic templates.

REQUIREMENTS
- Install native plugins: `@tauri-apps/plugin-global-shortcut` and `@tauri-apps/plugin-notification` in `apps/desktop`.
- Database Migration 13 (`0013_workflow_databases.sql`):
  - Insert built-in databases:
    - `db-projects-builtin`: Projects database (properties: Name, Status [Planning, Active, Paused, Completed], Priority, Target Date, Related References, Notes).
    - `db-tasks-builtin`: Tasks database (properties: Task Name, Status [To Do, Doing, Done], Due Date, Priority, Project [Relation to Projects], References [Relation to References]).
- Built-in workflow views:
  - Tasks views: "Today", "This week", "Kanban by status", "Timeline".
  - Scheduled local OS notifications for tasks with due dates and reminders.
- Quick Capture window:
  - Global system shortcut (`Cmd/Ctrl + Shift + Space`) opens a lightweight, floating Quick Capture HUD.
  - Quick note, task, or pasted URL/DOI capture directly into an "Inbox".
  - Dedicated "Inbox" triage screen in the sidebar to review, convert, and file captured items.
- Daily notes:
  - Daily note page with calendar picker in sidebar; auto-created for today on first open; includes today's tasks and reading list.
- Templates gallery (curated, original academic templates, no placeholder lorem ipsum):
  - Literature Note (Summary, Methodology, Strengths/Weaknesses, Critical Questions, Linked Reference).
  - Experiment Log (Hypothesis, Setup/Apparatus, Raw Data, Observations, Artifacts, Next Steps).
  - Meeting Note (Attendees, Discussion, Action Items with inline @-tasks).
  - Thesis Chapter Tracker (Chapter number, Outline, Target Word Count, Citations, Draft Status).
  - Reviewer Response Tracker (Reviewer comment, Proposed revision, Manuscript diff, Status).
  - Journal Club Discussion Template.
- Onboarding experience:
  - First-run sample workspace containing realistic research papers, notes, and an onboarding walkthrough page.
  - "Clear sample data" banner allowing clean removal with a single click.

COMMITS
- `feat(db): add projects and tasks builtin databases migration`
- `feat(workflow): add task views, relations and local reminder notifications`
- `feat(workflow): add global quick capture hud and inbox triage`
- `feat(workflow): add daily notes with calendar navigation`
- `feat(workflow): add academic template gallery and sample onboarding workspace`
- `test(workflow): add quick capture and workflow integration tests`

ACCEPTANCE
- Quick capture HUD opens via global hotkey, captures a note, and closes in $< 500\text{ ms}$; task reminder triggers local notification; a new user finishes onboarding, imports a BibTeX file, creates a literature review table, and opens a PDF in under 10 minutes without help (validated in `docs/user-tests/phase3.md`).
```

### Pause and verify (Prompt 3.8)
- [ ] Test global hotkey: press `Cmd/Ctrl + Shift + Space`, type a quick thought, press Enter, and verify it appears in the Inbox.
- [ ] Test task notification: create a task with a reminder 10 seconds in the future, and verify the OS desktop notification appears.
- [ ] Verify onboarding isolation: click "Clear sample data" and verify all sample records are purged without affecting user-created items.

---

## Prompt 3.9 — Importers from Notion and Obsidian, trash, wrap-up

Branch: `phase-3/import-wrap`

```text
TASKS
1. Notion export importer:
   - Import Notion exports (zip archive containing Markdown pages and CSV databases).
   - Reconstruct page hierarchy, database properties, select options, and attachments.
   - Internal links resolved by page title and Notion UUID into Notebarn wikilinks.
   - Import wizard preview: shows counts, detected properties, unmapped fields, and warnings.
2. Obsidian vault importer:
   - Import Obsidian vault directory: markdown files, `[[wikilinks]]`, `#tags`, frontmatter YAML mapped to page properties, image/PDF attachments.
   - Preserve folder hierarchy as nested page tree.
3. Universal Export:
   - Export single page or full workspace to Markdown + Assets (zip) and static HTML.
4. Comprehensive Trash management:
   - Trash modal with tabs for Pages, References, and Database Rows.
   - Cascading restore with descendants; permanent delete with explicit confirmation.
   - Auto-purge setting: automatically purge items deleted more than 30 days ago.
5. Phase 3 Exit Check script (`tools/phase3-exit-check.md`):
   - Step-by-step verification checklist: typing latency in 10,000-word page, 10,000-row database 60 fps scroll, undo/redo reliability, full keyboard navigation, Notion/Obsidian import fidelity, and automated accessibility pass with Axe-core.
6. Private Alpha kit:
   - Create `docs/alpha-guide.md` for testers (installation, backup guidelines, bug reporting protocol, known limitations).
7. Founder Gate:
   - Create `docs/gate-phase3.md` evaluating the kill/pivot criteria from `docs/04-roadmap.md` against 15 user validation interviews.
8. Roadmap & Release:
   - Update `docs/04-roadmap.md`, `START-HERE.md`, `CHANGELOG.md` (`0.4.0`).
   - Tag `v0.4.0-editor` after PR merge.

COMMITS
- `feat(import): add notion export zip importer with database reconstruction`
- `feat(import): add obsidian vault directory importer with wikilink mapping`
- `feat(export): add workspace and page markdown and html export`
- `feat(editor): add cascading trash restore and 30-day auto-purge`
- `docs: add phase 3 exit checklist, alpha guide and founder gate report`

REPORT
Exit checklist results with measured numbers, plus the three largest architectural risks for Phase 4 (Canvas) and Phase 5 (Sync).
```

### Pause and verify (Prompt 3.9)
- [ ] Run `pnpm typecheck && pnpm lint && pnpm format:check`.
- [ ] Run `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml`.
- [ ] Run Axe-core automated accessibility tests on Editor, Database Views, and Quick Capture.
- [ ] Import sample Notion export and Obsidian vault; verify zero unhandled exceptions and full link resolution.

---

### Try it yourself (Stage E)
1. In Settings -> Import, select "Import from Notion": pick a sample Notion zip export and review the preview wizard report before confirming import.
2. In Settings -> Import, select "Import Obsidian vault": pick an Obsidian folder and verify nested folders map to pages with working `[[wikilinks]]`.
3. Press `Cmd/Ctrl + Shift + Space` anywhere on your OS: type a quick task and verify it routes to your Inbox.
4. Delete a parent page containing sub-pages: open Trash from the sidebar, verify the parent and children appear, and click "Restore" to restore the entire tree.
5. Export your entire workspace to a Markdown zip archive: extract it and verify clean Markdown files and relative asset links.

---

## Proposed changes for founder decision

1. **Yjs Persistence Architecture (Rust vs TypeScript)**:
   - *Original Assumption*: Rust compiles `yrs` to manage Yjs documents, compact updates, and extract text into SQLite.
   - *Code Reality & Spike S5 Outcome*: Spike S5 validated `yjs` (npm) in the webview with 100% convergence across 16,000 operations. Adding `yrs` to Rust introduces potential CRDT binary delta incompatibilities across versions.
   - *Recommendation*: Keep Yjs document state and live transactions in TypeScript (`yjs` + `y-prosemirror`), persisting compacted binary snapshots and incremental updates to SQLite as `BLOB`s over typed IPC. Rust manages atomic storage, snapshot retention, cycle prevention, and version history.

2. **Formula Engine Implementation**:
   - *Original Assumption*: Query engine in Rust computes all formulas on the fly.
   - *Recommendation*: Use a dual-layer approach: a lightweight TypeScript formula evaluator for instantaneous zero-latency cell recalculations in the UI, paired with an identical Rust formula evaluator for background SQL query filtering and sorting.

3. **Kanban & Drag-and-Drop Library**:
   - *Original Assumption*: Unspecified drag-and-drop tool.
   - *Recommendation*: Standardize on `@dnd-kit/core` and `@dnd-kit/sortable` (MIT license). They provide full React 19 compatibility, accessible keyboard dragging, and optimal performance with virtualized lists.
