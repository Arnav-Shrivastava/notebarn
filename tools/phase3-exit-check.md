# Phase 3 exit check

**Phase:** 3, Editor and databases. **Branch:** `phase-3/stage-e`. **Date:** 2026-11-20.
**Environment:** Windows 11, Node 22, Rust 1.99, headless Chromium (Playwright), browser mock data layer for the UI tests, real SQLite for the Rust tests. No macOS run.

This is the checklist and what was measured. A number is a measurement. A line that says **not verified** means it was not run, and nothing here claims otherwise.

## Test totals (final state)

| Suite | Result |
|---|---|
| Rust (`cargo test`, 36 suites; fmt and clippy `-D warnings` clean) | 243 passed, 0 failed |
| Core unit tests (`vitest`) | 200 passed |
| Browser end-to-end (Playwright, one worker, whole suite) | 160 passed |
| Lint, format, typecheck | clean (one warning: `pdf.worker.min.mjs` is over the size limit, pre-existing) |

One e2e test failed in the last full run (the column-reorder test counted two new icon-only headers); it was fixed and its spec passes. Three other tests that type `@name` and press Enter (`research-bibliography`, `research-blocks` Markdown export, `editor-persistence`) each failed once in some run and passed on retry. Six runs of the bibliography and persistence specs each on `main` and on this branch gave 1 failing run of 6 on both, so it predates this branch; it is a race in the `@` mention menu (Enter pressed as results settle).

## 1. Typing latency in a 10,000-word page

Procedure: `editor.spec.ts`, "Performance Benchmark". Budget under 16 ms.

| Run | Average typing latency |
|---|---|
| Final run | **5.19 ms** |
| Earlier runs, this branch | 5.38, 5.40 ms |
| `main` (`archive@bd4a79f`), three runs | 6.04, 5.13, 5.33 ms |

**Met.** **Page open is not met on this machine today.** The same test measures opening the 10,000-word page; budget under 300 ms. This branch: 412 to 449 ms. `main`: 392 to 492 ms. Stage A recorded 257 ms. The test does not enforce the budget, so it passes. `main` is just as slow, so this branch did not cause it; the cause is not known (the dependency bumps merged in archive PR 44 and this machine are the candidates). Open question for the founder.

## 2. 10,000-row database scroll

Procedure: `database-perf.spec.ts`, production build, 340,000 px sweep out and back. Budget 60 fps.

| Measure | Result |
|---|---|
| Frame rate | **60.0 fps** (301 frames) |
| p95 / worst frame | 16.8 / 16.8 ms |
| Rows in the DOM | 39 |
| First rows | 88 ms |

Also measured this run: 20,001-reference library **57.4 fps** (58.1 to 60.2 in other runs; one worst frame of 50 ms), item opens in 16 ms; 5,000-node graph **59.7 fps**. **Met.**

## 3. Undo and redo

`undo-redo.spec.ts` (5 tests): stepping back and forward through separate edits, a new edit discarding what was undone, bringing back a deleted block and deleting it again, undo never changing another page, a fresh history after leaving and returning to a page. Database cell edits already had undo and redo tests.

