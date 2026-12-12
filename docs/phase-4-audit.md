# Phase 4 audit: repository state, schema and prompt reconciliation

- **Audit date**: 2026-11-21
- **Branch**: `docs/phase-4-reconcile`
- **Scope**: reconcile Phase 4 (Canvas) in `prompts/04-phases-4-to-10.md` with the code that exists after Phases 0 to 3. Nothing was built.
- **Read first**: `AGENTS.md`, `docs/02-tech-stack.md`, `docs/03-design-system.md`, `docs/04-roadmap.md`, `docs/spikes/SUMMARY.md`, `docs/spikes/canvas-5000.md`, `docs/decisions/0003-canvas-custom-virtualized.md`, `docs/phase-3-audit.md`, `docs/phase-3-tracker.md`, `docs/phase-3-retro.md`, `docs/gate-phase3.md`, `tools/phase3-exit-check.md`. There are no Phase 1 or 2 audit or tracker files (only Phase 3 has them).
- **Output**: `prompts/05-phase-4-canvas.md` (the prompts) and `docs/phase-4-tracker.md` (the tracker).

How to read this file: a statement with a path or a test name was checked in the repo on `main` (`archive@de072ee`, archive PR 51 merged). A statement marked **not verified** was not run.

---

## 1. Executive summary

1. **The canvas approach is decided, so no question to the founder was needed.** Spike S1 chose **Approach B**: a custom transform viewport with an `rbush` spatial index, DOM cards mounted only when visible, and connectors on an HTML5 2D `<canvas>` layer (`docs/spikes/SUMMARY.md` section 1 and 3; ADR 0003). `tldraw` and `@xyflow/react` are rejected. The Phase 4 outline's "connectors on canvas/WebGL" is therefore corrected to Canvas 2D.
2. **There is almost no canvas code.** Migration 1 created two thin tables (`canvas`, `canvas_item`). A Rust model for each exists. There is **no** IPC command, no UI, no sidebar entry, no tab type, no Trash support, no `rbush` in the app. The only canvas code is the throwaway spike in `spikes/canvas-5000/`.
3. **Phase 4 is therefore a migration plus new tables, not a "create".** The next migration is **15** (`0015_canvas_model.sql`). `canvas_item` must be altered, not created. Connectors, groups, z-order, source links, sections and nested canvases do not exist in the schema.
4. **Four things the outline assumes are not true of the code**, and each one changes what Stage B must contain:
   - The reader and a canvas cannot be on screen together. The app shows **one tab at a time** and has **no split view**, although `docs/03-design-system.md` promises one. "Drag a highlight from the reader onto a canvas" cannot be done by a person today.
   - `tauri.conf.json` does not set `dragDropEnabled`. In the pinned `tauri-utils` 2.10.2 its documentation says it must be disabled "to use HTML5 drag and drop on the frontend on Windows". Every HTML5 drag in the app (the Phase 3 highlight drag into the editor, page-tree and tab reordering) has only ever been tested with synthetic events in a browser mock. **Not verified in the real app.**
   - There is no undo stack except per-page Yjs undo and database cell undo. A canvas mixes geometry (rows) and text (Yjs), so undo needs a design before code.
   - The outline never says how items are **created** (toolbar, double-click, paste of an image or text). It lists types but no creation path.
5. **Phase 3 left three things the canvas leans on** (from the retro and tracker): page open is over budget (412 to 449 ms against 300 ms, cause unknown), `[[` cannot link canvases because there is no canvas IPC, and no Mac has ever been used. Every performance number so far is from Windows.
6. **The Phase 3 founder gate is not evaluated** (`docs/gate-phase3.md`: 0 of 15 interviews, no decision). The roadmap and the retro both say Phase 4 should not start until the founder decides. The prompts file makes this a stop condition before 4.1.
7. **Duration:** the outline says 4 to 6 weeks; `docs/04-roadmap.md` was re-estimated after Phase 3 to 2 to 3 weeks. The roadmap is newer and wins. The prompts do not depend on either number.

---

## 2. Canvas approach used (spike S1)

| Item | Decision (source) |
|---|---|
| Engine | Approach B: custom transform viewport, CSS `translate3d` and `scale` on one layer (`SUMMARY.md` S1; ADR 0003) |
| Spatial index | `rbush` 2D R-tree over card bounding boxes in world space; visible query plus 300 px overscan (`canvas-5000.md` 2.2) |
| Connectors | One HTML5 2D `<canvas>` under the cards, bounding-box culling, DPR scaling (`canvas-5000.md` 6.2 and 7.1) |
| Rejected | `tldraw` (licence key checks and environment detection break local-first and privacy), `@xyflow/react` as the core (140.7 MB heap at 5,000 nodes) |
| Measured (Windows 11, WebView2 157, 165 Hz display) | 5,000 cards: **113 fps average**, 30.7 MB heap, 394 DOM elements, 5.2 ms drag latency |
| Not measured | macOS WebKit (checklist only): pinch gesture normalisation, `translate3d` rasterisation limits when zoomed out, Retina canvas scale, memory limits |

