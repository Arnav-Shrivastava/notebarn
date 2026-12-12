# Phase 4 — Canvas (coding-agent prompts)

**Goal:** a Heptabase-style thinking surface on the same data: an infinite canvas of cards, highlights, references, pages, sections and connectors, backed by SQLite and Yjs, that holds 60 fps at 5,000 cards and never loses a card because its source went away.

**Source:** the "Phase 4 — Canvas" section of `prompts/04-phases-4-to-10.md`, reconciled with the code on 2026-11-21. Every contradiction found is listed in `docs/phase-4-audit.md` (IDs `C-n.m`); every requirement and acceptance criterion is tracked in `docs/phase-4-tracker.md` (IDs `4.N-REQ-nn`, `4.N-ACC-nn`). Requirements below are numbered **R1, R2, ...** and acceptance criteria **A1, A2, ...** in the same order as the tracker rows.

**Before you start**

- Phase 3 is merged and tagged `v0.4.0-editor`. **Stop and tell the founder if `docs/gate-phase3.md` still says "not yet evaluated" with no decision** (audit C-0.1). The founder may answer "start anyway"; record that answer in the pull request.
- Canvas approach: **Approach B** from spike S1 and ADR 0003 (custom transform viewport, `rbush` spatial index, DOM cards mounted only when visible, connectors on one 2D `<canvas>`). `tldraw` and `@xyflow/react` are rejected. Do not import code from `spikes/canvas-5000`; read it for the method only.
- Decisions the founder may still change (audit section 12): P-2 open-beside view, P-3 stricter fps rule, P-4 undo scope, P-5 PDF export approach, P-6 card and note meaning, P-7 one Yjs document per card, P-8 open-canvas budget, P-9 low-detail cards, P-12 image limit. Each prompt says which default it implements. If the founder changed one, apply the change and note it in the tracker.

**Conventions for every prompt**

- Start: `git switch main && git pull --ff-only && git switch -c <branch>`. Branch names are `phase-4/<topic>`.
- Read `AGENTS.md`, `docs/02-tech-stack.md`, `docs/03-design-system.md`, `docs/spikes/SUMMARY.md`, `docs/spikes/canvas-5000.md`, `docs/decisions/0003-canvas-custom-virtualized.md`, `docs/phase-4-audit.md` and `docs/phase-4-tracker.md`.
- Finish: small Conventional Commits, `git push -u origin <branch>` (if plain `git push` fails with an SSL error, use `git -c http.sslBackend=schannel push -u origin <branch>` and confirm with `gh`), print the PR link, **do not merge**. Never force-push.
- **Refresh rule:** before running each prompt, ask the agent: "Read the current repo and tell me whether this prompt still matches the code. List corrections before you start." Apply corrections, then run.
- **Plan first** for any prompt that touches more than 2 files (AGENTS process rule 1): write a short plan in the pull request description, then implement.
- **Tracker discipline (Phase 3 lesson):** update `docs/phase-4-tracker.md` in the same pull request. A row may say **Verified** only if the evidence column names a test that exists and passes, or a dated manual record with who ran it and on which OS. "Built" is not "Verified". Undo silently did nothing for four Phase 3 stages while its row said Verified.
- Commit scopes allowed by `commitlint.config.mjs`: `canvas`, `db`, `desktop`, `core`, `ui`, `editor`, `reader`, `library`, `search`, `docs`, `deps`, `ci`. Do not invent others (`graph`, `views`, `export` are not allowed).
- Performance budgets (`docs/02-tech-stack.md`): canvas 60 fps pan/zoom at 5,000 cards. Report measurements the way Phase 3's performance specs do: production build, scripted path, average fps, p95 frame, worst frame.
- Local-first and no data loss: every mutation applies locally first with an HLC; no network; no telemetry; no `blob:` or remote image sources (the Tauri CSP is `img-src 'self' data: asset:`; do not loosen it). Back up before migrations (the runner does this). Never delete user data without confirmation; deleting is a soft delete that lands in Trash.
- Accessibility floor (AGENTS 5, `docs/03-design-system.md`): everything has a keyboard path, visible 2 px focus ring, 4.5:1 text, 3:1 UI boundaries, minimum 28 px hit targets in screen space, `prefers-reduced-motion` respected, semantic roles and labels, no meaning by colour alone. UI copy is sentence case, goes through the message catalog (`t()`), and uses the words "canvas", "card", "highlight", "page", "library" consistently.
- Run the browser tests with one worker: `pnpm --filter desktop exec playwright test --workers=1`. Running checks rewrites `docs/screenshots/*` and `packages/core/src/generated/types.ts`: discard the screenshots; in `generated/types.ts` keep only the hunks for types you changed.
- Real-app runs use a throwaway library: set `NOTEBARN_DATA_DIR` to an empty folder first.
- Dependencies: state why, licence, maintenance status, and pin the version. Phase 4 adds only `rbush`, `quickselect` (transitive) and `@types/rbush`.

---

# Stage A — Canvas data model and rendering engine

Items 1 and 2 of the outline. Stage A ends with a canvas that opens, shows 5,000 cards at the budget, and reloads exactly. Nothing here depends on the reader.

## Prompt 4.1 — Canvas data model and persistence

Branch: `phase-4/canvas-model`