**Found and fixed during this check:** Ctrl+Z did nothing in the page editor and nothing tested it. The Yjs document was destroyed in a cleanup effect (which clears the undo history's observers), and y-prosemirror destroys its history whenever Tiptap rebuilds plugin views. Fixed in `useBlockEditor.ts`; the five tests fail without the fix.

**Limits:** undo history is per page and per session; it is not kept across restarts and there is no workspace-wide undo stack. The roadmap says "across the workspace"; this is per page. **Partly met.**

## 4. Keyboard navigation

Covered by tests: slash menu and block keys, `Alt+Arrow` block reordering, title Enter into the editor, the table's keyboard navigation, board card dragging by keyboard, Quick Capture (Enter, Shift+Enter, Esc, arrows between types), the Inbox, the Trash confirmation, and Tab/Escape through the dialogs scanned by axe. Radix dialogs trap and restore focus.

**Not verified:** a person using only the keyboard across the whole app, start to finish, with a screen reader. The axe pass checks structure and names, not that every flow is comfortable by keyboard. **Partly met.**

## 5. Notion and Obsidian import fidelity

Fixtures are realistic but written by us; no real Notion export or Obsidian vault of a tester was available.

| Check | Result |
|---|---|
| Notion zip: hierarchy, folders, nested zips, `_all.csv` preferred | passes (unit and e2e) |
| Notion table: 8 columns typed (select, number, checkbox, url, multi-select, date, relation kept as text) | passes; the relation column is reported as unmapped |
| Row pages matched to rows; property lines removed from the body | passes |
| Links by path, by id and with the parent folder; unmatched links listed | passes; all links in the fixture matched |
| Images copied into pages (up to 5 MB); larger ones reported | passes for the small case; the over-limit warning is unit-tested only |
| Obsidian vault: folder note as parent, `.obsidian` skipped, canvas reported | passes |
| Obsidian frontmatter as a table, aliases, wikilinks nearest note first, embeds, callouts, tags kept as text | passes |
| Unhandled exceptions during import | 0 (`pageerror` is asserted empty) |
| Failed import | takes back what it made (rollback is in code; the failure path was exercised by a path bug that the e2e caught) |
| Export Markdown then re-import it as a vault | every link resolves |
| 331 pages and a 1,000-row table | **1.2 to 1.4 s** in the browser preview. This does not measure the Rust database. |

The 5,000-item Zotero criterion belongs to Phase 2. **Not verified:** a large real Notion workspace; Notion databases with views, relations, rollups and formulas (kept as text); non-Latin names and deeply nested exports.

## 6. Accessibility (axe-core)

`accessibility.spec.ts`, WCAG 2.1 A and AA, light and dark: the editor, Tasks table, board and timeline, Quick Capture, Inbox, template gallery, Trash, Settings (import and reminders tabs), the daily calendar, and the welcome dialog. **0 violations in all 11 scans**, after fixing what the first run found: tertiary text contrast (2.9:1 to 4.7:1), dark-mode accent (4.4:1), missing tree, tab, grid and group roles, a menu button inside a tab list, a drag-announcement region inside the grid, and names that did not contain their visible text. Automated checks catch roughly a third of accessibility problems; this is not a substitute for testing with assistive technology.

## 7. Prompt 3.8 acceptance

| Criterion | Result |
|---|---|
| Quick Capture opens by hotkey, captures a note, closes in under 500 ms | The window is created hidden at start-up and the shell registers the shortcut with no error. Enter to saved-and-hidden: median **1.4 ms**, worst 2.5 ms (browser preview, 10 captures); storing a capture in Rust 0.18 ms. **The hotkey press and the real window opening were not exercised:** this session denies synthetic keyboard input (`SendKeys` access denied). Not verified. |
| A task reminder triggers a local notification | Real desktop app started against a throwaway data folder on Windows 11: migrations 1 to 14 applied, no warnings logged. A task due in 10 seconds with a 0-minute reminder was recorded as sent 11 seconds after it was due (a 15-second check cycle), with no error from the notification call. **A toast was not seen on screen.** Not fully verified. |
| First-time user: onboarding, BibTeX import, literature review table, PDF in under 10 minutes | **Not run.** Needs real testers. Protocol: `docs/user-tests/phase3.md`. |

## 8. Other checks from the Pause-and-verify lists

- Clearing sample data removes only sample records; the user's own page, task and sub-page survive (Rust and browser tests).
- Typecheck, lint and format: clean. Rust tests, fmt and clippy: clean. Browser tests: 160 passed.
- Zero data-loss bugs: none known in import, editing or database operations. Hard deletes exist only for items already in the Trash, sample data (confirmed) and the optional automatic purge (backup first).

## Not done or not verified

- Hotkey, window and system notification on a real desktop session; macOS in general.
- The first-ten-minutes user test and the 15 interviews.
- A real large Notion or Obsidian library.
- The roadmap's "built-in databases: Highlights, Notes" (only References, Projects and Tasks are built-in databases).
