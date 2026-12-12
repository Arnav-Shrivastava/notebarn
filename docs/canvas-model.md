# Canvas data model

How canvases, the items on them, connectors and card text are stored. Schema: `docs/db-schema.md` (Canvas Model, v15). Code: `apps/desktop/src-tauri/src/db/canvas.rs` and `models/canvas.rs` (Rust), `packages/core/src/canvas/model.ts` (shared rules), `apps/desktop/src/lib/canvas/mockCanvas.ts` (browser preview).

## Rules

1. **Row-level writes.** Every change to an item, connector or canvas writes that row with a new HLC (`generate_hlc("node0")`). A batch (`update_canvas_items`, `create_canvas_items`, `delete_canvas_items`) is one transaction: if any row is missing, in the Trash or invalid, nothing is written.
2. **Nothing is deleted without a way back.** Canvases, items and connectors are soft-deleted (`deleted_at`). Only a purge from the Trash removes rows, after the person confirms, and a backup is taken first (by hand or by the 30-day automatic removal).
3. **A source never deletes a card.** `source_id` has no foreign key. Deleting, trashing or purging a reference, highlight, page, database, canvas or image never changes or removes a canvas item. The card keeps a snapshot and shows a status instead.

## Canvas

| Field | Meaning |
|---|---|
| `name`, `icon`, `description` | Shown in the sidebar, tabs and links |
| `order_key` | Fractional index; sidebar order, ties by `id` |
| `viewport` | JSON `{x, y, zoom}`: the saved pan and zoom. `zoom > 0`, all three finite |
| `settings` | JSON object: `snap`, `grid`, `minimap`, `minimapSize`; later prompts add more keys |

Deleting a canvas moves it to the Trash and leaves its items as they are, so restoring brings everything back. Duplicating copies its live items, the connectors between them and card text, with new ids; groups, sections and connector ends point at the copies. The copy is named "<name> (copy)" and goes right after the original.

## Items

`item_type` is checked in Rust and in `model.ts` (a SQLite `ALTER TABLE` cannot add a CHECK constraint):

| Type | What it is | Source |
|---|---|---|
| `card` | Canvas-native rich-text card with its own Yjs text (founder decision P-6) | none, or the `annotation` of an area capture |
| `note` | A card linked to a Notebarn page | `page` |
| `reference` | A paper in the library | `reference` |
| `highlight` | A highlight or note from the reader | `annotation` |
| `image` | An image in the content-addressed blob store | `blob` |
| `database_view` | A database and one of its views | `database` |
| `section` | A titled area that holds items (`parent_item_id`) | none |
| `sticky` | A coloured sticky note | none |
| `shape` | Rectangle, rounded, ellipse or diamond | none |
| `text` | Free text without a card frame | none |
| `canvas` | A nested canvas | `canvas` |

Geometry (`x`, `y`, `width`, `height`) is stored as written (`REAL`); width and height are above zero. `order_key` is the z-order (fractional index, ties by `id`). `parent_item_id` must be a live `section` on the same canvas. `group_id` is shared by the items of a group. `is_locked` marks an item that later prompts will not move, resize, edit or delete. `text_preview` is plain text the webview keeps (capped at 2,000 characters) so an unmounted card, an export or search can show it without reading Yjs, which Rust cannot do.

### Style

`style` is a JSON object. Unknown keys are refused so a typo is never stored and silently ignored.

| Key | Types | Values |
|---|---|---|
| `color` | all | `gray`, `brown`, `orange`, `yellow`, `green`, `blue`, `purple`, `pink`, `red` (the nine `--hl-*` token pairs) |
| `collapsed` | `section` | `true` or `false` |
| `layout` | `section` | `free`, `grid`, `list`, `mindmap` |
| `shape` | `shape` | `rectangle`, `rounded`, `ellipse`, `diamond` |
| `textSize` | `text` | `small`, `medium`, `large`, `heading` |

### Source snapshot

`source_snapshot` is a JSON object holding what the card shows from its source, so the card stays readable when the source is gone: `title`, `quote`, `authors`, `year`, `citationKey`, `pageNumber`, `color`, `referenceId`, `attachmentId`, `annotationType`, as relevant.