```text
GOAL
Turn the two bare Phase 1 tables into a complete, tested canvas model with IPC, Trash support and a minimal shell, so later prompts only render and edit it.

CONTEXT FROM THE AUDIT
- `canvas` and `canvas_item` already exist (migration 1) and nothing reads them. The next migration is 15, not 1. Alter, do not create. (C-1.1)
- There is no connector table, z-order, group, source link, card text storage, locked flag or nesting. There is no `field_hlc` table and none is created here. (C-1.3 to C-1.8)
- Rust cannot read Yjs documents (Phase 3 retro). Anything Rust must show without the webview (previews, export, search later) needs a plain-text column kept by the webview.

REQUIREMENTS
R1  Migration 15 (`apps/desktop/src-tauri/migrations/0015_canvas_model.sql`), registered in `src/migrations/mod.rs`. Idempotent where SQLite allows. The runner's automatic backup applies. Update `migration_tests.rs` (expected version and tables) and add a v14 to v15 test in the style of `test_v11_to_v12_migration_with_backup_and_data_preservation`: seed legacy `canvas` and `canvas_item` rows, upgrade, assert backup taken and every legacy value kept.
R2  `canvas`: keep `viewport` (JSON `{x, y, zoom}`, the saved pan and zoom). Add `icon TEXT`, `order_key TEXT NOT NULL DEFAULT 'a0'` (fractional index, sidebar order) and `settings TEXT NOT NULL DEFAULT '{}'` (JSON: snap, grid, minimap, dismissed layout suggestions, presentation order).
R3  `canvas_item`: rename `reference_target_id` to `source_id` (SQLite `RENAME COLUMN`) and add `source_type TEXT` (`reference | annotation | page | database | canvas | blob`), `source_snapshot TEXT` (JSON: title, quote, authors, year, citation key, page number, colour, reference id, attachment id, as relevant, so a card stays readable when its source is gone), `order_key TEXT NOT NULL DEFAULT 'a0'` (z-order, deterministic `(order_key, id)` tie-break), `parent_item_id TEXT` (section membership), `group_id TEXT`, `is_locked INTEGER NOT NULL DEFAULT 0`, `text_preview TEXT` (plain text kept by the webview, capped, for unmounted cards). No foreign key from `source_id`: a source must never cascade into a card. Add indexes on `(canvas_id, deleted_at)`, `parent_item_id`, `group_id`, `(source_type, source_id)`. Legacy rows keep their data; a legacy `reference_card` becomes `reference` and its old target becomes `source_id` with `source_type = 'reference'`.
R4  `item_type` is validated in Rust (a SQLite `ALTER` cannot add a CHECK): `card`, `note`, `reference`, `highlight`, `image`, `database_view`, `section`, `sticky`, `shape`, `text`, `canvas`. Definitions (founder decision P-6): `card` is a canvas-native rich-text card with its own Yjs text; `note` is a card linked to a Notebarn page; `highlight` links to an annotation; `reference` to a reference; `image` to a content-addressed blob; `database_view` to a database and view; `canvas` is a nested canvas. `style` is JSON validated per type (colour token name from the nine `--hl-*` colours, section collapsed flag and layout, shape kind `rectangle | rounded | ellipse | diamond`, sticky colour, text size). Unknown types and bad style are refused with a clear message.
R5  New table `canvas_connector(id, workspace_id, canvas_id, from_item_id, to_item_id, from_side, to_side, route, label, arrow_start, arrow_end, line_style, color, created_at, updated_at, deleted_at, hlc)`. Sides: `auto | top | right | bottom | left`. Routes: `curve | straight | elbow`. Arrows: `none | arrow | dot`. Line style: `solid | dashed`. Both endpoints are required (C-3.6). Endpoint columns are not cascading foreign keys; a connector whose item is soft-deleted is hidden, and returns when the item is restored. Indexes on canvas, from and to.
R6  New tables `canvas_item_yjs_snapshot(id, workspace_id, item_id, doc_binary, state_vector, created_at, hlc)` and `canvas_item_yjs_update(id, workspace_id, item_id, update_binary, created_at, hlc)`, mirroring `page_yjs_*` from migration 10 with `item_id` referencing `canvas_item(id) ON DELETE CASCADE` (hard cascade only happens on a purge from Trash). One Yjs document per text card, loaded on demand (founder decision P-7).
R7  Rust models in `models/canvas.rs` (extend `Canvas`, `CanvasItem`; add `CanvasConnector`, inputs, `SourceStatus`), exported with `ts-rs` in `tests/export_types.rs`; TypeScript guards and pure helpers in `packages/core` (item and style validation, source-snapshot types). No new validation library.
R8  Row-level writes only. Geometry, `order_key`, lock, group and parent changes go through one batch command that updates many rows in a single transaction and gives each row a new HLC (`generate_hlc("node0")`, as the other modules do). Use the existing `FractionalIndex` (Rust and `packages/core`) for `order_key`.
R9  Source status is computed on read for every item with a source, never stored, and has three states: `ok`, `in_trash` (restorable), `missing` (hard-deleted or never existed). Rules per type: `reference` (live row, `deleted_at IS NULL`), `annotation` (the same join `db/cards.rs` uses: `LEFT JOIN annotation ... deleted_at IS NULL`), `page`, `database`, `canvas`, `blob`. Deleting, trashing or purging a source never changes or removes a canvas item. The snapshot is refreshed (batched, not per frame) when the source is `ok` and its title or quote changed. Restoring from Trash makes the status `ok` again with no write to the canvas.
R10 Nested canvases: a `canvas` item points at another canvas. Refuse a placement that would create a cycle (a canvas inside itself, or A in B in A) with a recursive query, as the page tree does. Deleting a nested canvas leaves the item with status `in_trash` or `missing`.
R11 IPC commands (Rust, `lib.rs` registration, typed wrappers and **browser mock** in `ipc.ts`, as every command has): `create_canvas`, `list_canvases`, `get_canvas`, `update_canvas`, `delete_canvas` (soft), `restore_canvas`, `duplicate_canvas` (deep: items, connectors, card text, remapped ids), `list_canvas_contents` (all items and connectors of one canvas in one call), `create_canvas_items`, `update_canvas_items` (batch), `delete_canvas_items` (soft, batch), `restore_canvas_items`, `create_canvas_connectors`, `update_canvas_connectors`, `delete_canvas_connectors`, `save_canvas_item_yjs_update`, `get_canvas_item_yjs_doc`, `compact_canvas_item_yjs_updates` (same compaction rules as pages: on unload and after 30 s idle), `resolve_canvas_item_sources` (batch status and fresh snapshot data), `check_canvas_placement` (cycle check). Use the active workspace id, never the `'default-ws'` literal.
R12 Trash: canvases appear in the Trash dialog (restore, delete for good with confirmation, the existing 30-day auto-purge with a backup first). A purge hard-deletes the canvas, its items, connectors and card text in one transaction and touches nothing it references. A canvas deleted with items inside restores with its items.
R13 Minimal shell in `apps/desktop`: a "Canvases" section in the sidebar (create, rename, delete, reorder by fractional order key, favourites not required), a new `canvas` tab type (`TabData.canvasId`, tab icon from `packages/ui` `icons.ts` `LayoutGrid`), command palette entries ("New canvas", "Open canvas"), a designed empty state ("This canvas is empty. Add a card to start."), and a loading skeleton. The viewport itself is 4.2.
R14 Wikilinks (finishes Phase 3 tracker 3.4-REQ-01): `[[` offers canvases; add a canvas directory next to `entityDirectory.ts` so a canvas link shows the live title; renaming and deleting a canvas keeps links healthy (a deleted canvas shows the existing tombstone and repair card). `db/links.rs` already resolves `canvas` targets.
R15 Exact persistence: positions and sizes are stored as written (`REAL`), `viewport` is saved on idle and on tab close, and reopening restores the same items, order, groups, connectors, card text and viewport.
R16 Docs: new `docs/canvas-model.md` (item types, style JSON, source statuses, connector fields, snapshot fields, Yjs storage, Trash behaviour) and update the CANVAS and CANVAS_ITEM entries and the item-type list in `docs/db-schema.md`.
R17 Tests: `tests/canvas_model_tests.rs` (create, batch update, soft delete and restore, connector hiding and return, nested cycle refusal, each source status per type including purge, deep duplicate, Yjs round-trip and compaction, reload equality), the migration test from R1, `tests/canvas_benchmarks.rs` (release builds assert; debug builds assert a looser bound as `database_benchmarks.rs` does) seeding 5,000 items and 3,500 connectors, vitest for the core helpers, a browser-mock drift test (like the References fields test) that fails if the mock and Rust item types or style rules differ, and Playwright for the shell, `[[` and Trash.

COMMITS
- `feat(db): add canvas model migration with connectors and card text tables`
- `feat(canvas): add canvas, item and connector storage with batch updates`
- `feat(canvas): add source status resolution and nested canvas rules`
- `feat(canvas): add card text persistence and canvas commands with browser mock`
- `feat(canvas): add canvases to trash with restore and purge`
- `feat(desktop): add canvases to the sidebar, tabs and wikilink picker`
- `test(canvas): add model, migration, source status and reload tests`
- `docs(canvas): document the canvas data model`

ACCEPTANCE
A1  Reload restores the exact layout: create items with fractional positions, sizes, order keys, groups, connectors and card text, close the database, reopen: every stored value is identical, including the viewport (Rust test, plus a Playwright reload). A real process kill is a founder-run check recorded in the tracker; no test claims it.   [outline acceptance: "reload restores exact layout"]
A2  Deleting a source marks cards "source missing" and never deletes them: for each source type, soft delete gives `in_trash`, purge gives `missing`, restore gives `ok`, and in every case the canvas item row is unchanged and still returned.   [outline acceptance: "deleting a source marks cards 'source missing', never deletes them"]
A3  Migration 15 upgrades a database from version 14 with a backup and no data change.
A4  Cycles are refused: a canvas in itself, and A in B in A.
A5  Opening a 5,000-item, 3,500-connector canvas (load and index input) is measured in a release build and reported; the target is under 300 ms (founder decision P-8). A miss is recorded in the tracker, not hidden.
A6  Nothing is deleted without a way back: item and canvas deletes are soft; a purge happens only from Trash after confirmation, with a backup first.
```

### Pause and verify (Prompt 4.1)
- [ ] `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml --test migration_tests` (version 15 applies on top of 14 with a backup).
- [ ] `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml --test canvas_model_tests` and, in release, `cargo test --release --manifest-path apps/desktop/src-tauri/Cargo.toml --test canvas_benchmarks`.
- [ ] `cargo fmt --manifest-path apps/desktop/src-tauri/Cargo.toml --check && cargo clippy --manifest-path apps/desktop/src-tauri/Cargo.toml -- -D warnings`.
- [ ] `pnpm format:check && pnpm lint && pnpm typecheck && pnpm --filter @notebarn/core test`.
- [ ] `pnpm --filter desktop exec playwright test canvas --workers=1`; then discard regenerated screenshots and review `generated/types.ts`.
- [ ] In the browser preview: create a canvas, rename it, delete it, find it in Trash, restore it, link it with `[[`.

---

## Prompt 4.2 — Rendering engine

Branch: `phase-4/canvas-engine`

```text
GOAL
Render the canvas with Approach B and prove 60 fps at 5,000 cards, with a keyboard-reachable canvas, a minimap, zoom to fit, and snap and align guides.

CONTEXT FROM THE AUDIT
- The spike measured 113 fps average with a 1 % low of 17 fps on a 165 Hz display, using plain cards. Real cards are heavier. Measure the real thing and report average, p95, 1 % low and worst frame. (C-2.2)
- Connectors are Canvas 2D, not WebGL. (C-2.1)
- Unmounted cards cannot take focus, so keyboard access needs its own model. (C-2.5)
- The CSP forbids `blob:` images. (C-2.6)
- Only the edited card may mount an editor. `useBlockEditor` is bound to a page and must take a document store. (C-2.7)

REQUIREMENTS
R1  Dependencies in `apps/desktop/package.json`, exact versions: `rbush` 4.0.1 (MIT; latest release 2024-08-21, small stable library) and, dev only, `@types/rbush` 4.0.0 (MIT). `quickselect` ^3.0.0 (ISC) arrives with `rbush`. Record the licence and maintenance note in the pull request and in `docs/canvas-engine.md`. Do not add `tldraw`, `@xyflow/react` or an HTML-to-image library.
R2  Viewport: one layer with `transform: translate3d(x, y, 0) scale(z)`, updated from a ref in `requestAnimationFrame`, never through React state per frame. Pan with wheel and two-finger scroll, Space+drag and middle-button drag. Zoom about the cursor with Ctrl+wheel and pinch (Windows precision touchpads send Ctrl+wheel; macOS WebKit sends `gesturestart`, `gesturechange`, `gestureend`: handle both), plus buttons and keys (`+`, `-`, `0` reset to 100 %). Normalise `deltaMode`. Zoom limits 10 % to 400 % as defaults, in one constant.
R3  Spatial index in `packages/core` (pure, unit-tested) wrapping `rbush`: bulk load for 5,000 items and 3,500 connectors, incremental insert, update and remove, and queries for visible rectangle with 300 px overscan, point hit test, nearest neighbour in a direction, items inside a polygon (for the lasso in 4.3), and neighbours near a rectangle (for snapping). Connectors are indexed by bounding box too (spike risk 3).
R4  Virtualisation: mount only the items the visible query returns; memoise cards so panning re-renders nothing; the number of mounted cards depends on the viewport and zoom, not on the canvas size. Unfocused cards render a static preview from `text_preview` and `source_snapshot`. Only the card being edited mounts a Tiptap editor (reduced block set, same core as pages) through a document store with load, save and compact functions backed by the 4.1 card text commands. Below a zoom threshold cards switch to a low-detail render (colour block and title only). (P-9)
R5  Renderers for all 11 item types: card, note (page title and first lines), reference (title, authors, year chip, status), highlight (quote, colour bar from the `--hl-*` tokens, reference chip, page chip), image, database view (read-only preview of the view's first rows with an Open action; P-9), section (title bar and body; behaviour comes in 4.5), sticky, shape (rectangle, rounded, ellipse, diamond), text, and nested canvas (name, item count, Open action). Source states render as an amber "Source missing" badge and an "In Trash" badge, each with an icon and text, using the Phase 3 QuoteBlock look. Card colours use the nine `--hl-*` pairs in light and dark.
R6  Connector layer: one `<canvas>` under the cards, sized by `devicePixelRatio` with `ctx.scale(dpr, dpr)`, redrawn at most once per frame, culling connectors by the connector index, drawing curve, straight and elbow routes, arrow heads, dashes, colours, labels and a selected state. Offscreen connectors cost nothing.
R7  Minimap: drawn from the index (not the DOM), shows the viewport rectangle, click and drag to move, toggle and size in `canvas.settings`.
R8  Zoom to fit: all items or the selection. Animation respects `prefers-reduced-motion` (instant when reduced). Fit also runs from the keyboard and the command palette.
R9  Snap and align guides: snap to the edges and centres of nearby items and to an optional grid (toggle), using a neighbour query, not a scan of all items; guides are drawn in screen space; holding Alt disables snapping.
R10 Keyboard and accessibility model: the canvas is one focusable region with an accessible name; arrow keys move the selection to the nearest item in that direction using the index and pan to keep it visible; Enter edits; Escape leaves; Tab leaves the region. An "Items" outline panel lists every item in reading order (top to bottom, then left to right) as a flat list for keyboard and screen-reader use. A live region announces selection and moves. Focus rings are 2 px on screen at every zoom (counter-scale), handles and buttons are at least 28 px on screen regardless of zoom, text on cards meets 4.5:1. Run axe on the canvas.
R11 Images use the same local display path the app already uses for covers and thumbnails (data or asset URLs). The CSP is not changed.
R12 Open flow: load through `list_canvas_contents`, build the indexes, restore `viewport`, save it on idle (about 500 ms after the last change) and on tab close.
R13 Benchmark harness: a deterministic generator in `packages/core` (seeded random; 5,000 cards with realistic text length, about 25 % with images, 3,500 connectors; a throwaway Rust helper in `tests/common` that writes the same data into a throwaway library for real-app runs). A Playwright spec `canvas-perf.spec.ts` in the style of `database-perf.spec.ts` (production build to its own output folder, preview server, one worker) runs the spike's method: a 5-second scripted pan and zoom path with zoom oscillating between 0.3x and 1.2x, plus a drag of one card. It reports average fps, 1 % low, p95 and worst frame, JS heap, DOM element count, mounted card count, time to first render and drag latency at 500, 2,000 and 5,000 cards, and prints the S1 figures beside them. A dev-only entry (`?bench=canvas`, compiled out of production builds) runs the same path inside the real Tauri app so it can be run on Windows (WebView2) and macOS (WKWebView).
R14 macOS: write `tools/canvas-macos-check.md` from the S1 checklist: trackpad pinch versus scroll, rasterisation of the transformed layer when zoomed out, Retina connector sharpness, memory behaviour, plus the benchmark. It is run by the founder (prerequisite F-3).
R15 Privacy: a test blocks every non-local host and asserts the canvas renders with zero external requests.
R16 Docs: `docs/canvas-engine.md` (architecture, constants, measurement method, results, limits).
R17 Tests: vitest for viewport maths, spatial index, snapping and navigation; Playwright for pan, zoom, fit, minimap, keyboard navigation, outline, reload; the perf spec; axe; the offline test.

COMMITS
- `chore(deps): add rbush for the canvas spatial index`
- `feat(core): add canvas viewport maths and spatial index`
- `feat(canvas): add transform viewport with virtualised item rendering`
- `feat(canvas): add item renderers, source badges and low-detail cards`
- `feat(canvas): add connector layer, minimap, zoom to fit and snap guides`
- `feat(canvas): add keyboard navigation, items outline and card editor store`
- `test(canvas): add benchmark harness, accessibility and offline tests`
- `docs(canvas): document the rendering engine and the macOS check`

ACCEPTANCE
A1  The 5,000-card benchmark meets 60 fps average pan and zoom on Windows, in the production build in headless Chromium and in the real desktop app (WebView2), with average, 1 % low, p95 and worst frame reported next to the S1 figures. (Founder decision P-3 may add a p95 limit.)   [outline acceptance: "5,000-card benchmark met on both OSes", Windows part]
A2  The same benchmark is met on macOS in the real desktop app (WKWebView), run by the founder with `tools/canvas-macos-check.md`; the checklist results are recorded. This row stays open until a Mac run exists.   [outline acceptance: "5,000-card benchmark met on both OSes", macOS part]
A3  Mounted cards stay bounded: at 500, 2,000 and 5,000 cards the mounted count and DOM element count are within a small constant of each other at the same viewport (a test asserts it).
A4  Minimap, zoom to fit (all and selection), snap and align guides, and zoom and pan work with mouse and keyboard.
A5  Every item type renders and every source state is visible without relying on colour.
A6  Axe reports no violations on the canvas, the outline and the toolbar; the canvas is keyboard-reachable and a screen reader gets the outline.
A7  Zero external requests while rendering a canvas.
```

### Pause and verify (Prompt 4.2)
- [ ] `pnpm --filter @notebarn/core test` (viewport, index, snapping).
- [ ] `pnpm --filter desktop exec playwright test canvas --workers=1` including the production-build perf spec.
- [ ] Read the printed benchmark table: average, 1 % low, p95, worst, heap, DOM elements. Compare with S1 (113 fps, 30.7 MB, 394 elements). If heap is more than twice S1 or the 1 % low is below 30 fps, say so in the pull request.
- [ ] Run the real app with `NOTEBARN_DATA_DIR` set to the seeded throwaway folder and use `?bench=canvas`.
- [ ] Keyboard only: Tab into the canvas, arrow through items, open the outline.

---

### Try it yourself (Stage A)
1. Set `NOTEBARN_DATA_DIR` to an empty folder and run `pnpm --filter desktop tauri dev`.
2. In the sidebar, under Canvases, choose "New canvas", name it, and open it.
3. Open the seeded 5,000-card canvas from the throwaway library. Pan with the touchpad or Space+drag, zoom with Ctrl+wheel, press `0` and then fit-all.
4. Open the minimap and click a far corner. Select a card with the arrow keys and press Enter to edit its text.
5. Delete a canvas and find it in Trash; restore it. Type `[[` in a page and link the canvas.
6. Close and reopen the app: the same layout and zoom come back.
7. Zoom far out: cards switch to the low-detail look and the app stays smooth.

---

# Stage B — Interactions and sources into the canvas

Items 3 and 4 of the outline. Stage B ends with the headline acceptance: drag a highlight from the reader onto a canvas to make a linked card in one action.

## Prompt 4.3 — Interactions

Branch: `phase-4/canvas-interactions`

```text
GOAL
Make the canvas editable with mouse and keyboard, with undo and redo that work across geometry and text, and with nothing lost on a mistake.

CONTEXT FROM THE AUDIT
- No undo mechanism exists to extend: pages have a per-page Yjs undo and database cells have cell undo. Phase 3's page undo did nothing for four stages because no test covered it. Write the undo tests first. (C-3.1, R-8)
- The outline does not say how items are created. (C-3.2)
- Moves must use pointer events, not HTML5 drag and drop, so they do not depend on the Windows webview drag setting. (C-3.5)
- A connector needs both ends. (C-3.6)

REQUIREMENTS
R1  Undo and redo tests first. The first commit adds failing tests for the undo behaviour below; the implementation commit makes them pass. Scope (founder decision P-4): per canvas and per session, not saved across restarts; geometry, structure and connector changes on one command stack where each command knows its inverse; text inside a card on that card's own Yjs `UndoManager`. Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z (and Ctrl+Y on Windows) go to the card editor when it has focus and to the canvas stack otherwise. One drag, one resize, one paste, one multi-item move, one align and one delete is each one step. Every undo and redo performs real writes (new HLCs); a failed write shows an inline, recoverable message and leaves the stack consistent.
R2  Creation tools: a toolbar and shortcuts for card, sticky, text, shape (rectangle, rounded, ellipse, diamond), section (an empty titled section), image (file picker, clipboard paste) and connector; double-click on empty space creates a card and focuses it; new items land at the pointer or the viewport centre. Every tool is in the command palette.
R3  Selection: click, Shift or Ctrl/Cmd to add or toggle, rectangle marquee by dragging empty space, freehand lasso (hold Alt and drag, or choose the lasso tool) selecting items whose box meets the polygon, select all (Ctrl/Cmd+A), clicking a group selects the whole group and double-click selects one member. Selection is stored by id and drawn as an overlay so selecting 5,000 items does not re-render 5,000 cards.
R4  Move and resize with pointer events and pointer capture; eight handles, Shift keeps aspect ratio, minimum size, snapping and guides from 4.2, Escape cancels the gesture with no write. A gesture writes once, on pointer-up, through the 4.1 batch command (one transaction). The UI updates optimistically and reverts with an inline message if the write fails.
R5  Copy, cut, paste and duplicate. Copying puts a private MIME payload on the clipboard (items, the connectors between them, card text states, group and parent ids) and plain text as a fallback. Paste works within a canvas and across canvases, lands at the pointer or the viewport centre, and keeps source links. Pasted system text becomes a text or card item; a pasted image is stored in the content-addressed blob store, never inside the item or the Yjs document (limit 5 MB with a clear message, founder decision P-12). Duplicate is Ctrl/Cmd+D, offset, deep (including card text and the connectors between the duplicated items) with new ids and remapped groups and parents.
R6  Group and ungroup (Ctrl/Cmd+G, Ctrl/Cmd+Shift+G) with a shared `group_id`; lock and unlock (`is_locked`; a locked item cannot be moved, resized, edited or deleted, shows a lock icon, and can still be selected and connected); z-order commands (bring to front, forward, backward, send to back) by changing `order_key`.
R7  Align left, centre, right, top, middle, bottom and distribute horizontally and vertically (the outline's "auto-align", read as align and distribute: audit C-3.4). Keyboard nudge: arrows move the selection 4 world units, Shift+arrow 40, Alt+arrow 1. Locked items are skipped and the count is reported.
R8  Connectors: drag from an edge handle on a hovered or selected item to another item to create one (dropping on empty space cancels); a keyboard path, "Connect to..." (a searchable picker of items), for keyboard and screen-reader users; reroute by dragging either end to another item or side; change route, arrow ends, line style and colour from a small popover; edit the label inline (double-click or Enter); hit-test with the connector index and distance to the curve; delete. Handles are drawn in screen space at least 28 px.
R9  Deleting: Delete or Backspace soft-deletes the selected items and their connectors, shows an "Undo" toast, and adds a Trash entry. A multi-item delete is one Trash entry listing the canvas and the count; restoring puts items back at their stored positions. Extend the 4.1 Trash support to canvas items. Permanent delete asks first and only happens from Trash.
R10 Keyboard completeness: a documented shortcut table (`docs/canvas-shortcuts.md`) covering select, move, resize (Alt+Shift+arrows), edit, delete, duplicate, group, lock, align, z-order, connect, zoom, fit, undo, redo. Everything also appears in the command palette. Moves, group changes and deletes are announced through the live region.
R11 Performance: report drag latency for one card (S1: 5.2 ms), moving 200 selected cards, and Ctrl+A then moving 5,000 items (frame times and the batch write time). Writing is one transaction per gesture.
R12 Tests: vitest for selection, lasso, align and distribute, nudge, snapping, connector routing and hit tests, and the undo stack (including inverse correctness for every command); Rust tests for the batch commands and soft-delete restore; Playwright for every interaction by mouse and by keyboard, reload after each kind of edit, and an axe scan with the toolbar and a popover open.

COMMITS
- `test(canvas): add failing undo and redo tests for geometry, structure and text`
- `feat(canvas): add creation tools, selection, marquee and lasso`
- `feat(canvas): add move, resize, nudge, align and distribute with batch writes`
- `feat(canvas): add copy, paste, duplicate, group, lock and z-order`
- `feat(canvas): add connector creation, rerouting and keyboard connect`
- `feat(canvas): add per-canvas undo and redo with card text undo routing`
- `feat(canvas): add soft delete with undo toast and trash for canvas items`
- `docs(canvas): document canvas shortcuts and interaction limits`

ACCEPTANCE
A1  Every interaction in the outline works with the mouse and with the keyboard: drag, resize, multi-select, lasso, copy and paste, duplicate, group and ungroup, lock, auto-align, nudge, undo and redo, connector creation, connector rerouting. A test matrix lists each by mouse and by keyboard.   [outline item 3]
A2  Undo and redo are reliable across geometry and text: a scripted sequence of 20 mixed steps (move, resize, group, lock, paste, delete, connector create and reroute, text edit in two cards) undoes to the exact starting state (every stored field, including `order_key`) and redoes to the exact final state; Ctrl+Z is never a silent no-op (a test fails if the stack does nothing); undo in one canvas never affects another.
A3  Locks are honoured by every gesture, nudge, align, delete and paste-over.
A4  A deleted item or connector can always be brought back: by Undo, and afterwards from Trash.
A5  An interrupted gesture (Escape, losing focus, a failed write) leaves the stored data exactly as before.
A6  Interactions on a 5,000-item canvas stay responsive: the measurements in R11 are reported; a miss is recorded in the tracker.
```

### Pause and verify (Prompt 4.3)
- [ ] The undo tests exist in the first commit and fail there (`git stash` or check the commit) and pass at the end.
- [ ] `pnpm --filter @notebarn/core test` and `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml --test canvas_model_tests`.
- [ ] `pnpm --filter desktop exec playwright test canvas --workers=1`.
- [ ] Keyboard only: create two cards, connect them with "Connect to...", group, lock, move with arrows, undo all.
- [ ] Delete 20 cards, press Undo, delete again and restore from Trash.
- [ ] `pnpm format:check && pnpm lint && pnpm typecheck`.

---

## Prompt 4.4 — Sources into the canvas

Branch: `phase-4/canvas-sources`

```text
GOAL
Let a researcher put their reading on the canvas: drag a highlight from the reader, a reference from the library, or a page, and add all of a paper's highlights, with cards that show where they came from and open the PDF at the exact page.

CONTEXT FROM THE AUDIT
- There is no place to drop: one tab shows at a time and there is no split view. (C-4.1)
- `tauri.conf.json` leaves `dragDropEnabled` at its default (true). The pinned Tauri documentation says it must be disabled for HTML5 drag and drop in the frontend on Windows. Phase 3's highlight drag into the editor, tab reordering and page reordering have only run against a browser mock. (C-4.2)
- Only the annotation sidebar is a drag source today; the highlight on the page, library rows, board and gallery cards and page tree items are not (the page tree drags only to reorder). (C-4.3, C-4.4)
- A highlight card links to the annotation, not to a new `highlight_card` row. (C-4.5)
- Source status has three states and is computed on read (4.1 R9). (C-4.6)

REQUIREMENTS
R1  First commit: set `dragDropEnabled` to `false` for the main window in `tauri.conf.json` (the app does not use Tauri file-drop events; imports use `<input type="file">`). Before building anything else, run the real desktop app and check that the existing Phase 3 drags work (highlight into a page, tab reorder, page reorder, and a file picked for import still works); record the result and any failure in the tracker. If something breaks, stop and tell the founder.
R2  Open beside (founder decision P-2): a minimal two-pane layout built on the existing `Resizable` primitive. "Open beside" (tab context menu and command palette) shows a second tab to the right of the active one with a draggable divider; each pane has its own tab state; closing a pane returns to one; works for reader plus canvas, page plus canvas and library plus canvas; keyboard reachable; the layout does not persist across restarts. This is the smallest change that makes the drag possible; it is not the full split view of the design system.
R3  Drag sources: keep the sidebar's `application/notebarn-highlight`; add a drag grip to a highlight on the PDF page (shown with its popover; text selection must keep working); add `application/notebarn-reference` (id, title, authors, year, citation key) on library table rows, board cards and gallery cards; add `application/notebarn-page` (id, title) on page tree items without breaking page reordering. Document the three payloads in `docs/canvas-model.md`.
R4  Drop on the canvas at the pointer's world position, one action each: a highlight makes a `highlight` item (source type `annotation`, snapshot with quote, colour, page number, reference and attachment ids, citation key); a reference makes a `reference` item; a page makes a `note` item. Dropped plain text or a URL makes a text item; a dropped image file makes an image item. The drop target shows where the card will land. One drop is one undo step. A highlight dropped twice makes two cards, both linked to the same annotation.
R5  Non-drag path: an "Add to canvas..." action in the annotation sidebar, library item menus and page menus opens a picker (existing canvases or a new one) and places the card at a free spot in that canvas's last viewport. It is keyboard accessible and announces the result.
R6  "Add all highlights from this paper": in the reader annotation sidebar, the library item panel and the canvas context menu. One transaction. It creates a section titled with the paper and one card per annotation, laid out in a grid ordered by page then position. Highlights and notes become `highlight` items; area captures become cards that read "Area on page N" and open the reader at that area. Idempotent: running it again adds only annotations that are not already on this canvas and reports how many were skipped.
R7  Source chips on cards: a reference chip with author-year in the active citation style (use `CitationFormatter` from `packages/citations`, as the editor's citation chip does), a page chip ("p. 14"), the colour bar. Clicking the page chip opens the PDF at the exact page with the annotation selected (`TabData.initialPage` and `initialAnnotationId`); with a second pane open it opens in the other pane. Reference chip opens the peek panel; a `note` opens its page; a `database_view` opens its database; a `canvas` opens that canvas.
R8  Source states: "Source missing" (amber, icon and text) and "In Trash" (with a link to Trash) as built in 4.2, driven by `resolve_canvas_item_sources`; cards keep rendering from their snapshot; the status refreshes when the canvas opens, when the window regains focus and on the existing `notebarn:references-changed` and Trash events, in one batched call. Restoring a source from Trash clears the state.
R9  Live titles: renaming a reference or page updates the card's title after the next resolve and refreshes the snapshot.
R10 A real-drag record: add `tools/phase4-real-drag-check.md` with the steps and a results table (OS, build, date, who, one drag from the sidebar, one from the page highlight, result). The agent cannot press real mouse buttons in its session (Phase 3 note); the founder runs it on Windows and on a Mac.
R11 Tests: Playwright with synthetic drag events for each source type and for Add to canvas, Add all (including the second run), chips, open-at-page, each source state (delete annotation, trash reference, purge reference, restore), live title change, and open beside; Rust tests for resolution by type; an axe scan with two panes open. State in the tracker that synthetic events are not a real drag.

COMMITS
- `fix(desktop): enable html5 drag and drop in the windows webview`
- `feat(desktop): add open beside two-pane view`
- `feat(reader): add drag grip to page highlights`
- `feat(library): add reference and page drag sources`
- `feat(canvas): add source drops and add to canvas action`
- `feat(canvas): add add-all-highlights for a paper`
- `feat(canvas): add source chips, open at page and source states`
- `test(canvas): add source drop, state and open-at-page tests`
- `docs(canvas): add real drag check and source payload docs`

ACCEPTANCE
A1  Dragging a highlight from the reader (annotation sidebar and the highlight on the page) onto a canvas creates a linked card in one action, in the real desktop app on Windows and on macOS (`tools/phase4-real-drag-check.md` filled in), and by synthetic event in the browser tests.   [outline acceptance: "drag a highlight from the reader onto a canvas to create a linked card in one action"]
A2  "Add all highlights from this paper" creates one card per annotation in one action, and a second run adds none.
A3  A card's page chip opens the PDF at the exact page with the annotation selected.
A4  Deleting a source marks the cards "source missing" (or "In Trash" when restorable) and never deletes them: verified in the UI for annotation, reference and page sources, including purge and restore.   [outline acceptance: "deleting a source marks cards 'source missing', never deletes them", UI part]
A5  After the drag setting change, the Phase 3 drags (highlight into a page, tab reorder, page reorder) and file import still work in the real app on Windows.
A6  Reference and page drops create the right item types, and every source can also be added without dragging.
```

### Pause and verify (Prompt 4.4)
- [ ] First commit only: run the real app, drag a highlight into a page, reorder tabs, reorder pages, import a file.
- [ ] `pnpm --filter desktop exec playwright test canvas --workers=1` (source drops, add all, chips, states).
- [ ] `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml --test canvas_model_tests`.
- [ ] With the real app: open a PDF, "Open beside" a canvas, drag a highlight across (Windows). Fill in `tools/phase4-real-drag-check.md` (Mac: founder).
- [ ] Delete the annotation, then trash the reference, then restore it; watch the card badge change and the card stay.

---

### Try it yourself (Stage B)
1. Run the real app against a throwaway library with one imported paper that has five highlights.
2. Open the paper's PDF, then right-click its tab and choose "Open beside", and pick a canvas.
3. Drag one highlight from the sidebar onto the canvas. Drag another straight from the page.
4. Press "Add all highlights" and see a titled section fill with cards; press it again and read the "already on this canvas" message.
5. Click a card's page chip: the PDF opens at that page with the highlight selected.
6. Drag a paper from the library and a page from the sidebar onto the canvas.
7. Select cards with a marquee, move them, press Ctrl+Z, press Ctrl+Shift+Z.
8. Draw a connector between two cards, give it a label, reroute one end, then do the same with the keyboard ("Connect to...").
9. Delete the highlight's annotation and see "Source missing" appear; the card and quote stay.

---

# Stage C — Sections, views, export and presentation

Items 5 to 8 of the outline, plus the phase exit (4.9, which is not an outline item).

## Prompt 4.5 — Sections and auto-layout

Branch: `phase-4/canvas-sections`

```text
GOAL
Let people organise a canvas into titled, coloured, collapsible sections, arrange a section in one click, and review layout suggestions they can accept or reject.

CONTEXT FROM THE AUDIT
- Section membership is not defined anywhere; it is `parent_item_id`, set by dropping into the section. (C-5.1)
- Tags live on references, links in `link`; neither is on canvas items. Suggestions need one signals query. (C-5.2)
- A mind map needs connectors. (C-5.3)
- Suggestions are heuristics: they show why, move nothing until accepted, never claim to be right (AGENTS non-negotiable 6). No network and no AI.

REQUIREMENTS
R1  Sections: inline editable title; colour from the nine `--hl-*` names (light and dark, 4.5:1); members are set by dropping or moving items into the section using the spatial index and cleared by moving them out; moving a section moves its members; resizing a section does not change membership. One level of nesting (a section in a section is refused with a message). Deleting a section asks whether to keep its cards (default) or delete them with it; either is undoable and goes to Trash.
R2  Collapse and expand, saved in `style`. A collapsed section shows its title, a count badge and hides its members: members are unmounted and removed from the visible index, connectors to hidden members are drawn to the section edge. Reduced motion means instant. Keyboard: a labelled toggle and a shortcut.
R3  Arrange section as grid (columns chosen from the section width), list (one column, or one row) and mind map (a tree from the connectors inside the section; the root is the selected item or the item with the most connections; if the section has no connectors it says so and changes nothing). Pure, deterministic functions in `packages/core` (same input, same output). The section resizes to fit. Locked items stay where they are and are reported. One undo step.
R4  Signals command (`get_canvas_item_signals`): per item, the tag names of its source reference (for `reference` and `highlight` items), the ids of other items on the canvas whose sources are linked through `link` or `reference_relation`, and nothing else. One query; benchmarked at 5,000 items.
R5  Suggestions: a pure, deterministic, local engine clusters items by shared tags and links and by existing connectors, with a minimum cluster size. A "Suggestions" panel lists each suggestion with its reason in plain words ("4 cards share the tag attention; 3 are linked to each other"), highlights the members on the canvas when focused, and offers Accept (creates a section, moves the members into it and arranges as a grid; undoable) and Reject (remembered in `canvas.settings.dismissed` so it is not offered again; reversible from the panel). Accept all and Reject all exist. Nothing moves until accepted. The panel says these are suggestions, not findings.
R6  Everything above has a keyboard path, a command palette entry and announcements; copy goes through `t()`.
R7  Tests: vitest for each arrangement (grid, list, mind map, no-connector case, locked items), clustering (a fixture with known tags and links), determinism and the dismissal set; Rust for the signals query; Playwright for create, colour, collapse and reload, arrange, accept, reject, reload, undo; axe; a 5,000-item measurement of collapse, arrange of a 500-card section and the suggestion run.

COMMITS
- `feat(canvas): add sections with title, colour and membership`
- `feat(canvas): add section collapse and expand`
- `feat(core): add grid, list and mind map arrangement`
- `feat(canvas): add arrange section commands`
- `feat(canvas): add item signals query and layout suggestions`
- `test(canvas): add section, arrangement and suggestion tests`
- `docs(canvas): document sections and layout suggestions`

ACCEPTANCE
A1  Sections have titles and colours, collapse and expand, and all of it survives reload.   [outline item 5]
A2  A collapsed section's members are not mounted and not in the visible index, and a 5,000-item canvas with sections stays within the 4.2 budget (measured and reported).
A3  "Arrange section as grid / list / mind map" works, is deterministic and is one undo step; with no connectors the mind map says so and changes nothing.
A4  Layout suggestions can be accepted or rejected; rejecting changes nothing and is remembered; each suggestion states its reason; nothing moves before acceptance; no network request is made.
A5  Locked items are never moved by arrange or accept.
```

### Pause and verify (Prompt 4.5)
- [ ] `pnpm --filter @notebarn/core test` (arrangements, clustering, determinism).
- [ ] `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml --test canvas_model_tests` (signals).
- [ ] `pnpm --filter desktop exec playwright test canvas --workers=1`.
- [ ] Collapse a section on the seeded 5,000-card canvas and pan: still smooth.
- [ ] Open Suggestions on a canvas of tagged papers: read each reason; reject one, reload, confirm it stays rejected.

---

## Prompt 4.6 — Multiple views of the same data

Branch: `phase-4/canvas-views`

```text
GOAL
Show any canvas selection as a table or a graph, and build a canvas from a collection, without copying any data.

CONTEXT FROM THE AUDIT
- Canvas items are not `row` rows. The database engine takes a pluggable `RowSource` (the References database uses one), so a read-only projection can feed the existing table view. (C-6.1)
- `GraphView` and `get_graph_data` take a workspace only and have no canvas-item node kind. (C-6.2)
- The Highlights built-in database was never built in Phase 3 and this prompt does not replace it. (P-10)
- The literature-review builder (`db/literature_review.rs`) is the pattern for a one-transaction builder. (C-6.3)

REQUIREMENTS
R1  Open selection as table: a read-only canvas-items projection through the existing `RowSource` and `DatabaseView`. Columns: Type, Title or text, Source (reference or page), Source status, Section, Colour, Page, Updated. Filter, sort and group work. The set is the ids selected when it was opened, the data is live (a rename or move on the canvas shows in the table), clicking a row selects and reveals the item on the canvas. It opens in a tab titled "Selection from <canvas name>". The view settings are not saved; closing discards it. No reference data is copied.
R2  Open selection as graph: nodes are the selected items; edges are the canvas connectors between them plus links between their sources. Extend `GraphView` to accept supplied data instead of loading the workspace graph, and add the node kind it needs to the generated types. Zoom, pan, drag, search and hover work as in Phase 3; clicking a node reveals the item on the canvas. An empty selection or one with no edges says so.
R3  Canvas from collection: in the collection menu (right-click or the `...` button, beside the Phase 3 literature-review action), a toolbar button and the command palette. One transaction creates a new canvas named after the collection with one `reference` item per live paper (trashed papers skipped), in a deterministic grid. Options: include sub-collections; include each paper's highlights as cards in a section per paper. The existing references and collection are never changed (a test asserts the reference tables are identical before and after). Running it again makes another canvas; it never edits an existing one.
R4  Browser mock and drift test updated so Playwright covers table, graph and collection-to-canvas; docs in `docs/canvas-model.md`.
R5  Tests: Rust for the projection (filters, sort, group, live change, deleted source), the graph data and the builder (including a 5,000-paper collection timing); Playwright for the three flows; axe.

COMMITS
- `feat(db): add canvas items projection for the database engine`
- `feat(canvas): add open selection as table`
- `feat(canvas): add open selection as graph`
- `feat(canvas): add canvas from collection`
- `test(canvas): add selection view and collection builder tests`
- `docs(canvas): document selection views and the collection builder`

ACCEPTANCE
A1  Any selection opens as a table showing exactly the selected items with correct values, and a change made on the canvas shows in the table without reopening it.   [outline item 6]
A2  Any selection opens as a graph with the right nodes and edges (counts asserted against the connectors and links).
A3  "Canvas from collection" creates one card per live paper in one action; the library data is untouched; a 5,000-paper collection completes and its time is reported.
A4  No data is duplicated: `reference`, `collection` and `link` tables are identical before and after each view or build, except where a link is deliberately added by the user.
```

### Pause and verify (Prompt 4.6)
- [ ] `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml` (projection, graph data, builder).
- [ ] `pnpm --filter desktop exec playwright test canvas --workers=1`.
- [ ] Select five cards, open as table, rename a reference, see the table change; open as graph.
- [ ] Build a canvas from a 20-paper collection and compare the paper count.

---

## Prompt 4.7 — Export

Branch: `phase-4/canvas-export`

```text
GOAL
Export a canvas as PNG, PDF, SVG and a Markdown outline, fully offline and deterministic, and say plainly what each format cannot show.

CONTEXT FROM THE AUDIT
- Cards are DOM and no HTML-to-image library is allowed, so the scene is drawn by our own renderer. (C-7.1)
- PDF approach is a founder decision (P-5). Default: one page with a high-resolution image, using `pdf-lib` (already a dependency); text is not selectable. Vector PDF with an embedded font needs `@pdf-lib/fontkit`: ask first. (C-7.2)
- Browser canvases have size limits; maths in cards cannot be rendered into the file. (C-7.3)
- Saving a file from the webview has only been tried in a browser. (C-7.4)

REQUIREMENTS
R1  Export dialog (the `Dialog` primitive, keyboard complete): format, scope (whole canvas, current view, selection), PNG scale (1x, 2x, 3x) and background (page colour or transparent), progress and cancel. It lists the limits that apply to this export in plain words (maths appears as LaTeX source; images may be downscaled; scale was lowered because the canvas is large).
R2  One scene renderer (pure, in `packages/core`) turns the items and connectors into a deterministic list of draw operations: boxes, rounded boxes, ellipses, diamonds, wrapped text, chips, colour bars, images, curves with arrow heads and labels. It uses our own text wrapping, the self-hosted Inter font (ensure it is loaded before drawing), the same connector geometry as 4.2, the `--hl-*` colours, and the saved collapsed state of sections. Card text comes from the Yjs document converted to simple blocks (paragraphs, headings, lists, quotes); `text_preview` is the fallback. Source-missing cards are drawn with a "Source missing" label.
R3  PNG: draw on an offscreen canvas. If the requested pixel size exceeds the engine limit, lower the scale automatically and tell the user, or offer several tiles in a zip (`fflate` is already present). Never fail silently.
R4  SVG: build the string from the same draw list. Deterministic output (same canvas, same bytes). Images as data URIs, text as `<text>`, no external references, no scripts; all text is escaped (a test puts a script tag in a card and shows it is inert).
R5  PDF: `pdf-lib`, one page sized to the content bounds, document title set, no network. Per P-5 the default embeds the high-resolution render; do not add `@pdf-lib/fontkit` without the founder's approval.
R6  Markdown outline: sections become headings in reading order (top to bottom, then left to right); cards become list items under their section, cards outside any section go under "Unsorted"; card text converts with the existing Markdown converter in `packages/core/src/doc-export.ts`; sources appear as a citation line (author-year, page) and a Notebarn link; source-missing cards are marked "(source missing)"; connectors are listed under "Connections" as "From -> To (label)". Deterministic, with Markdown escaped.
R7  Saving: use the same Blob link method as the existing exports, then run each format in the real desktop app on Windows and on macOS and record the result in `tools/phase4-exit-check.md`. If the download does not produce a file, stop and ask the founder before adding `tauri-plugin-dialog` (state its licence and maintenance first).
R8  Large canvases: export a 5,000-card canvas in each format; report time and peak memory; collapsed sections export collapsed.
R9  Privacy and accessibility: no network; the dialog and progress are keyboard accessible and announced.
R10 Tests: golden files for SVG and Markdown from a fixture canvas; PNG dimension and scale-lowering tests; PDF opens with `pdf-lib` and has one page of the expected size; the script-tag test; a 5,000-card run; Playwright for the dialog; axe.

COMMITS
- `feat(core): add canvas scene renderer and draw list`
- `feat(canvas): add png and svg export`
- `feat(canvas): add pdf export`
- `feat(canvas): add markdown outline export`
- `feat(canvas): add export dialog with scope and limits`
- `test(canvas): add export golden, size limit and large canvas tests`
- `docs(canvas): document export formats and their limits`

ACCEPTANCE
A1  PNG, PDF, SVG and a Markdown outline of sections and cards can be exported from a fixture canvas and open correctly.   [outline item 7]
A2  The same canvas exports to identical SVG and Markdown every time.
A3  A 5,000-card canvas exports in every format without a crash; limits that applied (lowered scale, tiles) were stated in the dialog; time and memory are reported.
A4  Content in cards cannot run script in the SVG or Markdown.
A5  Saving a file works in the real desktop app on Windows and on macOS for every format (recorded), or the founder has decided on a different save method.
A6  Export makes no network request.
```

### Pause and verify (Prompt 4.7)
- [ ] `pnpm --filter @notebarn/core test` (golden SVG and Markdown, scene renderer).
- [ ] `pnpm --filter desktop exec playwright test canvas --workers=1`.
- [ ] Export the same fixture twice; diff the SVG and Markdown files (no difference).
- [ ] Open the PNG, SVG and PDF in other programs; open the Markdown in the editor.
- [ ] Real app: export all four formats and confirm a file appears.

---

## Prompt 4.8 — Presentation mode (optional)

Branch: `phase-4/canvas-presentation`

```text
GOAL
Walk through a canvas section by section as a slide show. Optional: build it only after 4.1 to 4.7 are verified in the tracker.

REQUIREMENTS
R1  Enter from the toolbar, the command palette and a shortcut. Slides are the canvas's sections in reading order; the order can be changed in a small list saved in `canvas.settings.presentation`. A canvas with no sections says so and offers to create one.
R2  Navigation: arrows, Space, Page Up and Page Down, Home and End, and clicking edges; a slide counter and a progress bar; Escape exits and restores the previous viewport and selection.
R3  Each slide zooms to fit its section. The transition respects `prefers-reduced-motion` (instant cut when reduced). Editing is disabled, the chrome is hidden, collapsed sections are shown expanded for their slide and return to collapsed after.
R4  Accessibility: focus moves into the presentation and back out; a live region announces the section title and position; every control has a keyboard path and a visible focus ring.
R5  Tests: Playwright for entering, stepping, reordering, exiting, reduced motion and axe.

COMMITS
- `feat(canvas): add presentation mode with section slides`
- `test(canvas): add presentation navigation and accessibility tests`
- `docs(canvas): document presentation mode`

ACCEPTANCE
A1  A canvas with ten sections can be presented from start to end with the keyboard alone, and exiting restores the previous view.
A2  Reduced motion is respected and axe reports no violations.
A3  If this prompt is not built, the tracker rows stay "Not started" with the founder's agreement recorded, and the roadmap says presentation mode was left out.   [outline item 8, "optional if time"]
```

### Pause and verify (Prompt 4.8)
- [ ] `pnpm --filter desktop exec playwright test canvas-presentation --workers=1`.
- [ ] Present ten sections with the keyboard only; turn on reduced motion in the operating system and repeat.

---

## Prompt 4.9 — Phase 4 exit check and release (not an outline item)

Branch: `phase-4/wrap-up`

```text
GOAL
Prove or disprove the Phase 4 exit criteria with measured evidence, update the docs, and prepare the release without tagging it.

CONTEXT
The pack says to run the exit check and tag at the end of each phase, and the outline names the tag `v0.5.0-canvas`. The app version is still `0.1.0`; `docs/ci-and-launch.md` says to bump it before tagging.

REQUIREMENTS
R1  `tools/phase4-exit-check.md` in the style of `tools/phase3-exit-check.md`: test totals; the 5,000-card benchmark on Windows (headless Chromium and the real app) and on macOS with average, 1 % low, p95, worst frame, heap and DOM count beside the S1 figures; undo and redo; keyboard use; open-canvas time; export times; the real-drag record; save-file results; axe results. A line that was not run says **not verified**.
R2  `docs/phase-4-tracker.md` brought to its final state. Each Verified row names a passing test or a dated manual record (who, which OS). Rows that cannot be verified (for example macOS without a Mac) are marked **Not started** or **In progress** with the reason, not Verified.
R3  Run `pnpm verify` the supported way (browser tests with one worker) and `cargo test --release` for the canvas benchmarks; paste the results.
R4  Docs: update `docs/04-roadmap.md` (Phase 4 status), `START-HERE.md`, `CHANGELOG.md` (0.5.0, marked unreleased until tagged), `docs/alpha-guide.md` (Canvas is no longer "not built"; list its limits), `docs/db-schema.md`.
R5  Version bump to 0.5.0 in `tauri.conf.json`, `Cargo.toml` and both `package.json` files (apps/desktop and the root), as `docs/ci-and-launch.md` instructs.
R6  `docs/phase-4-retro.md`: what went well, what broke, surprises, and the three largest risks for Phase 5 (sync). Include, for each canvas table, whether it is synced (`canvas`, `canvas_item`, `canvas_connector`, card Yjs documents), derived (`text_preview`, source status) or local-only (viewport, undo), and the merge rule needed for each; one Yjs document per card means thousands of small documents to sync.
R7  Do not tag. The founder says "tag it" after merge; then `v0.5.0-canvas` is pushed and a release created.

COMMITS
- `docs: add phase 4 exit check and update the tracker`
- `docs: update roadmap, changelog and alpha guide for the canvas`
- `chore(desktop): bump version to 0.5.0`
- `docs: add phase 4 retro`

ACCEPTANCE
A1  The roadmap exit criteria are each shown verified or not: 60 fps pan and zoom at 5,000 cards (virtualised) on both OSes; dragging a highlight from the reader onto a canvas creates a linked card in one action.
A2  All four outline acceptance criteria (reload restores exact layout; 5,000-card benchmark on both OSes; one-action highlight drag; source missing never deletes) are Verified with evidence, or listed as open with an owner and a reason.
A3  Zero known data-loss bugs, stated with the evidence and its limits (absence of reports is not proof).
A4  The version is 0.5.0 and the tag step is left for the founder.
```

### Pause and verify (Prompt 4.9)
- [ ] `pnpm format:check && pnpm lint && pnpm typecheck` and `cargo fmt --check` and `cargo clippy -D warnings`.
- [ ] `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml` and `cargo test --release --test canvas_benchmarks`.
- [ ] `pnpm --filter desktop exec playwright test --workers=1` (whole suite).
- [ ] Read every Verified row in the tracker and open its evidence.

---

### Try it yourself (Stage C)
1. Group cards into a section, give it a colour and a title, collapse it, reload.
2. Choose "Arrange as grid", then "as mind map" on a section with connectors; undo each.
3. Open Suggestions on a canvas of tagged papers; accept one, reject one.
4. Select five cards: open as a table, then as a graph.
5. Right-click a collection and choose "Canvas from collection".
6. Export the canvas as PNG, SVG, PDF and Markdown; open each in another program.
7. (If built) start the presentation, step through with the arrow keys, press Escape.

---

## Proposed changes for founder decision

These are not applied. Each prompt implements the default shown. Full reasoning is in `docs/phase-4-audit.md` section 12.

1. **P-1 Stage 0.** Add a short Stage 0 before Stage A: find the cause of the page-open regression (412 to 449 ms against 300 ms), and run one real drag in the packaged app. Default: not added; 4.1 builds the canvas IPC and 4.4 starts with the drag setting and a real-app check.
2. **P-2 Open beside.** A minimal two-pane view and an "Add to canvas" action, so the reader-to-canvas drag is possible. Default: included in 4.4.
3. **P-3 Stricter speed rule.** Add "p95 frame time at most 20 ms" to "average at least 60 fps", because the spike's 1 % low was 17 fps. Default: average at least 60 fps gates; p95, 1 % low and worst frame are reported.
4. **P-4 Undo scope.** Per canvas, per session; canvas commands on one stack, card text on its own undo; focus routes the shortcut. Default: as stated.
5. **P-5 PDF export.** Raster-in-PDF (no new dependency) or vector with an embedded font (`@pdf-lib/fontkit`). Default: raster.
6. **P-6 Card and note.** `card` is native rich text; `note` is linked to a page. Default: as stated.
7. **P-7 Card text documents.** One Yjs document per text card with a `text_preview` column. Default: as stated.
8. **P-8 New budget.** Open a 5,000-item canvas in under 300 ms. Default: measured and reported.
9. **P-9 Low-detail cards and database-view previews.** Needed to hold the budget. Default: included in 4.2.
10. **P-10 Highlights and Notes databases.** Phase 3 left them unbuilt; selection-as-table does not replace them. Default: not built.
11. **P-11 Canvas backlinks and graph nodes.** Canvas items writing `link` rows and canvases as graph nodes. Default: not built.
12. **P-12 Image limit.** Keep the 5 MB per-image limit used by pages. Default: 5 MB with a clear message.
