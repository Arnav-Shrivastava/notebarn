# Canvas check on macOS (WKWebView)

Run by the founder on a Mac (tracker prerequisite F-3; row 4.2-ACC-02). Nothing in this file has been run yet: every result below is empty. Spike S1 (`docs/spikes/canvas-5000.md`, section 3) listed these as untested on macOS; this is that list for the real app.

## Set up a throwaway library

```bash
git switch phase-4/stage-a   # or main once merged
pnpm install
export NOTEBARN_DATA_DIR="$HOME/notebarn-canvas-check"   # an empty folder; never your real library
mkdir -p "$NOTEBARN_DATA_DIR"
cargo test --release --manifest-path apps/desktop/src-tauri/Cargo.toml \
  --test canvas_benchmarks -- --ignored seed_a_benchmark_library
```

This writes three canvases, "Benchmark: 500 cards", "Benchmark: 2000 cards" and "Benchmark: 5000 cards" (about a quarter images, 0.7 connectors per card).

## A. Benchmark in the real app

```bash
VITE_NOTEBARN_BENCH=canvas NOTEBARN_DATA_DIR="$HOME/notebarn-canvas-check" pnpm --filter desktop tauri dev
```

Leave the window in front and do not touch the mouse for about a minute. A panel in the bottom left prints one line per canvas, then "done". The same lines are saved as each benchmark canvas's description. Copy the three lines here. This is a development build (React's development checks are on), so numbers are a little lower than a release build.

| Cards | fps (average) | 1 % low | p95 frame (ms) | worst frame (ms) | heap (MB) | DOM elements | max mounted | drag handler (ms) |
|---|---|---|---|---|---|---|---|---|
| 500 | | | | | | | | |
| 2,000 | | | | | | | | |
| 5,000 | | | | | | | | |

Display refresh rate (System Settings, Displays): ______ Hz. Mac model and macOS version: ______.

Pass: 5,000 cards average 60 fps or more (budget in `docs/02-tech-stack.md`). On a 60 Hz display the average cannot go above about 60; read 58 or more as meeting it and write down the refresh rate.

## B. Checklist (from spike S1)

Open "Benchmark: 5000 cards" without the benchmark variable (`pnpm --filter desktop tauri dev` with the same `NOTEBARN_DATA_DIR`).

| # | Check | How | Result (pass, fail, notes) |
|---|---|---|---|
| 1 | Trackpad pinch zooms about the fingers; two-finger scroll pans and does not zoom | Pinch in and out over a card; scroll in all directions | |
| 2 | No blurry or missing cards when zoomed out (WebKit layer rasterisation) | Press `-` until the zoom reads 40 %, then 30 % (cards switch to blocks drawn on the canvas below 35 %), pan around | |
| 3 | Connector lines and arrow heads are sharp on Retina | Zoom to 100 % and 200 %; compare a line with the card border beside it | |
| 4 | Memory stays steady | Activity Monitor, the Notebarn web content process: note memory, pan and zoom for 2 minutes, note again | before ____ MB, after ____ MB |
| 5 | Keyboard works the same | Tab into the canvas, arrows move between cards, Enter edits a card, Escape leaves, `+` `-` `0`, Shift+1 fits all | |
| 6 | Saved view comes back | Zoom and pan, quit the app, open it again and the canvas | |
| 7 | Images show | Image cards show a small two-colour picture, not "Image not available" | |

Run by: ______ Date: ______ Build or commit: ______