Two details in the spike matter for the Phase 4 budget and are not in the outline:

- At 5,000 cards the **1 % low was 17 fps and the minimum 10 fps** (`canvas-5000.md` 4.1). The 113 fps figure is an average on a 165 Hz display. The Phase 4 budget is "60 fps at 5,000 cards". See contradiction C-2.2 and proposed change P-3.
- The spike cards were plain React elements with `<input>` editing. The real cards carry rich text (Tiptap), citation chips, images and KaTeX. Nothing at scale has been measured with those.

`spikes/canvas-5000` is in the pnpm workspace (`pnpm-workspace.yaml` lists `spikes/*`). Its dependencies (`tldraw`, `@xyflow/react`, `rbush`) are therefore in the lockfile, but none is in `apps/desktop/package.json`. The spike code is reference only and must not be imported.

---

## 3. Database migrations and tables

Migrations 1 to 14 exist in `apps/desktop/src-tauri/migrations/` and are registered in `src/migrations/mod.rs`. Versions are tracked in `schema_migrations`; a backup is taken before a migration with version above 1 (`migrations/backup.rs`).

| # | File | Relevance to Phase 4 |
|---|---|---|
| 1 | `0001_initial_schema.sql` | Creates `canvas` and `canvas_item` (below), `link`, `annotation`, `blob`, `settings` |
| 2 to 6 | reference model, resolvers, status, import records, PDF pipeline | `reference`, `attachment`, `pdf_page_text` and the content-addressed blob store |
| 7 | `0007_highlight_cards.sql` | `highlight_card` (annotation id deliberately **not** a foreign key, so a card survives its annotation) |
| 8 | `0008_unified_search.sql` | `page_fts`, `note_fts`, saved searches. Canvases are not indexed |
| 9 | duplicates and merge | n/a |
| 10 | `0010_page_persistence.sql` | `page.order_key`, `page_yjs_snapshot`, `page_yjs_update`, `page_version`: the pattern for canvas card text |
| 11 | `0011_link_context.sql` | `link.label`, `link.context`, unique index |
| 12 | `0012_database_engine.sql` | `database`, `property`, `row_relation`, `rollup_cache`. Pluggable `RowSource` |
| 13 | `0013_builtin_references_database.sql` | per-workspace References database as a projection |
| 14 | `0014_workflow_databases.sql` | Projects, Tasks, inbox, daily notes, sample records |

**Next migration: 15.** The outline gives no number.

### What exists for the canvas today (`0001_initial_schema.sql` lines 267 to 299)

```text
canvas(id, workspace_id, name, description, viewport TEXT, created_at, updated_at, deleted_at, hlc)
canvas_item(id, workspace_id, canvas_id, item_type TEXT, reference_target_id TEXT,
            x REAL NOT NULL, y REAL NOT NULL, width REAL NOT NULL, height REAL NOT NULL,
            content TEXT, style TEXT, created_at, updated_at, deleted_at, hlc)
indexes: idx_canvas_workspace_id, idx_canvas_item_canvas_id
```

Rust: `models/canvas.rs` (`Canvas`, `CanvasItem`), exported to TypeScript in `tests/export_types.rs`. `link.target_type = 'canvas'` is already accepted and `db/links.rs:249` already reports a deleted canvas as a broken link. Nothing else reads or writes either table. `migration_tests.rs` lists both in the expected-tables check.

### What the outline needs that the schema lacks

| Need (outline item 1) | In schema today? |
|---|---|
| Item types: card, note, reference, highlight, image, database view, section, sticky, shape, text | `item_type` is free text. `docs/db-schema.md` documents a different set ("card, note, reference_card, connector") |
| Connectors with labels and arrow types | No table. `db-schema.md` lists "connector" as an item type, but `canvas_item.x/y/width/height` are `NOT NULL`, so a connector cannot be an item |
| Z-order | No column |
| Groups | No column |
| Nested canvases | No column or item type. `link` can point at a canvas but that is a text link |
| Yjs text per item | No table. `page_yjs_*` are keyed by `page_id` with a foreign key to `page` |
| A source link that survives deletion of the source | `reference_target_id` is a single untyped id. A highlight needs reference, attachment, annotation and page number; a page card needs a page id |
| Locked flag, section membership, collapse state | None |
| Row-level geometry with a clock for sync | `x, y, width, height` are `REAL` and every row has `hlc`. There is **no `field_hlc` table** in the repo (it appears only in `docs/02-tech-stack.md` and spike S5). Field-level merge is Phase 5 |

---

## 4. IPC commands

`apps/desktop/src-tauri/src/lib.rs` registers **173** commands in `generate_handler!`. Each has a typed wrapper in `apps/desktop/src/lib/ipc.ts` (4,117 lines) which also contains the **browser mock** that the Playwright suite runs against. Types are generated from Rust by `ts-rs` into `packages/core/src/generated/types.ts`.

Groups relevant to Phase 4 (names as registered):

