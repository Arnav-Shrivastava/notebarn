# Phase 4 exit check (started in Stage C)

Prompt 4.9 will complete this file. Until then it holds what Stage C could not verify and a place for the founder's runs. A line that was not run says **not verified**.

## Saving exported files in the real desktop app (4.7-REQ-07, 4.7-ACC-05)

The exports save through the same Blob link and `download` attribute as the existing exports, which have only ever run in a browser. Steps: start the app with an empty `NOTEBARN_DATA_DIR`, open a canvas with a few cards, a section and a connector, choose **Export…** (toolbar or palette), and for each format press **Export**. Confirm a file appears in the Downloads folder (or wherever the webview puts it) and opens in another program: the PNG and the SVG in a browser or image viewer, the PDF in a PDF reader, the Markdown in any editor.

| Format | Windows (who, date) | macOS (who, date) |
|---|---|---|
| PNG | not verified | not verified |
| PDF | not verified | not verified |
| SVG | not verified | not verified |
| Markdown | not verified | not verified |

If a download produces no file, stop and decide whether to add `tauri-plugin-dialog` (MIT or Apache-2.0, maintained by the Tauri team) before changing the save method. The agent cannot press real buttons in the desktop app, so none of this was run.
