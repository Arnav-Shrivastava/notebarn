# Real drag check (Windows and macOS)

Run by the founder (tracker prerequisite F-5; rows 4.4-REQ-01, 4.4-ACC-01 and 4.4-ACC-05). The agent that built Stage B cannot press real mouse buttons in the desktop app, so **nothing below has been run**: every result is empty. The Playwright suite (`canvas-sources.spec.ts`) drags in Chromium, with real HTML5 drags where Chromium can make them and with synthetic events elsewhere. Neither is the Windows WebView2 or the macOS WKWebView, which is the point of this check.

Why it matters: Tauri leaves its own file-drop handler on by default, and its documentation says that has to be off for HTML5 drag and drop in the frontend on Windows. Stage B turned it off (`dragDropEnabled: false` in `tauri.conf.json`). Before that change, no drag in the app had ever run in the real Windows webview.

## Set up a throwaway library

```bash
export NOTEBARN_DATA_DIR="$HOME/notebarn-drag-check"   # an empty folder; never your real library
mkdir -p "$NOTEBARN_DATA_DIR"
pnpm --filter desktop tauri dev
```

On Windows PowerShell: `$env:NOTEBARN_DATA_DIR = "$HOME\notebarn-drag-check"` first.

In the app, choose "Load sample data" on the welcome screen (or import one paper that has a PDF), open its PDF and make five highlights on different pages, one of them an area capture. Create a canvas called "Drag check".

## A. Before anything else: do the Phase 3 drags still work? (rows 4.4-REQ-01 and 4.4-ACC-05)

Do each with the real mouse.

| # | Step | Expected | Windows | macOS |
|---|---|---|---|---|
| 1 | Open a page. Open a PDF. In the PDF's annotation list drag one highlight into the page's body | A quote block with the highlight's text and a citation chip appears where it was dropped | | |
| 2 | Open three tabs. Drag the last tab to the front of the tab bar | The tab moves and stays there | | |
| 3 | In the sidebar, drag a page onto another page (to nest it), then onto the gap above it | It nests, then moves above | | |
| 4 | In the library, use Add item then PDF file, and pick a PDF from the file dialog | The paper is added with its PDF (Tauri's file-drop is off, so the file picker is the way in) | | |

If any of 1 to 4 fails, **stop** and tell the agent which one and on which OS: the setting change broke something.

## B. The headline: a highlight from the reader onto a canvas (row 4.4-ACC-01)

1. Open the paper's PDF tab. Right-click its tab, choose **Open beside…**, type "Drag check", press Enter. The canvas appears on the right with a divider.
2. Open the annotation list in the reader (the button at the top right of the reader). Drag one highlight from the list onto the canvas.
3. Click a highlight on the PDF page so a small grip appears at the end of it. Drag the grip onto the canvas.

| # | Step | Expected | Windows | macOS |
|---|---|---|---|---|
| 5 | Drag a highlight from the annotation list onto the canvas | A dashed outline follows the pointer; on release one highlight card appears where you dropped it, with the quote, a "p. N" chip and the paper's author and year | | |
| 6 | Drag the grip on a highlight on the PDF page onto the canvas | The same card appears. Selecting text on the page still works as before | | |
| 7 | Press Ctrl+Z (Cmd+Z) on the canvas | The card goes away in one step; Ctrl+Shift+Z brings it back | | |
| 8 | Click the "p. N" chip on a card | The PDF on the left jumps to that page with the highlight selected | | |

## C. The other sources

| # | Step | Expected | Windows | macOS |
|---|---|---|---|---|
| 9 | Library: drag a paper's table row onto the canvas | A paper card appears (use Open beside with the library tab) | | |
| 10 | Library, board view: drag a card's small grip (top right of the card) onto the canvas; the card itself still moves between columns | A paper card appears; the board drag still works | | |
| 11 | Library, gallery view: drag a card onto the canvas | A paper card appears | | |
| 12 | Sidebar: drag a page onto the canvas | A page card appears. The same drag still reorders pages in the sidebar | | |
| 13 | Drag an image file from the desktop onto the canvas | An image card appears, or, if the webview does not pass file drops through, nothing happens and nothing breaks. Write which | | |

## D. Record

| Field | Value |
|---|---|
| Who ran it | |
| Date | |
| OS and version | |
| Build (`git rev-parse --short HEAD`, dev or release) | |
| WebView2 or WebKit version | |
| Anything that did not work, exactly as seen | |