- **Pages and Yjs**: `create_page`, `list_pages`, `get_page`, `update_page`, `delete_page`, `restore_page`, `save_page_yjs_update`, `get_page_yjs_doc`, `compact_page_yjs_updates`, `create_page_version`, `list_page_versions`, `get_page_version`, `restore_page_version`, `duplicate_page`.
- **References and library**: `create_item`, `get_item`, `list_items`, `update_item` and the bulk, collection and tag commands; `list_collections`; `list_tags`.
- **Annotations and cards**: `create_annotation`, `list_annotations`, `get_annotation`, `update_annotation`, `delete_annotation`, `list_all_annotations`, `create_card`, `list_cards`, `get_card`, `delete_card`.
- **Attachments**: `store_attachment`, `get_attachment_path`, `get_attachment_bytes`, `get_page_thumbnail`.
- **Links and graph**: `sync_page_links`, `get_backlinks`, `list_broken_links`, `scan_unlinked_mentions`, `get_graph_data` (whole workspace, no subset argument).
- **Databases**: `create_database`, `get_database`, `get_references_database`, `query_database_rows`, `create_view`, `update_view`, `list_views`, and the row, property, relation and rollup commands.
- **Trash**: `list_trash_contents`, `restore_reference`, `restore_row`, `purge_trash_item`, `get_trash_auto_purge_days`, `set_trash_auto_purge_days`. Trash handles pages, references and database rows only.

**Canvas commands: none** (a search for `canvas` in `commands/mod.rs` finds nothing). Phase 4 needs at least: canvas CRUD and restore; load all items and connectors of a canvas; batch item create, update (geometry, order, lock, group, parent) and soft delete; connector CRUD; card Yjs save, load and compact; source-status resolution; deep duplicate; nested-canvas cycle check; Trash for canvases and canvas items; and a collection-to-canvas builder.

Command pattern (checked in `commands/mod.rs`): an `async fn` taking `State<'_, Db>`, calling a function in `db/*.rs`, mapping errors with `UserSafeError`. Writes use `db.with_writer`, HLCs come from `generate_hlc("node0")`, ids from `generate_uuidv7()`.

---

## 5. UI state and components

### `packages/ui` (design system)

Primitives: `Avatar`, `Badge`, `Button`, `Checkbox`, `ContextMenu`, `Dialog`, `Divider`, `DropdownMenu`, `EmptyState`, `IconButton`, `Input`, `Kbd`, `Popover`, `RadioGroup`, `Resizable`, `ScrollArea`, `Select`, `Sheet`, `Skeleton`, `Switch`, `Tabs`, `Textarea`, `Toast`/`Toaster`, `Tooltip`. Composed: `BrandMark`, `Breadcrumbs`, `CommandPalette`, `PropertyRow`, `SidebarItem`. `tokens.css` has the block and highlight colour pairs (`--hl-<name>-bg`, `-text`, `-pdf`) in light and dark. `icons.ts` already maps `LayoutGrid` as the "Canvas object type" icon.