### Source status

Computed on read by `resolve_canvas_item_sources(canvas_id)` for every live item with a source. Never stored.

| Status | Meaning | Shown later (4.2, 4.4) as |
|---|---|---|
| `ok` | The source is live | the card as usual |
| `in_trash` | The source is in the Trash and can be restored | "In Trash" badge with icon and text |
| `missing` | The source was deleted for good, or never existed | amber "Source missing" badge with icon and text |

Per source type: `reference`, `page`, `database`, `canvas` and `blob` read the row's `deleted_at`; `annotation` uses the join `db/cards.rs` uses (annotation, attachment, reference) and is `in_trash` when the annotation or its paper is in the Trash. Purging a paper removes its attachments and so its annotations: the highlight card becomes `missing`.

When a source is `ok` and its title, quote or other shown fields changed, the resolve refreshes the stored snapshot in one batched write. A source in the Trash or gone never causes a write.

Known limit: annotations, databases and blobs have no entry in the Trash dialog yet, so "In Trash" for those cannot be restored from the Trash today. Prompt 4.4 decides how their badge words this.

## Connectors

`canvas_connector`: `from_item_id`, `to_item_id` (both required, different items, same canvas, live when created), `from_side` and `to_side` (`auto`, `top`, `right`, `bottom`, `left`), `route` (`curve`, `straight`, `elbow`), `label`, `arrow_start` and `arrow_end` (`none`, `arrow`, `dot`; default none to arrow), `line_style` (`solid`, `dashed`), `color` (one of the nine colour names). The ends are not cascading keys: `list_canvas_contents` hides a connector whose item is in the Trash, and it returns when the item is restored.

## Nested canvases

A `canvas` item points at another canvas. Placing a canvas inside itself, or inside a canvas it already contains at any depth (A in B in A), is refused with a recursive query. `check_canvas_placement(parent, child)` answers the question without writing. Restoring a trashed nested-canvas item checks again.

## Card text

One Yjs document per text card (founder decision P-7), loaded on demand: `save_canvas_item_yjs_update`, `get_canvas_item_yjs_doc` (latest snapshot plus every update since), `compact_canvas_item_yjs_updates` (replaces both with one snapshot, in one transaction). The webview compacts on unload and after 30 seconds idle, as pages do. Each save may pass the plain text, which becomes `text_preview`.

## Sources dropped on a canvas (Stage B)

Three drag payloads can be dropped on a canvas. Each is JSON on its own mime type, set at `dragstart`; the types live in `packages/core/src/canvas/sources.ts`.

| Mime type | Dragged from | Fields | Becomes |
|---|---|---|---|
| `application/notebarn-highlight` | the annotation list in the reader; the grip on the selected highlight on the PDF page | `annotationId`, `attachmentId`, `referenceId`, `pageNumber`, `text`, `comment`, `color`, `citationKey`, `annotationType` (absent in older drags) | a `highlight` item, `source_type = annotation`, `source_id = annotationId`, snapshot `{ quote, pageNumber, annotationType, color, referenceId, attachmentId, citationKey }`. An area capture's quote is "Area on page N". It links to the annotation, not to a new `highlight_card` row, so the Highlights views and the graph are not changed |
| `application/notebarn-reference` | a library table row; the grip on a board card; a gallery card | `id`, `title`, `authors`, `year`, `citationKey` | a `reference` item, `source_type = reference`, snapshot `{ title, authors, year, citationKey }` |
| `application/notebarn-page` | a page in the sidebar tree (beside its `application/notebarn-page-id` payload for reordering) | `id`, `title` | a `note` item, `source_type = page`, snapshot `{ title }` |

Plain text and links dropped on a canvas make a `text` item; image files make an `image` item stored in the blob store (PNG, JPEG, GIF, WebP up to 5 MB). One drop is one undo step. The same highlight dropped twice makes two cards linked to the same annotation.

