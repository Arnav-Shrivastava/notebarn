# Canvas rendering engine

How a canvas is drawn, moved and read. Data model: `docs/canvas-model.md`. Decision: spike S1 and ADR 0003, Approach B. Code: `packages/core/src/canvas/` (pure maths, index, geometry, tested with vitest) and `apps/desktop/src/components/canvas/` (the view).

## Architecture

```
canvas-view (section)
├─ toolbar (zoom, fit, snap, grid, minimap, items list)
├─ canvas-surface (role="application", the one focus stop)
│  ├─ <canvas> connectors, grid, low-detail cards, placeholders   (under the cards)
│  ├─ layer: translate3d(x, y, 0) scale(zoom)                       (DOM cards, world space)
│  ├─ <canvas> snap guides                                          (screen space, above)
│  ├─ selection ring and item actions                               (screen space: 2 px, 28 px)
├─ minimap (drawn from the index)
├─ items list (virtualised listbox in reading order)
└─ live region
```

- **View.** `screen = world * zoom + (x, y)`. The view lives in a ref; every change schedules one `requestAnimationFrame` that sets the layer's transform, decides what is mounted, redraws the connector canvas, the guides, the selection ring and the minimap. React state changes only when the set of mounted cards changes, so a pan re-renders nothing.
- **Spatial indexes.** `SpatialIndex` (rbush) over item boxes and a second one over connector bounds (spike risk 3). Visible items, hit testing, nearest-in-direction, lasso polygon (for 4.3) and snapping neighbours are all index queries.
- **Mounting.** Items the index finds within the view plus 300 screen pixels are mounted as memoised `CanvasItemView`s. Cards leaving unmount at once; cards entering mount at most 24 per frame, nearest the middle first, and are drawn on the connector canvas as placeholders until mounted. This was added after measuring 33 to 66 ms frames when about 250 cards mounted in one frame (crossing the low-detail zoom).
- **Low detail (founder decision P-9).** Below 35 % zoom no cards are mounted: each is a coloured block with its title, and "Source missing" or "In Trash" in words, drawn on the canvas. Clicks still select through the index.
- **Card text.** Unfocused cards show `text_preview` and `source_snapshot`. Only the card being edited mounts a Tiptap editor (the page editor's core, `createStarterKit`), bound to the card's own Yjs document through `canvasCardDocumentStore` and the shared `useYjsDocument` hook (load, debounced save, compaction at 30 s idle and on close). A card that only had a preview gets that text as its first content.
- **Connectors.** One `<canvas>` sized by `devicePixelRatio`, redrawn once per frame with only the connectors the connector index finds on screen. Curve, straight and elbow routes, arrow and dot ends, dashes, the nine colours, labels (above 50 % zoom) and a selected state. Geometry (`connectorGeometry`) is cached per connector and shared with hit testing (`distanceToPath`) and, later, export.
- **Images.** `get_canvas_image` returns a stored image as a `data:` URL (the CSP allows `data:` and `asset:`, not `blob:`; asset protocol is not enabled). Images over 5 MB are not shown (P-12). Cached per blob.
- **Snap and align.** While a card is dragged, its edges and centres snap to those of neighbours found with a neighbour query (not a scan), within 6 screen pixels, or to a 24-unit grid when the grid is on. Guides are drawn in screen space. Holding Alt moves freely. A drag writes once, on release, through `update_canvas_items`; a failed write moves the card back and says so. Escape cancels with no write. Multi-select, resize and nudge come in 4.3.
- **Saved view.** Written 500 ms after the last pan or zoom, when the canvas closes (tab switch or close) and on `pagehide`. A canvas with no saved view opens fitted to its items.

## Dependencies

| Package | Version | Licence | Maintenance | Why |
|---|---|---|---|---|
| `rbush` | 4.0.1, pinned | MIT | Latest release 2024-08-21; small, stable R-tree with no recent churn | The spatial index chosen in S1 |
| `quickselect` | 3.0.0 (through rbush) | ISC | Stable | Used by rbush |
| `@types/rbush` | 4.0.0, pinned, dev only | MIT | Stable | Types |

They are dependencies of `packages/core`, where the index lives (prompt 4.2 R1 named `apps/desktop`; the app gets them through core). No tldraw, xyflow or HTML-to-image library is used.

## Constants

| Name | Value | Where |
|---|---|---|
| Zoom limits | 10 % to 400 % | `ZOOM_LIMITS` |
| Zoom step (buttons, `+`, `-`) | 1.2x | `ZOOM_STEP` |
| Overscan | 300 screen px | `VISIBLE_OVERSCAN_PX` |
| Low-detail below | 35 % | `LOW_DETAIL_ZOOM` |
| New cards mounted per frame | 24 | `MOUNTS_PER_FRAME` |
| Snap distance | 6 screen px | `SNAP_THRESHOLD_PX` |
| Grid | 24 world units | `GRID_SIZE` |
| Drag starts after | 3 screen px | `DRAG_START_PX` |
| Connector hit distance | 6 screen px | `CONNECTOR_HIT_PX` |
| Fit animation | 260 ms, none with reduced motion | `FIT_ANIMATION_MS` |
| View saved after | 500 ms idle | `VIEWPORT_SAVE_MS` |

## Input

| Action | Mouse and touchpad | Keyboard |
|---|---|---|
| Pan | Wheel or two-finger scroll; Space+drag; middle-button drag | Minimap focused: arrows (Shift for a whole screen) |
| Zoom about a point | Ctrl+wheel; Windows precision-touchpad pinch (sent as Ctrl+wheel); macOS pinch (`gesturestart`/`gesturechange`) | `+`, `-`, `0` (100 %) about the centre |
| Fit | Toolbar | Shift+1 all, Shift+2 selection; also in the command palette |
| Select | Click | Arrows: the nearest item in that direction (first press: the item nearest the middle); Escape clears |
| Edit or open | Double-click a text card; the Edit or Open button above the selection | Enter; Escape leaves the editor |
| Move | Drag a card (Alt: no snapping) | 4.3 (nudge) |
| Minimap | Click or drag | Focus it, then arrows |
| Items list | Toolbar | Up, Down, Home, End, Page Up and Down, Enter selects |

Wheel deltas in lines or pages are converted to pixels. Tab enters the canvas and the next Tab leaves it.

## Accessibility

The surface is one focusable region (`role="application"`, described by a help text). Cards are not focus stops (most are not mounted); the keyboard model is arrow navigation through the index, and the items list gives a screen reader every item in reading order (top to bottom, then left to right) with its position out of the total. A polite live region announces selection ("Selected Card: Title. 2 of 3.", "Selected connector from A to B."), zoom, fit and moves. The selection ring is 2 px on screen at every zoom; toolbar buttons and item actions are 28 px. Source states are words with an icon, never colour alone. Axe (WCAG 2.1 AA) passes on the canvas, toolbar, minimap and items list in light and dark.

## Measurement method

`e2e/canvas-perf.spec.ts`, as Phase 3's performance specs do: production build (`dist-perf-canvas`), `vite preview`, one worker, Chromium headless at 1400 by 900. For 500, 2,000 and 5,000 cards from the seeded generator (`generateBenchCanvas`, matched to the Rust seeder by golden values): time from click to the first frame; the same 2x view over the first 500 cards (identical at every size) to compare mounted cards and DOM elements; then spike S1's path driven by real wheel events: 5 seconds, zoom `0.75 + 0.45 sin(2πt / 2.5 s)` (0.3x to 1.2x) about the centre while panning about 900 px a second; then 60 pointer moves dragging one card. Reported: average fps (frames / seconds), 1 % low (1000 / 99th percentile frame), p95 and worst frame, JS heap, DOM elements, mounted cards, drag handler time (synchronous pointer-move handling, including snapping) and drag-to-frame time (to the next frame).

The real desktop app runs the same path with a development-only runner (`components/canvas/bench/canvasBench.ts`), started with `?bench=canvas` in the browser preview or `VITE_NOTEBARN_BENCH=canvas` in `tauri dev`. Production builds do not contain it (checked: no match in the built assets). It writes each result into the benchmark canvas's description. Seed a throwaway library first:

```bash
NOTEBARN_DATA_DIR=<empty folder> cargo test --release --manifest-path apps/desktop/src-tauri/Cargo.toml --test canvas_benchmarks -- --ignored seed_a_benchmark_library
VITE_NOTEBARN_BENCH=canvas NOTEBARN_DATA_DIR=<same folder> pnpm --filter desktop tauri dev
```

## Results (2026-11-21, Windows 11)

Spike S1 for comparison (plain cards, WebView2, 165 Hz): 113 fps average, 1 % low 17 fps, 30.7 MB heap, 394 DOM elements, 5.2 ms drag latency.

Production build, headless Chromium, 60 Hz frame clock:

| Cards | First frame | fps | 1 % low | p95 | worst | heap | DOM | max mounted | drag handler |
|---|---|---|---|---|---|---|---|---|---|
| 500 | 140 ms | 59.8 | 59.5 | 16.7 ms | 33.4 ms | 19.6 MB | 488 | 85 | 0.23 ms |
| 2,000 | 227 ms | 59.6 | 59.5 | 16.8 ms | 33.3 ms | 20.7 MB | 512 | 144 | 0.21 ms |
| 5,000 | 315 ms | 59.8 | 59.5 | 16.8 ms | 33.3 ms | 35.6 MB | 512 | 144 | 0.21 ms |

At the same 2x view, 7 cards and 389 DOM elements are mounted at every size. Before progressive mounting, 2,000 and 5,000 cards ran at 52.8 and 51.6 fps with a 1 % low of 20 fps.

Real desktop app (WebView2 157, Windows 11, device pixel ratio 1.25, development build):

| Cards | First frame | fps | 1 % low | p95 | worst | heap | DOM | max mounted | drag handler |
|---|---|---|---|---|---|---|---|---|---|
| 500 | 92 ms | 80.3 | 40.7 | 24.2 ms | 72.7 ms | 82.8 MB | 530 | 90 | 0.05 ms |
| 2,000 | 135 ms | 78.9 | 40.8 | 24.2 ms | 30.3 ms | 83.0 MB | 557 | 153 | 0.17 ms |
| 5,000 | 351 ms | 86.5 | 41.2 | 18.3 ms | 36.4 ms | 92.0 MB | 557 | 153 | 0.19 ms |

## Limits

- A 60 Hz frame clock caps the measured average at about 60, so the headless run cannot show headroom (audit C-2.2); its 1 % low and p95 show no dropped frames beyond the occasional single one.
- The desktop run's heap (83 to 92 MB) is more than twice S1's 30.7 MB. It is a development build of the whole app with React's development checks, not the canvas alone; the production headless heap is 35.6 MB. A release-build desktop measurement is still to do.
- The desktop run's 1 % low (about 41 fps) is below the headless one; the mounting work at the low-detail crossing is the likely cause and is watched in 4.3.
- macOS has not been run (`tools/canvas-macos-check.md`, founder prerequisite F-3).
- Rich text with maths, citation chips and pictures inside cards is not in the benchmark; benchmark cards are plain text and images.
- Snapping applies to mouse drags; keyboard moves arrive with nudge in 4.3.