Not in `packages/ui`, so it will live in `apps/desktop` (the same as Phase 3's graph and board): a canvas toolbar, a minimap, a colour swatch picker (none exists; `CalloutBlock.tsx` has its own), a split-pane container. `Resizable` (`react-resizable-panels`) can host a split view.

### `apps/desktop/src`

- **Tabs** (`components/tabs/TabBar.tsx`): `TabData.type` is `page | library | reading-queue | pdf | highlights | duplicates | search | graph | inbox | database`. **No `canvas` type.** `TabData` already has `initialPage` and `initialAnnotationId`, and `App.tsx` already opens a PDF at a page and annotation (deep-link handler and `onOpenPdf`).
- **One active tab at a time.** There is no split view anywhere in `src` (a search for "split" finds only string splitting and unrelated words).
- **Sidebar** (`components/sidebar/`): page tree, favourites, daily notes calendar. No canvas list.
- **Reader** (`components/reader/`): `ReaderAnnotationSidebar.tsx` already makes each annotation `draggable` with the MIME `application/notebarn-highlight` and a payload of `annotationId, attachmentId, referenceId, pageNumber, text, comment, color, citationKey`. `HighlightOverlay.tsx` (highlights drawn on the page) is not a drag source.
- **Drop targets today**: `PageView.tsx`, the block editor (`QuoteBlock.tsx` exports `HIGHLIGHT_DRAG_MIME`) and `ItemDetailPanel.tsx`.
- **Library**: `CollectionsTree` and `ItemDetailPanel` use drag; the table rows, board cards and gallery cards are not reference drag sources.
- **Graph** (`components/graph/`): Canvas 2D force layout with a cached bitmap, 60.0 fps at 5,000 nodes (tracker 3.4-ACC-02). `GraphView` takes only `workspaceId`; it cannot show a subset. A reusable pattern for the minimap and connector layer.
- **Editor**: `useBlockEditor.ts` is bound to a page (loads and saves through the page Yjs commands). Card editing needs the same editor core with a different document store.
- **Entity directory** (`lib/entityDirectory.ts`): a live list of pages only. No canvas directory, so `WikiLinkNode.tsx` shows the stored title for `canvas` links (its own comment says "Canvases have no lookup yet").
- **Slash menu**: the Drawing block has the keyword "canvas". Same word, different feature: UI copy must keep "canvas" for the board only (design system copy rules).

### Accessibility and motion in what exists

`prefers-reduced-motion` is honoured in one TypeScript file (`editor/research/scrollToPos.ts`). A freeform canvas with virtualised DOM cards cannot be reached by Tab (cards that are not mounted are not focusable), so the keyboard model has to be designed, not inherited. AGENTS non-negotiable 5 applies.

---

## 6. Features built in earlier phases (what Phase 4 builds on)

- **Phase 1**: Tauri v2 shell, SQLite core with migrations and backups, CI matrix, spikes S1 to S5, ADRs 0001 to 0008.
- **Phase 2**: library, metadata resolvers, imports, PDF pipeline, pdf.js reader with W3C TextQuote highlights, unified search, browser connector, duplicate merge, `highlight_card` with missing-source handling.
- **Phase 3** (`v0.4.0-editor`, merged and tagged; 93 of 107 tracker items verified, 14 deferred): page persistence and version history, block editor and research blocks, backlinks and graph, database engine and six views, the Library as a built-in database, workflow databases, Quick Capture, Notion and Obsidian import, Trash with 30-day purge.
- **Phase 3 deferrals that touch Phase 4** (`docs/phase-3-tracker.md`): page open 412 to 449 ms against 300 ms (cause unknown); real-desktop hotkey, notification and window not run; **nothing run on macOS**; reader to editor drag verified with synthetic events only; Highlights and Notes built-in databases never built; undo is per page, not workspace-wide.
- **Phase 3 test method to reuse**: production-build performance specs (`database-perf.spec.ts`, `library-perf.spec.ts`: build to `dist-perf`, serve a preview, scripted sweep, report fps, p95 and worst frame); run Playwright with `--workers=1`.

---

## 7. Dependencies and licences

### Already present and useful for Phase 4

| Package | Version | Licence | Use in Phase 4 |
|---|---|---|---|
| `yjs`, `y-prosemirror` | 13.6.33, 1.3.7 | MIT | card text, per-card undo |
| `@tiptap/*` | 3.34.0 | MIT | card editor (reduced block set) |
| `@dnd-kit/*` | 6.3.1 / 10.0.0 / 3.2.2 | MIT | not required; canvas dragging uses pointer events |
| `pdf-lib` | ^1.17.1 | MIT | PDF export |
| `fflate` | 0.8.3 | MIT | not required |
| `katex` | 0.19.1 | MIT | rendering maths inside cards |
| `pdfjs-dist` | 6.5.438 | Apache-2.0 | reader |
| `@tanstack/react-virtual`, `react-table` | ^3.14.26, ^9.3.1 | MIT | selection as table (via the existing DatabaseView) |
| `@axe-core/playwright` | 4.14.0 | MPL-2.0, dev only | canvas accessibility scan |
| Rust: `rusqlite` 0.43.0, `ts-rs` 12.0.1, `sha2`, `image` 0.25.10 (png only), `zip` | | MIT / Apache-2.0 | storage, types, blobs |

### To add in Phase 4

| Package | Version | Licence | Maintenance (checked 2026-11-21 with `npm view`) | Why |
|---|---|---|---|---|
| `rbush` | 4.0.1 | MIT | latest tag 4.0.1, last modified 2024-08-21; small, stable library with no recent churn | the spatial index chosen in S1 (needed for visibility, hit testing, snapping, lasso, minimap) |
| `quickselect` (installed by `rbush`) | ^3.0.0 | ISC | stable | transitive |
| `@types/rbush` | 4.0.0 | MIT | stable | types, dev only |

No other dependency is planned. Two **conditional** ones need the founder's approval before use, and the prompts say so: `@pdf-lib/fontkit` (only if PDF export embeds a font for vector text, proposal P-5) and `tauri-plugin-dialog` (only if downloading a file through a link does not work in the real app, risk R-7).

**Do not add**: `tldraw`, `@xyflow/react`, or an HTML-to-image library. The plan draws the scene with our own renderer, which keeps fonts local, avoids a new dependency and works under the app's strict CSP.

### Licence note for the legal track

`tldraw` is in `pnpm-lock.yaml` and `node_modules` because of `spikes/canvas-5000`. It is not in any shipped package. The open-source licence audit on the roadmap (Legal track) should list it as spike-only or the spike package should be dropped from the workspace.

---

## 8. CI workflows

- `.github/workflows/ci.yml`: on pull request and push to `main` (docs, Markdown and `prompts/` paths ignored): formatting, lint, typecheck, core unit tests, Rust fmt and clippy. **The Playwright suite, `cargo test` and the Windows Rust job run only when started by hand** (Actions minutes; `docs/ci-and-launch.md`).
- `.github/workflows/desktop-build.yml`: Windows and macOS installers, manual only.
- `.github/workflows/release.yml`: on `v*` tags; builds unsigned installers when no signing secrets exist.
- Dependabot runs monthly.
- A pull request that only adds this audit, the prompts and the tracker touches paths CI ignores, so **CI does not run for this branch**.
- Local gate: `pnpm verify`. At the Phase 3 wrap-up it started 8 Playwright workers and passed 12 of 164 tests; use `pnpm --filter desktop exec playwright test --workers=1` (164 of 164 in 5.3 min). After a run, discard regenerated `docs/screenshots` and review `packages/core/src/generated/types.ts` (see risk R-9).
- The app version is still `0.1.0` in `tauri.conf.json`, `Cargo.toml` and the `package.json` files. `docs/ci-and-launch.md` says to bump it before tagging.

---

## 9. Open TODOs and known defects

- No `TODO` or `FIXME` in `apps/` or `packages/` (searched `.ts`, `.tsx`, `.rs`, `.sql`).
- **Seen, not fixed (out of scope for this branch):**
  - `db/settings.rs` reads and writes a table called `setting`; migration 1 creates `settings`. Still present on `main`. Resolver settings are probably broken.
  - `'default-ws'` appears as a literal fallback workspace id in 41 places in `apps/desktop/src` (for example `PageView.tsx` passes it to `create_card`). Canvas code must use the active workspace.
  - `tools/seed.ts` tracks migrations in its own `_sqlx_migrations` table; the app uses `schema_migrations`. Do not extend it blindly for a 5,000-item canvas seed.
  - `docs/04-roadmap.md` says `v0.4.0-editor` is "set after merge"; the tag now exists on the remote (`git ls-remote --tags`). The roadmap status board and `START-HERE.md` still show Phase 4 "waits for the Phase 3 gate decision".
  - `docs/05-git-workflow.md` lists commit scopes without `search`, `prompts` and `spikes`; `commitlint.config.mjs` allows them. `docs/spikes/canvas-5000.md` section 8 says to run the macOS check "before Phase 2 canvas finalization" (a typo for Phase 4).
  - `docs/02-tech-stack.md` lists `field_hlc` as part of the data model; no such table exists in the repo. `packages/sync` is an empty stub. Phase 5 must build both.
  - `tldraw` and `@xyflow/react` remain in the lockfile through the spike (section 7).

---

## 10. Contradictions and missing assumptions, per outline item

Source: `prompts/04-phases-4-to-10.md`, "Phase 4 — Canvas". IDs below (C-n.m) are used in the prompts and the tracker.

### Whole-phase

- **C-0.1 Stop condition.** The Phase 3 gate is not evaluated (`docs/gate-phase3.md`). The roadmap status board says Phase 4 "waits for the Phase 3 gate decision" and the retro says it "should not start until the founder has decided".
- **C-0.2 Duration.** Outline: 4 to 6 weeks. Roadmap (re-estimated after Phase 3): 2 to 3 weeks, including a "short Stage 0".
- **C-0.3 Stage 0.** The roadmap and retro want a Stage 0 (find the page-open cause, add the canvas IPC, run one real drag). The requested structure here is Stages A to C only. The canvas IPC is built inside 4.1; the page-open investigation and the real-drag check are proposal P-1.
- **C-0.4 Exit and tag.** The pack says "At the end of each phase run the exit check and tag" and the outline says "Tag: `v0.5.0-canvas`". The outline has no wrap-up item, so prompt 4.9 (not an outline item) holds the exit check, docs, version bump and the founder-run tag. The version must be bumped from `0.1.0` first (`docs/ci-and-launch.md`).
- **C-0.5 Accessibility and copy.** The outline has no accessibility or i18n requirement. AGENTS non-negotiable 5 and `docs/03-design-system.md` apply to every prompt (keyboard path for everything, 4.5:1 text, visible focus, `prefers-reduced-motion`, sentence-case copy through `t()`, the word "canvas" and "card").

### Item 1: Canvas data model

- **C-1.1** `canvas` and `canvas_item` **already exist** (migration 1). The prompt must alter them in migration **15**, not create them.
- **C-1.2** Item type names: outline (card, note, reference, highlight, image, database view, section, sticky, shape, text) versus `db-schema.md` (card, note, reference_card, connector). Use the outline's names; `reference_card` becomes `reference`; a nested canvas is an extra type `canvas`.
- **C-1.3** Connectors cannot be `canvas_item` rows (`x, y, width, height NOT NULL`) although `db-schema.md` lists "connector" as an item type. They need `canvas_connector`.
- **C-1.4** `reference_target_id` is untyped and reference-specific. It is renamed `source_id` with a new `source_type`, and a `source_snapshot` keeps the card readable when the source is gone.
- **C-1.5** "Yjs for item text content" has no storage. `page_yjs_*` cannot be reused (foreign key to `page`). New `canvas_item_yjs_snapshot` and `canvas_item_yjs_update`. Rust cannot read Yjs (Phase 3 retro), so a plain-text preview column is kept by the webview for unmounted cards, search and export.
- **C-1.6** "Row-level fields for geometry": rows already carry `hlc`. There is no `field_hlc` table and none is created in Phase 4.
- **C-1.7** "Nested canvases": no representation. A `canvas` item pointing at another canvas, with cycle prevention like the page tree (`test_page_reparenting_cycle_prevention`).
- **C-1.8** "Groups" and "z-order": no columns. `group_id` and a fractional `order_key` (the app already has `FractionalIndex` in Rust and TypeScript; pages use it).
- **C-1.9** The outline never says what **card** and **note** mean. The prompts define `card` as a canvas-native rich-text card (own Yjs text) and `note` as a card linked to a page (proposal P-6).
- **C-1.10** Canvases are not in Trash, so a deleted canvas or canvas item would vanish. Non-negotiable 2 requires confirmation before deleting user data. Trash support is added in 4.1 (canvases) and 4.3 (items).
- **C-1.11** `[[` cannot link canvases until there is a lookup (Phase 3 tracker 3.4-REQ-01). It falls out of the canvas IPC and is done in 4.1.

### Item 2: Rendering engine

- **C-2.1** "Connectors on canvas/WebGL": corrected to HTML5 2D canvas (ADR 0003; Phase 3's graph also chose Canvas 2D and met 60 fps).
- **C-2.2** The budget is "60 fps at 5,000 cards". The spike's evidence is an **average of 113 fps on a 165 Hz display** with a **1 % low of 17 fps**. On a 60 Hz display an average cannot show headroom. The prompts keep the budget as written (average of at least 60 fps) and require the same run to report p95 and 1 % low, as Phase 3's performance specs do. A stricter rule is P-3.
- **C-2.3** "On both OSes": no Mac has been used (`tools/phase3-exit-check.md`: "No macOS run"). The S1 macOS checklist has never been run. Founder prerequisite F-3.
- **C-2.4** "Minimap, zoom to fit, snap and align guides": not in the spike. They must read the `rbush` index, not the DOM.
- **C-2.5** "DOM cards virtualised": unmounted cards cannot take keyboard focus. A keyboard model (neighbour navigation by spatial query, an items outline for screen readers) is added (C-0.5).
- **C-2.6** Card images: Phase 3 stores page images inside the Yjs document (up to 5 MB each; the retro flags this). Canvas images use the content-addressed blob store. The Tauri CSP is `img-src 'self' data: asset:`: **`blob:` is not allowed**, so images must be shown the way existing covers and thumbnails are, and the CSP must not be loosened.
- **C-2.7** Card editing at scale: Tiptap cannot be mounted on 5,000 cards. Only the card being edited mounts an editor; the rest render a static preview from the plain-text column. `useBlockEditor` needs a document-store abstraction.
- **C-2.8** Level of detail when zoomed far out is not in the outline; the spike mounted about 120 cards at 0.25x. A low-detail card render is added as an implementation requirement (P-9).

### Item 3: Interactions

- **C-3.1** Undo/redo across geometry and text: there is no existing mechanism to extend (per-page `Y.UndoManager`, database cell undo only). The outline names this a risk; the Phase 3 retro says to decide the scope and **write the undo test first**. The prompts do that (P-4).
- **C-3.2** No item says how items are **created**. Added: toolbar, double-click, paste and file picker for images.
- **C-3.3** "Lasso" and "multi-select": both a rectangle marquee and a freehand lasso are built.
- **C-3.4** "Auto-align": undefined. Built as align (6 edges and centres) and distribute (2 axes); noted as an interpretation.
- **C-3.5** Dragging inside the canvas must use pointer events, not HTML5 drag and drop (see C-4.2).
- **C-3.6** A connector needs both ends in the schema. Dropping a connector on empty space cancels it. A keyboard path to connect two items is required (not only dragging from the edge).
- **C-3.7** Delete: soft delete with an Undo toast and a Trash entry, so a mistaken delete is recoverable after the undo stack is gone.

### Item 4: Sources into canvas

- **C-4.1** **No place to drop.** One tab shows at a time and there is no split view, so a highlight in the reader cannot be dragged onto a canvas. Required: a minimal "open beside" two-pane view (the design system already promises "Split view opens a second page side by side") **and** a keyboard-accessible "Add to canvas" action as the non-drag path (P-2).
- **C-4.2** `tauri.conf.json` leaves `dragDropEnabled` at its default (true). The pinned Tauri documentation says that on Windows it must be disabled for HTML5 drag and drop in the frontend. The app has no use of Tauri file-drop events (no matches for `dragDrop` in `src` or `src-tauri/src`), and imports use `<input type="file">`, so disabling it is safe. The first commit of 4.4 sets it and a real-app drag is a founder-run check. **Not verified: whether Phase 3's existing drags work in the real Windows app.**
- **C-4.3** "Drag a highlight from the reader": the page-level highlight overlay is not draggable; only the sidebar entries are. A drag grip is added to the overlay.
- **C-4.4** "Drag a reference from the library": library rows, board cards and gallery cards are not drag sources. A new MIME for references and one for pages is added; `PageTreeItem` already uses HTML5 drag for reordering and must not conflict.
- **C-4.5** "Linked card": the outline does not say what a highlight card links to. The prompts link to the **annotation** (`source_type = 'annotation'`, snapshot of quote, colour, page, reference, attachment) rather than creating a `highlight_card` per drop, so the Highlights views and the graph are not polluted. Missing-source rules follow `db/cards.rs` (`LEFT JOIN annotation ... deleted_at IS NULL`).
- **C-4.6** "Deleting a source marks cards 'source missing'": the existing `is_source_missing` on `highlight_card` only covers a missing annotation. For the canvas, status is computed on read for every source type and has three states: ok, in Trash (restorable), missing. A purge hard-deletes annotations through the attachment cascade, which is exactly the case the snapshot must cover.
- **C-4.7** "Add all highlights from this paper" must be idempotent (a second run adds only what is not already on the canvas) and one transaction.
- **C-4.8** "Open the PDF at the exact page": the mechanism exists (`TabData.initialPage`, `initialAnnotationId`). In a two-pane layout it opens in the other pane.
- **C-4.9** Synthetic drag events were all Phase 3 ever ran. The acceptance "in one action" needs one real mouse drag in the running desktop app on each OS, recorded as evidence.

### Item 5: Sections and auto-layout

- **C-5.1** Section membership is not defined. Explicit `parent_item_id`, set by drop using the spatial index.
- **C-5.2** "Auto-layout suggestions (clustering by tags/links)": tags live on references (`reference_tag`), links in `link`; neither is on canvas items. A signals query per canvas is needed. Suggestions must explain why and move nothing until accepted (non-negotiable 6). No AI and no network.
- **C-5.3** "Mind map" needs connectors to define a tree. Behaviour when there are none must be stated (it reports that nothing is connected and changes nothing).

### Item 6: Multiple views

- **C-6.1** "Open any selection as table": items are not `row` rows. The database engine has a pluggable `RowSource` (the References database uses one). A read-only canvas-items projection is needed. The Highlights built-in database from the Phase 3 outline was never built (tracker 3.9-ACC-01); this prompt does not replace it (P-10).
- **C-6.2** "Open as graph": `GraphView` and `get_graph_data` cannot take a subset and have no node kind for canvas items. A scoped data path is needed.
- **C-6.3** "Canvas from collection": no existing function; follows the literature-review builder pattern (`db/literature_review.rs`, one transaction). It places references as they are; it never copies reference data.

### Item 7: Export

- **C-7.1** Cards are DOM, and no HTML-to-image library is allowed. The scene is drawn by our own renderer into three outputs (2D canvas for PNG, an SVG string, `pdf-lib` for PDF).
- **C-7.2** PDF: `pdf-lib` is present. Vector text with non-Latin characters needs an embedded font (`@pdf-lib/fontkit`, new dependency). A raster-in-PDF baseline needs nothing new. Choice is P-5.
- **C-7.3** Browser canvas size limits mean a large canvas cannot always be one PNG at 2x. The dialog must say when it lowers the scale or tiles. Maths in cards is exported as LaTeX source in PNG, SVG and PDF; this limit must be written in the dialog.
- **C-7.4** Saving a file: the app's exports use a Blob link with the `download` attribute. This was tested in a browser only. **Not verified in the real app on either OS.** If it fails, ask the founder before adding `tauri-plugin-dialog` (risk R-7).
- **C-7.5** "Markdown outline": sections become headings, cards become list items in reading order (top to bottom, then left to right), text converted by the existing Markdown converter in `packages/core/src/doc-export.ts`.

### Item 8: Presentation mode

- **C-8.1** The outline says "optional if time". It stays optional. 4.8 is built only after 4.1 to 4.7 are verified; otherwise the tracker marks it **Not started (optional)** with the founder's agreement.

---

## 11. Risks and founder-only prerequisites by stage

| Stage | Prompts | Founder-only prerequisites | Key risks and mitigations |
|---|---|---|---|
| **Before A** | n/a | **F-1** Phase 3 gate decision written in `docs/gate-phase3.md` (or an explicit "start anyway"). **F-2** Decide P-1 (Stage 0): who finds the page-open cause. **F-3** Access to a Mac for the S1 checklist, the benchmark and a real drag. **F-4** Confirm the open decisions P-3, P-4, P-6, P-7, P-8. | **R-1** Every performance number so far is from Windows. Run the S1 macOS checklist before Stage A is finalised so a WebKit surprise costs days. |
| **A** | 4.1, 4.2 | A Mac (F-3). A 5,000-card benchmark dataset is generated by code, so no data is needed. | **R-2** Meeting 60 fps with real cards (rich text, chips) rather than the spike's plain cards: static previews for unfocused cards, a low-detail render when zoomed out, editor mounted only on the edited card. **R-3** Page-open regression: page cards and card text inherit it. **R-4** Images: the CSP forbids `blob:`; page images are 5 MB inside Yjs. Use the blob store and the existing display path. **R-5** Migration 15 alters a table Phase 1 created: test upgrade from 14 with seeded rows and a backup. |
| **B** | 4.3, 4.4 | A real mouse drag from the reader onto a canvas on Windows **and** macOS, recorded (F-5). Decision on split view versus another approach (P-2). | **R-6** `dragDropEnabled` and the missing split view: the headline acceptance cannot pass without both. **R-8** Undo across geometry and text: decide scope first, write tests first. **R-10** A mixed state after undo if a write fails: every undo step is a real write; show an inline recoverable error. |
| **C** | 4.5 to 4.9 | Decision on PDF export approach (P-5). Someone to try the exports on a Mac. The founder says "tag it" after merge. | **R-7** Saving files from the webview may not work: the app's exports use a Blob link with the `download` attribute and have only run in a browser (not verified in the real app on either OS). **R-11** Canvas size limits when rendering PNG. **R-12** Clustering quality: suggestions are heuristics; show reasons, never claim correctness. **R-9** Generated types churn: running checks rewrote about 1,980 lines of `generated/types.ts` in Phase 3; commit only hunks for new canvas types. |

**Founder-only list (accounts, keys, certificates, legal, test data):** no new account, key or certificate is needed for Phase 4. The prerequisites are decisions (F-1, F-2, F-4), a Mac (F-3), real-desktop runs (F-5), and the roadmap's parallel tracks that must start now so Phase 5 is not delayed (legal start, Razorpay and GST, Apple and Windows signing certificates, a Cloudflare cost check). The roadmap says to start those during Phase 4; `docs/gate-phase3.md` still says "founder to fill in" for legal.

---

## 12. Proposed changes for founder decision

None of these is applied. The prompts implement the default shown; each is flagged where it appears.

| ID | Proposal | Why | Default in the prompts |
|---|---|---|---|
| **P-1** | Add a short **Stage 0** before A: find the page-open cause (412 to 449 ms against 300 ms), run one real drag in the packaged app on Windows, confirm the S1 macOS checklist. | The roadmap and retro ask for it. Cards from pages inherit page-open cost, and the headline acceptance is a real drag. The requested structure has only A to C. | Not included as prompts. 4.1 builds the canvas IPC. 4.4 starts with the `dragDropEnabled` commit and a real-drag check. |
| **P-2** | Add a minimal **open beside** two-pane view and a keyboard "Add to canvas" action. | Without a second pane the reader-to-canvas drag cannot happen; the design system already promises split view. | Included in 4.4. |
| **P-3** | Make the budget stricter: average of at least 60 fps **and** p95 frame time of at most 20 ms. | The spike's 1 % low was 17 fps. Phase 3 reported p95 for its 60 fps results. | Average of at least 60 fps is the gate (as written); p95, 1 % low and worst frame are reported and, if they miss, the tracker says so. |
| **P-4** | Undo scope: per canvas, per session, not saved across restarts; geometry and structure on one command stack, card text on a per-card Yjs undo; Ctrl/Cmd+Z goes to whichever has focus. | Matches page undo; the retro asks for the scope to be decided first. A single merged stack would need text edits as commands. | Included in 4.3. |
| **P-5** | PDF export approach: (a) one page per canvas with a high-resolution image (no new dependency; text not selectable) or (b) vector shapes and text with an embedded font (`@pdf-lib/fontkit`, MIT, new dependency; better output; font coverage work). | The outline only says "PDF". | (a), with the limit stated in the dialog. Ask before (b). |
| **P-6** | Define `card` as a canvas-native rich-text card with its own Yjs text and `note` as a card linked to a page. | The outline lists both without defining them. | As proposed. |
| **P-7** | One Yjs document per text card, loaded on demand, plus a `text_preview` column; not one document per canvas. | A single document would load all 5,000 cards' text to open a canvas. | As proposed. |
| **P-8** | New budget: opening a 5,000-item canvas (load and index build) under 300 ms in the Rust and UI measurements. | None exists; 300 ms mirrors the page-open budget. | Measured and reported; a miss is recorded, not hidden. |
| **P-9** | Low-detail card rendering when zoomed out, and read-only previews for database-view items (live rows, "Open" for the full view). | Needed to hold the budget; the outline does not mention either. | Included in 4.2. |
| **P-10** | Decide whether the Highlights and Notes built-in databases (Phase 3 deferral) are still wanted. Selection-as-table in 4.6 does not replace them. | Left open since the Phase 3 wrap-up. | Not built in Phase 4. |
| **P-11** | Canvas backlinks (canvas items writing `link` rows so a paper shows "appears on canvas X") and canvas nodes in the workspace graph. | `link.source_type = 'canvas'` is already documented. Useful but not in the outline. | Not built. |
| **P-12** | Keep the 5 MB per-image limit for canvas images, for parity with pages. | No limit is stated. | 5 MB with a clear message. |

Nothing in the outline was weakened: every outline requirement and all four acceptance criteria appear in the prompts and the tracker. Three additions are needed to make them achievable and are flagged above (the open-beside view, creation tools and the keyboard model); the Stage 0 items are left to P-1.