"Add to canvas…" (the reader, the library panel, the page tree menu) takes the same payloads without dragging and places the card at a free spot near the middle of the canvas's last view. "Add all highlights from this paper" makes a `section` titled with the paper and one `highlight` item per annotation (highlights, underlines, notes and areas; ink is left out) in a grid, in reading order (page, then top to bottom, then oldest), with `parent_item_id` set to the section, in one transaction. Running it again adds only annotations not already on the canvas and adds no section when nothing is new. A canvas that is open takes these through its own edits (so Ctrl+Z works); a canvas that is not open is written directly.

### Source status

`resolve_canvas_item_sources` computes the status on every open, window focus and sources-changed event. For annotations: the paper in the Trash gives `in_trash` (it can be restored from the Trash); an annotation deleted on its own gives `missing` (it has no Trash entry and no way back); a purge gives `missing`. The card keeps its quote either way. A card's title follows a rename after the next resolve, which also refreshes the stored snapshot.

## Sections and layout suggestions (Stage C, prompt 4.5)

A **section** is an item of type `section`: a titled, coloured, collapsible frame. Its title is its `content`; its colour, collapsed state and last layout are in `style` (`color`, `collapsed`, `layout`).

**Membership** is `parent_item_id` and nothing else. It is set when an item is created, dropped or moved so that the item's **centre** is inside an open section, and cleared when it is moved out; the topmost open section wins. Moving a section moves its members by the same distance (a locked member stays where it is and leaves the section); resizing a section never changes who is in it, and neither do align and distribute. A section never has a parent: the database refuses a section inside a section ("A section cannot go inside another section") and a move or creation that would nest one is refused with the same message. Membership changes are written in the same step as the move, so one undo takes both back.

Only the title strip (40 world units, at least 28 screen pixels) of an open section takes clicks. The space inside is empty space: a click there starts a marquee or lands on the card under it, and a marquee or lasso selects a section only when it holds the whole section. Sections are drawn and hit behind every other item whatever their `order_key`.

**Collapse** is saved in `style.collapsed` and is one undo step. A collapsed section is drawn as a strip (at most 56 world units tall; its stored height is kept for when it opens) with its title and a count of its cards. Its members are **not mounted and not in the spatial index**: they cannot be hit, selected by marquee, selected with Select all, reached by arrow keys or listed in the items list. A connector to a hidden card is drawn to the edge of the section; a connector between two cards in the same collapsed section is not drawn.

**Deleting** a section that still holds cards that are not selected asks: keep the cards (the default, they leave the section and stay on the canvas) or delete them too (locked cards are never deleted; they leave the section). Either answer is one step, one Trash entry and one undo.

**Arrange** (`packages/core/src/canvas/arrange.ts`, pure and deterministic): grid (columns chosen from the section width, equal cells), list (one column), row (one row) and mind map (a tree from the connectors between the section's cards, root = the selected card in the section or the card with the most connections, separate connected groups below the first tree, unconnected cards in a row at the bottom). The section is resized to fit its cards (keeping its top-left corner) and `style.layout` records the choice. Locked cards stay where they are, grid and list steer around them, and the message says how many were left. A mind map of a section with no connectors between its cards says so and changes nothing. One undo step.

**Signals** (`get_canvas_item_signals(canvas_id)`): for each item whose source is a paper, a highlight on a paper or a page, the names of the live tags on its paper (`reference_tag`) and the ids of the other items on the same canvas whose sources are linked to it through a live `link` row or a `reference_relation`. Two cards on the same paper are not linked by that alone. Items with no tag and no link are left out. Four reads narrowed to what is on the canvas, paired in memory.

**Suggestions** (`packages/core/src/canvas/suggestions.ts`, pure, deterministic, local; no network and no model): groups of at least 3 and at most 40 cards that share a tag, are linked through their sources, or are joined by connectors. Sections, cards already in a section and locked cards are never suggested. Each suggestion has an id made from its members, so a rejection (`canvas.settings.dismissed`) is remembered while the group stays the same and is offered again if the group changes. The panel says why in words ("4 cards share the tag attention; 2 pairs are linked"), outlines the members while a suggestion has focus, moves nothing until **Accept**, and says plainly that these are suggestions, not findings. Accept makes a section at the nearest free place, moves the members into it as a grid and is one undo step; Accept all is one step too. Limits: a group larger than 40 cards is not suggested; the grouping is a heuristic and can be wrong.

## Views of the same items (Stage C, prompt 4.6)

Nothing on this page is copied into a view. Each reads the canvas and its sources again.

**Open selection as table.** The selected item ids go to `open_canvas_selection_table(workspace, canvas, ids)`, which makes a hidden built-in database (`db-canvas-selection-<id>`, not listed in the sidebar) with eight read-only properties: Type, Title or text, Source, Source status, Section, Colour, Page and Updated. Its rows are computed on every read by a `RowSource::Canvas` in the query engine (`db/projections/canvas_selection.rs`), so filters, sorts, groups and counts are the engine's, and a rename of a paper, an edit of a card, a move into a section or a source in the Trash shows at the next read. The set of ids lives in memory for the session and the hidden database is removed when the tab closes (`close_canvas_selection_table`) or at the next open after a crash. The view's settings are not kept beyond that. A deleted source never removes a row: its Source status says "In Trash" or "Source missing". The table is opened in a tab named "Selection from <canvas name>"; it cannot add rows; a row's **Open** button shows the item on its canvas.

**Open selection as graph.** `get_canvas_selection_graph(canvas, ids)` returns a `GraphData` whose nodes are the chosen items (node kind `canvas_item`, grouped by item type) and whose edges are the canvas connectors between two chosen items (`connector`) and the links between their sources (`link`, from the signals query of prompt 4.5). `GraphView` takes a `selection` instead of loading the workspace graph; clicking a node shows the item on its canvas.

**Canvas from collection.** `create_canvas_from_collection({ workspaceId, collectionId, includeSubcollections, includeHighlights })` makes one new canvas named after the collection in one transaction: a `reference` item for every live paper (papers in the Trash are skipped), alphabetical ignoring case, in a grid of ceil(sqrt(n)) columns (at most 60), 260 by 130 units with 24 between cards, each with a snapshot of title, authors, year and citation key. With `includeHighlights` every paper gets a titled section holding its card and its highlights as `highlight` items in page order, three to a row; the sections are laid out in rows. The references, collections and links are only read (a test fingerprints those tables before and after), and an existing canvas is never edited: running it again makes another canvas. In the app: right-click a collection, the collection's "..." menu, the Library toolbar, or the command palette ("Library: create a canvas from a collection…").

## Export (Stage C, prompt 4.7)

**Export…** (toolbar or palette) makes a PNG, a one-page PDF, an SVG or a Markdown outline of the whole canvas, what is on screen, or the selection. Everything runs on the device; nothing is sent anywhere.

One pure scene builder (`packages/core/src/canvas/export/scene.ts`) turns items and connectors into a list of draw operations in world units: sections first (a collapsed one as a short strip with its card count, its members left out), then connectors (the same geometry as the canvas, a connector to a hidden card runs to its section's edge), then cards in stacking order. Text is wrapped by our own `textWidth` (an Inter-like width table), not by measuring the real font, so the list is the same every time. Card text comes from the card's Yjs document as simple blocks (paragraphs, headings, list items, quotes; maths as its LaTeX source) or, past the first 1,000 text cards or when there is no document, from `text_preview`. A highlight or paper card shows its citation chip and page; a source in the Trash or missing is labelled in words.

- **PNG**: the list is drawn on an offscreen canvas after the self-hosted Inter faces have loaded. `planRaster` keeps the picture within 16,384 pixels a side and 100 million pixels; a larger request is lowered to the largest scale that fits and the dialog says so before and after. A canvas that would need less than 0.05x is refused with a message that suggests a selection or the outline. There are no tiles.
- **PDF**: `pdf-lib`, one page sized to the content (shrunk to the format's 14,400 point limit), title set, holding a 2x picture of the canvas (founder decision P-5, raster). Its text is not selectable. `@pdf-lib/fontkit` was not added.
- **SVG**: built from the same list; the same canvas gives the same bytes. Text is `<text>`, escaped; images are written only as `data:image/png|jpeg|gif|webp;base64,` URIs; no scripts, links, event handlers or external references (the root `xmlns` is the only address).
- **Markdown**: sections as `##` headings in reading order (top to bottom, then left to right), their cards as list items, cards outside any section under "Unsorted", a source line with the citation, page and a `notebarn://` link, "(source missing)" or "(in Trash)" after a missing source, a collapsed section marked "(collapsed, N cards)" with its cards left out, and "Connections" as `From -> To (label)`. Card text goes through `docToMarkdown`; every `<` that could open a tag is escaped, and the rest is escaped as Markdown.

Limits: text in a card is cut where it no longer fits (the dialog says so); images are cropped to their card; maths is not typeset; the PDF is a picture; no tiles.

## Presentation (Stage C, prompt 4.8)

**Present** (toolbar, palette or `Shift+P`) shows the canvas's sections as slides. The dialog lists them in order, with buttons to move each up or down; the order is saved in `canvas.settings.presentation` (section ids) when you press **Start**, and sections not in the saved list follow in reading order. A canvas with no sections says so and offers to add one.

While presenting, the canvas chrome is hidden and an overlay covers the canvas, so nothing can be edited: pointer, drop, clipboard and every canvas shortcut are ignored. Each slide zooms to fit its section (up to 2x); with reduced motion it cuts straight there. A collapsed section is shown open for its slide and put back when you leave it; that is on screen only and writes nothing, and the view of a slide is never saved as the canvas's view.

Keys: Right, Down, Page Down and Space go forward; Left, Up and Page Up go back; Home and End jump; Escape exits and restores the previous view, selection and focus. The 12% edge zones and the Previous and Next buttons also move. A progress bar and "Slide 3 of 10: Title" show where you are, and a polite live region announces each slide.

## Trash

The Trash dialog has a Canvases tab: name, item count and deletion date. Restore brings the canvas back with its items. "Delete forever" asks first, takes a backup, and removes the canvas, its items, connectors and card text in one transaction. The 30-day automatic removal does the same, after its own backup. Nothing the canvas links to is touched.

It also has a **Canvas items** tab (Stage B, migration 16). One delete from a canvas is one entry, naming the canvas and how many items and connectors it took; restoring it puts them back at their stored positions in one transaction, and "Delete forever" asks first, takes a backup and only works from the Trash. Each row has `delete_kind`: empty (a delete the person chose, listed in the Trash) or `undo` (the person undid the creation of the row, hidden but not listed, so Undo does not fill the Trash). The automatic removal takes both after the chosen number of days.

## Commands

`create_canvas`, `list_canvases`, `get_canvas`, `update_canvas`, `delete_canvas`, `restore_canvas`, `duplicate_canvas`, `list_canvas_contents`, `create_canvas_items`, `update_canvas_items`, `delete_canvas_items`, `restore_canvas_items`, `create_canvas_connectors`, `update_canvas_connectors`, `delete_canvas_connectors`, `save_canvas_item_yjs_update`, `get_canvas_item_yjs_doc`, `compact_canvas_item_yjs_updates`, `resolve_canvas_item_sources`, `check_canvas_placement`, and (Stage B) `apply_canvas_changes` (one transaction for a paste, delete, undo or redo: rows created, restored or overwritten whole, others soft-deleted, card text stored), `restore_canvas_trash_entry`, `store_canvas_image`, and (Stage C) `get_canvas_item_signals`, `create_canvas_from_collection`, `get_canvas_selection_graph`, `open_canvas_selection_table` and `close_canvas_selection_table`. Each has a typed wrapper and a browser mock in `apps/desktop/src/lib/ipc.ts`. Every call takes the active workspace id from the app, never a literal.

A Rust test (`the_browser_preview_uses_the_same_canvas_rules_as_the_app`) reads `model.ts` and fails if its lists of types, sources, colours, shapes, layouts, text sizes and connector values differ from Rust.

## Links

`[[` in a page offers canvases. A canvas link shows the canvas's live name (from `lib/canvasDirectory.ts`), opens the canvas, and shows the existing tombstone and repair card when the canvas is deleted. `db/links.rs` already resolves `canvas` targets for the link index.

## Measured

Opening a 5,000-item, 3,500-connector canvas (`list_canvas_contents`, release build, Windows 11): see `docs/phase-4-tracker.md` row 4.1-ACC-05 for the current numbers and `tests/canvas_benchmarks.rs` for the method.
