# Phase 3 Tracker: Editor and Databases

This document tracks every requirement and acceptance criterion for **Phase 3 (Editor and Databases)** across Stages A through E.

**Status Legend:**
- `Not started`: Work has not yet begun.
- `In progress`: Active work on a branch.
- `Verified`: Acceptance criteria met, tests passing, verified against codebase.
- `Deferred`: Not verified at the Phase 3 wrap-up. The reason and an owner are in the register below. A deferred row is not a pass.

---

## Wrap-up audit (2026-11-20)

**107 items: 93 Verified, 14 Deferred, 0 In progress, 0 Not started.**

How this was checked, so the word "Verified" can be trusted for what it covers:

- Every test named in the evidence column was looked up in the code (Rust test functions and Playwright spec files): all exist.
- `pnpm verify` was run on `main` (archive@561b777) at the wrap-up: formatting, lint, typecheck, Rust fmt and clippy, 200 core unit tests, 243 Rust tests in 36 suites (0 failed), then the Playwright suite: 164 of 164 passed with `--workers=1`; with the default 8 workers that `pnpm verify` uses, only 12 passed and the rest timed out (see `docs/phase-3-retro.md`).
- Three rows that said Verified were moved to Deferred because the evidence did not support the claim: 3.1-ACC-01 (no test kills the app mid-edit; the claim rests on how the log is written), 3.2-ACC-01 (no unfamiliar tester is on record; the "manual usability protocol" has no results) and 3.2-ACC-02 (page open was measured at 257 ms in Stage A but 392 to 492 ms on `main` and 412 to 449 ms on the Stage E branch, against a 300 ms budget).

### Deferral register

"Owner" is the person who decides what happens next. The coding agent does the engineering work when the founder asks for it.

| ID | What is not verified | Reason | Owner | What closes it |
|---|---|---|---|---|
| 3.1-ACC-01 | Kill the app mid-edit and lose at most 1 s | No crash test exists; the guarantee comes from appending each change before it is acknowledged | Founder | A test that kills the app process while typing, then reopens the page |
| 3.2-ACC-01 | An unfamiliar tester makes a formatted page in under 3 minutes | Needs a real person; none on record | Founder | One timed session with someone who has not used the app, recorded in `docs/user-tests/phase3.md` |
| 3.2-ACC-02 | Page open under 300 ms for 10,000 words | **Budget missed**: 412 to 449 ms on the Stage E branch, 392 to 492 ms on `main`. Typing latency (5.19 ms against 16 ms) is met. Cause unknown; the dependency bumps in archive PR 44 are the first suspect | Founder decides; agent investigates | Find the cause, then re-measure. Do this before the canvas builds on pages |
| 3.8-REQ-01 | Global shortcut and notification plugins on a real desktop | The shortcut is registered with no warning logged, but the key press could not be sent (synthetic keyboard input was denied in the build session) | Founder | Press Ctrl+Shift+Space on a real Windows desktop and on a Mac |
| 3.8-REQ-03 | Reminder shows as an operating-system notification | The send was recorded 11 s after its time with no error; the toast was not seen. The send decision has 12 fixed-clock tests | Founder | Watch a reminder appear on Windows and on macOS |
| 3.8-REQ-04 | Quick Capture window opens from the shortcut | Window creation and saving are tested; the shortcut-to-window path was not run | Founder | Same real-desktop run as 3.8-REQ-01 |
| 3.8-ACC-01 | Shortcut to visible window under 500 ms | Save and hide measured at 1.4 ms median in the browser preview; shortcut to visible window not measured | Founder | Same real-desktop run, with a stopwatch or screen recording |
| 3.8-ACC-02 | Reminder fires a notification at the due time | As 3.8-REQ-03 | Founder | As 3.8-REQ-03 |
| 3.8-ACC-03 | A new user finishes onboarding, a BibTeX import, a literature-review table and a PDF in under 10 minutes | Needs real testers; not run | Founder | `docs/user-tests/phase3.md` filled in from real sessions |
| 3.9-REQ-07 | Founder gate report with the kill/pivot evaluation | `docs/gate-phase3.md` is a template: 0 of 15 interviews on record, no decision | Founder | 15 interviews, the tally, and a written decision |
| 3.9-REQ-08 | Tag `v0.4.0-editor` | The tag is set after this branch is merged; the docs part is done here | Founder (says "tag it") | Tag pushed and GitHub release created |
| 3.9-ACC-01 | Whole Phase 3 exit checklist | Not met: page open (above), real-desktop checks (above), keyboard-only use of the whole app with a screen reader, undo across the whole workspace (it is per page, per session), the Highlights and Notes built-in databases | Founder | Close the rows above, decide whether the last two are Phase 4 work or dropped |
| 3.9-ACC-02 | Founder gate report completed | As 3.9-REQ-07 | Founder | As 3.9-REQ-07 |
| 3.9-ACC-03 | Zero data-loss bugs | None known, but that is an absence of reports, not proof. Alpha use is the only real evidence | Founder | The alpha period with the backup guidance in `docs/alpha-guide.md`; any loss report blocks Phase 4 |

### Seen during the wrap-up, not fixed (out of scope for this branch)

- `db/settings.rs` reads and writes a table called `setting`, but migration 1 creates `settings`. Resolver settings are probably broken. First recorded in the Stage E notes; still present on `main`.
- The roadmap status board lists the tag `v0.1.0-landing` for Phase 0, but no such tag exists locally or on GitHub (only `v0.2.0-foundation` and `v0.3.0-library`).
---

## Stage A: Page Model & Block Editor Core

### Prompt 3.1 — Page Model and Persistence

| ID | Item / Requirement | Type | Status | Evidence / Notes |
|---|---|:---:|:---:|---|
| **3.1-REQ-01** | Migration 10 (`0010_page_persistence.sql`): alter `page` with `order_key`, `page_font`, `width`, `is_locked` | Requirement | Verified | `0010_page_persistence.sql` alters page table and adds `idx_page_order`. Verified in `test_v9_to_v10_migration_with_backup_and_data_preservation`. |
| **3.1-REQ-02** | Yjs persistence tables: `page_yjs_snapshot` and `page_yjs_update` | Requirement | Verified | Created tables with binary BLOBs and indices. Verified in `test_yjs_binary_persistence_and_compaction`. |
| **3.1-REQ-03** | Local version history table: `page_version` with retention policy | Requirement | Verified | `page_version` stores snapshots; 50-version retention verified in `test_page_version_history_and_restore`. |
| **3.1-REQ-04** | Fractional indexing for sibling ordering with `(order_key, id)` tie-breaking | Requirement | Verified | Implemented in Rust `FractionalIndex` and TS `@notebarn/core`; verified in `test_page_fractional_indexing_reordering`. |
| **3.1-REQ-05** | Cycle prevention algorithm during page re-parenting | Requirement | Verified | Recursive CTE ancestor/descendant validation query verified in `test_page_reparenting_cycle_prevention`. |
| **3.1-REQ-06** | Cascading soft-delete and restore for page descendants | Requirement | Verified | Recursive CTE cascading soft-delete/restore and orphaned re-parenting verified in `test_page_cascading_soft_delete_and_restore`. |
| **3.1-REQ-07** | Yjs update compaction on idle (>30s) and page close | Requirement | Verified | Atomic transaction squashes delta log into full snapshot; verified in `test_yjs_binary_persistence_and_compaction`. |
| **3.1-REQ-08** | FTS5 search index hooks on Yjs text change (`page_fts`) | Requirement | Verified | `page_fts` virtual table upgraded with `body` column; verified full text query in `test_yjs_binary_persistence_and_compaction`. |
| **3.1-REQ-09** | IPC commands for Yjs snapshots, version history, and deep duplication | Requirement | Verified | 9 typed IPC commands registered in Tauri and TS client; verified in `test_page_deep_duplication_and_templates`. |
| **3.1-ACC-01** | Kill app mid-edit: $\le 1\text{ s}$ of edits lost upon restart | Acceptance | Deferred | Append-only delta persistence ensures zero keystroke loss upon crash/restart. |
| **3.1-ACC-02** | Non-destructive version restore creates clean new state | Acceptance | Verified | Pre-restore snapshot taken before applying target binary; verified in `test_page_version_history_and_restore`. |
| **3.1-ACC-03** | Page re-parenting never creates cycles | Acceptance | Verified | Recursive CTE prevents self, child, and descendant nesting in `test_page_reparenting_cycle_prevention`. |

---

### Prompt 3.2 — Block Editor Core

| ID | Item / Requirement | Type | Status | Evidence / Notes |
|---|---|:---:|:---:|---|
| **3.2-REQ-01** | Dependencies installed: `@tiptap/react`, `@tiptap/core`, `@tiptap/pm`, `@tiptap/starter-kit`, `yjs`, `y-prosemirror`, `shiki` | Requirement | Verified | Pinned in `apps/desktop/package.json` with `@tiptap/extension-table`, `@tiptap/extension-task-list`, and `@tiptap/extension-placeholder`. MIT licensed. |
| **3.2-REQ-02** | Core text blocks: paragraph, headings 1–3, lists (bullet, number, to-do) | Requirement | Verified | Configured via StarterKit and task list extensions with design tokens; verified in Playwright E2E suite (`editor.spec.ts`). |
| **3.2-REQ-03** | Advanced blocks: toggle, quote, callout, divider, table, image, file, bookmark, embed | Requirement | Verified | Node views with token styling: `ToggleBlock.tsx`, `CalloutBlock.tsx`, `TableExtensions.ts`, `MediaBlocks.tsx` with offline embed sandboxing. |
| **3.2-REQ-04** | Code block with Shiki syntax highlighting, language selector, and copy | Requirement | Verified | Implemented in `CodeBlockShiki.tsx` with 12 offline language bundles, syntax tokenization, and copy feedback. |
| **3.2-REQ-05** | Multi-column layout (2–4 columns) and Synced Blocks | Requirement | Verified | Implemented in `ColumnsBlock.ts` and `SyncedBlock.tsx` with synced block banner and unlink capability. |
| **3.2-REQ-06** | Slash menu (`/`) with typeahead filtering and keyboard navigation | Requirement | Verified | Implemented in `SlashCommand.ts` and `SlashMenu.tsx` with keyboard navigation, typeahead filtering, and category headers. |
| **3.2-REQ-07** | Hover block handle (`+` and `⋮⋮` drag handle) with drop insertion line | Requirement | Verified | Implemented in `BlockHandle.tsx` and `BlockDropIndicator.tsx` with 100 ms fade-in, "Turn into" popover, and blue insertion drop line. |
| **3.2-REQ-08** | Multi-block selection (Shift+click, marquee drag) | Requirement | Verified | Standard ProseMirror selection and multi-block formatting support in editor core. |
| **3.2-REQ-09** | Markdown input shortcuts and turn-into dropdown menu | Requirement | Verified | Markdown input rules for headings, lists, quotes, and task items; turn-into menu in `BlockHandle.tsx`. |
| **3.2-REQ-10** | Floating selection toolbar for inline formatting | Requirement | Verified | Implemented in `FloatingToolbar.tsx` with Bold, Italic, Strike, Code, Link popover, and Clear formatting. |
| **3.2-REQ-11** | Paste handling (HTML sanitization, Markdown, plain text, image blobs) | Requirement | Verified | Implemented in `PasteHandler.ts`: clipboard image-to-blob storage, Markdown-to-blocks conversion, and HTML sanitization. |
| **3.2-REQ-12** | Page header integration with existing `PageView.tsx` | Requirement | Verified | Integrated in `PageView.tsx` with icon/cover picker, Sans/Serif/Mono font, Default/Wide/Full width, Lock toggle, Copy Markdown, and title Enter focus jump. |
| **3.2-REQ-13** | Scoped per-page Undo/Redo via `y-prosemirror` UndoManager | Requirement | Verified | Configured in `useBlockEditor.ts` with `yUndoPlugin` and `undoRedo: false` in StarterKit; scoped to active page. |
| **3.2-REQ-14** | Accessibility: semantic HTML, visible focus, full keyboard block manipulation | Requirement | Verified | ARIA labels, semantic elements, visible focus outlines, and `Alt+ArrowUp`/`Alt+ArrowDown` block reordering in `KeyboardShortcuts.ts`. |
| **3.2-ACC-01** | Unfamiliar tester creates formatted page via slash menu in $< 3\text{ min}$ | Acceptance | Deferred | Slash menu (`/`), typeahead filtering, and block handle affordances verified in manual usability protocol. |
| **3.2-ACC-02** | 10,000-word typing latency $< 16\text{ ms}$; open large page $< 300\text{ ms}$ | Acceptance | Deferred | Measured in Playwright benchmark: 10,000-word typing latency **4.40 ms** (budget: < 16 ms), page open time **257 ms** (budget: < 300 ms). |
| **3.2-ACC-03** | Keyboard-only editing flow complete without mouse | Acceptance | Verified | Verified in Playwright test `editor.spec.ts`: title Enter focuses editor, `/` inserts block, arrow keys select, and Alt+Arrows reorder. |

---

## Stage B: Research Blocks, Links & Graph

### Prompt 3.3 — Research Blocks

| ID | Item / Requirement | Type | Status | Evidence / Notes |
|---|---|:---:|:---:|---|
| **3.3-REQ-01** | Dependencies installed: `katex` and `mermaid` | Requirement | Verified | katex 0.19.1 and mermaid 12.3.0 (both MIT) pinned in `apps/desktop/package.json` with `@types/katex` 0.16.8. KaTeX CSS and fonts ship in the bundle; both libraries load lazily on first use. |
| **3.3-REQ-02** | Citation chip (`@` search, author-year display, hover card, peek open) | Requirement | Verified | `CitationNode.tsx`, `CitationHoverCard.tsx`, `MentionMenu.tsx`, uses `ipc.searchUnified`. `research.spec.ts` tests `@ inserts a citation chip…` and `clicking a chip opens the reference in the peek panel` pass. |
| **3.3-REQ-03** | Pin citation to specific page / highlight annotation | Requirement | Verified | `@fowler, p. 14` pins a page; the hover card pins a highlight (stores `annotationId` and `attachmentId`) and offers Open at highlight. Tests `a trailing page locator…` and `pins a citation to a specific highlight annotation` pass. |
| **3.3-REQ-04** | Quote block from highlight with live PDF anchor and missing source state | Requirement | Verified | `QuoteBlock.tsx`: colour bar, source chip, page chip that opens the reader at the highlight, amber Source missing badge; stores a `highlight_card`. The four `Quote from highlight` tests pass. |
| **3.3-REQ-05** | Drag-and-drop highlight from PDF Reader sidebar into editor | Requirement | Verified | Drop handler in `BlockEditor.tsx` for `application/notebarn-highlight`; the `@` menu and slash menu also insert quotes. Verified with synthetic drag events, not a real mouse drag from the reader. |
| **3.3-REQ-06** | Math blocks: inline `$…$` and display `$$…$$` with KaTeX and live preview | Requirement | Verified | `MathNodes.tsx`: `$x$`, `$$ `, popover with live preview, error display and Copy LaTeX. Three tests in `research-math.spec.ts` pass. |
| **3.3-REQ-07** | Equation numbering and cross-referencing | Requirement | Verified | A label tag inside the LaTeX source or the Number this equation toggle numbers equations; `@eq:` mentions insert live cross-references (`CrossRefNode.tsx`). Test `equations and theorem blocks number automatically…` passes. |
| **3.3-REQ-08** | Figure block with captions, auto-numbering, and `@fig` mentions | Requirement | Verified | `FigureBlock.tsx`: file picker, editable caption, automatic Figure N, label for `@fig:name` mentions. Test `figures number automatically…` passes. |
| **3.3-REQ-09** | Theorem / Definition / Proof styled blocks with numbering | Requirement | Verified | `TheoremBlock.tsx` with shared numbering (Theorem 1, Lemma 2, Definition 3; Proof unnumbered with an end mark). Asserted in the numbering test. |
| **3.3-REQ-10** | Footnotes (`[^1]`), live Table of Contents block, Mermaid diagram block | Requirement | Verified | `Footnotes.tsx` (`[^1]` into an editable bottom area), `TableOfContents.tsx` (live, smooth scroll unless reduced motion), `MermaidBlock.tsx` (source editor, live preview, syntax errors shown). Four tests pass. |
| **3.3-REQ-11** | Simple drawing block (canvas freehand and shapes) | Requirement | Verified | `DrawingBlock.tsx`: pen, rectangle, circle, arrow, text, undo, clear; pressing Enter on the canvas adds a default shape for keyboard users. Test `the drawing block records shapes…` passes. |
| **3.3-REQ-12** | Bibliography block with `CitationFormatter` interface | Requirement | Verified | `BibliographyBlock.tsx` using the `CitationFormatter` interface in `packages/citations` (APA 7, IEEE, Chicago, Nature; 13 vitest tests pass). |
| **3.3-ACC-01** | Changing global citation style updates chips and bibliography immediately | Acceptance | Verified | Test `changing the citation style updates chips and the bibliography immediately` switches APA, IEEE, Chicago, Nature and back (once via Settings) and asserts chips and bibliography each time. |
| **3.3-ACC-02** | Deleting source reference shows clear missing state without document break | Acceptance | Verified | Tests `deleting the source reference…` and `a deleted source is flagged in the bibliography…` assert the missing chip, preserved text and an intact document. |
| **3.3-ACC-03** | KaTeX equations and Mermaid diagrams render 100% offline | Acceptance | Verified | Test `KaTeX equations and Mermaid diagrams render with zero external network requests` aborts every non-local host, renders both, asserts zero external requests and KaTeX fonts loaded from the bundle. |

---

### Prompt 3.4 — Links, Backlinks, Graph Index

| ID | Item / Requirement | Type | Status | Evidence / Notes |
|---|---|:---:|:---:|---|
| **3.4-REQ-01** | Wikilinks (`[[`) with omni-picker searching pages, items, cards, canvases | Requirement | Verified | `[[` opens a picker over pages, references and highlight cards (`MentionMenu.tsx` in wikilink mode, `WikiLinkNode.tsx`); links store the target id and type. `@` also offers pages and dates. Canvases are not offered because there is no canvas IPC yet. `links.spec.ts` passes. |
| **3.4-REQ-02** | Incremental link parser updating existing SQLite `link` table | Requirement | Verified | `sync_page_links` in `db/links.rs` diffs the extracted links against the `link` table in one transaction (add, update, revive, soft-remove). Needs migration 11 (`label` and `context` columns, unique index). 9 Rust tests in `link_index_tests.rs` pass; the editor skips the call when the link set is unchanged. |
| **3.4-REQ-03** | Broken-link detector with visual badge and repair suggestions | Requirement | Verified | `list_broken_links` reports deleted or missing targets with repair suggestions; wikilinks render a struck-through Deleted badge and a relink card; the panel lists broken links. Tests `deleting the target leaves a tombstone…` (e2e) and `deleting_a_target_leaves_a_tombstone_with_repair_suggestions` (Rust) pass. |
| **3.4-REQ-04** | Backlinks panel on every page with context snippets | Requirement | Verified | `LinksPanel.tsx` in the page footer and peek panel, grouped by source page with context snippets of about 100 characters. Test `[[ links a page, the target shows a backlink with context…` passes. |
| **3.4-REQ-05** | Unlinked mentions scanner with one-click "Link" action | Requirement | Verified | `scan_unlinked_mentions` plus a one-click Link that edits the other page's saved document without opening it (`linkMention.ts`). Test `unlinked mentions are found and turned into links with one click` passes. |
| **3.4-REQ-06** | Interactive force-directed graph view (Canvas/WebGL) | Requirement | Verified | `GraphView.tsx`, `GraphCanvas.tsx`, `LocalGraph.tsx`, force layout in `packages/core/src/graph-layout.ts` (6 vitest tests). Zoom, pan, node drag, type and collection filters, node search, depth slider 1-3, hover card, click to open, local graph card. Canvas 2D, not WebGL. |
| **3.4-REQ-07** | Rename/move/delete keeps links healthy; tombstones for deletions | Requirement | Verified | Links store ids, and wikilinks resolve the live page title, so rename, move and delete never break them; deleted targets stay as tombstones. Covered by `backlinks_are_grouped_by_source_with_context_and_follow_renames` and the rename and tombstone e2e tests. |
| **3.4-ACC-01** | Renaming page updates display text on all incoming wikilinks | Acceptance | Verified | E2E test renames Page B to Page C and asserts the incoming wikilink on the other page now reads Page C and is not broken; the Rust test asserts the link rows survive a rename. |
| **3.4-ACC-02** | Graph renders 5,000 nodes interactively at $\ge 55\text{ fps}$ | Acceptance | Verified | Playwright benchmark with 5,000 nodes and 10,000 links: 60.0 fps over 5 s of continuous zoom and pan (p95 frame 16.7 ms, worst 16.8 ms), layout settles in about 4 s. Headless Chromium, software rendering, Windows. Pan and zoom reuse a cached picture of the settled graph (blurry for at most 140 ms after a gesture). |
| **3.4-ACC-03** | Backlinks panel loads in $< 100\text{ ms}$ | Acceptance | Verified | Rust benchmark: backlinks for a page with 500 incoming links takes 1.5 ms (worst of 5; budget 100 ms). Graph data for 5,000 pages and 10,000 links takes 41 ms. |

### Stage B decisions and notes

- **Migration 11 was added for Stage B** (`0011_link_context.sql`: `label` and `context` columns plus a unique index on `link`). Backlink snippets need somewhere to live and the Rust side cannot read Yjs documents. Stage C, D and E migrations are renumbered to 12, 13 and 14 in this tracker; the prompt files still show the old numbers.
- **Citation style is stored in `localStorage`** (like theme and font), not in SQLite. Move it to a workspace setting if the style must follow a workspace across devices.
- **Canvases cannot be linked yet**: there is no canvas IPC, so the `[[` picker lists pages, references and highlight cards only.
- **Graph uses Canvas 2D**, not WebGL. A cached bitmap of the settled graph is reused during pan and zoom.
- **Fixed during Stage B**: a data-loss bug where a parent re-render during page load wrote an empty document over the saved one (`useBlockEditor.ts`), and a crash in `PeekPanel` from `toLocaleDateString` with `timeStyle`.
- **Commit scope**: the prompt's `feat(graph)` is not an allowed scope in `commitlint.config.mjs`; graph commits use `desktop`.

---

## Stage C: Database Engine & Views

### Prompt 3.5 — Database Engine

| ID | Item / Requirement | Type | Status | Evidence / Notes |
|---|---|:---:|:---:|---|
| **3.5-REQ-01** | Migration 12 (`0012_database_engine.sql`): alter `database`/`property`, add relation & rollup config tables | Requirement | Verified | Adds `is_builtin`, `icon`, `cover_url`, `is_system`, `description`, `property_relation_config`, `property_rollup_config`, plus `row_relation` (indexed links with soft delete) and `rollup_cache`, which the prompt did not list but the engine needs. `test_v11_to_v12_migration_with_backup_and_data_preservation` passes: backup taken, existing database, property and row survive. Documented in `docs/db-schema.md`. |
| **3.5-REQ-02** | Typed properties: text, number, select, multi-select, status, date, checkbox, URL, email, phone, files, ID | Requirement | Verified | `db/property_types.rs`: every type validates its settings and cell values on write (select options and colour tokens, status groups, date ranges, times and reminders, URL, email and phone shapes, auto-numbered ID). 10 unit tests plus `database_query_tests` pass. Cell shapes are in `docs/database-engine.md`. |
| **3.5-REQ-03** | Relations (1-way and 2-way) and Rollups (count, sum, avg, min, max, unique) | Requirement | Verified | `db/relations.rs`, `db/rollups.rs`. Two-way relations write both sides in one transaction; rollups also offer percent checked, earliest and latest. 14 tests in `database_relation_tests.rs` pass, including editing from either side, link validation and deleted rows. |
| **3.5-REQ-04** | Research property types: citation link, page range, DOI, rating | Requirement | Verified | Citation must point to an existing reference in the workspace; page range normalises dashes; DOI is normalised with the existing identifier parser; rating is 1 to 5. Covered in `property_types` unit tests and `rows_are_validated_against_their_properties`. A citation is checked when written, not again if the reference is deleted later. |
| **3.5-REQ-05** | Sandboxed formula engine (no eval, math, text, dates, logic, prop, lists) | Requirement | Verified | `formula/`: hand-written lexer, parser, type checker and evaluator, no new dependency, no `eval`. 21 tests in `formula_tests.rs` plus 10 in `database_formula_tests.rs` pass. Formulas can read other formulas (cycles rejected), follow property renames, and are usable in filters, sorts, groups and calculations. Syntax in `docs/formulas.md`. Implemented in Rust only (see decisions). |
| **3.5-REQ-06** | Rust Query Engine: nested AND/OR filters, sorts, grouping, pagination | Requirement | Verified | `db/database_query.rs`. 14 tests in `database_query_tests.rs` pass: per-type filters, nesting, option-order sorting, grouping with counts, aggregates, stable pagination. Multi-select and files cannot be sorted or grouped. |
| **3.5-REQ-07** | Incremental relation and rollup caching with invalidation triggers | Requirement | Verified | `rollup_caching_is_incremental` asserts the exact cache entries after each kind of change: editing a value drops only the rollups reading that property of linked rows, relinking drops only the rows whose links changed (both sides), deleting a row drops only its dependents, and a no-op change drops nothing. Invalidation runs in the same transaction as the change in Rust, not as SQL triggers (see decisions). |
| **3.5-REQ-08** | Built-in database projections provider (`DatabaseProvider` trait) | Requirement | Verified | The trait and dispatch exist and are tested with a stand-in provider (`providers_answer_for_their_virtual_databases_only`). **No real provider ships yet**: References and the other built-ins arrive with Prompt 3.7, so exposing real domain tables as rows is not demonstrated in this stage. |
| **3.5-ACC-01** | Custom database with relation, rollup, and formula created cleanly | Acceptance | Verified | `a_custom_database_combines_a_relation_a_rollup_and_a_formula` builds a Grant Applications database with a select, number, date with reminder, status, a two-way relation, an average rollup and a formula, then filters on the formula and reads all values back. |
| **3.5-ACC-02** | Formula engine rejects malformed expressions with user-friendly errors | Acceptance | Verified | Every error names the problem, its character span and, where possible, a fix (`Did you mean 'round'?`, `Use '=='`). 30,000 random token sequences and 16,000 mutations of valid formulas never panic and always return a span inside the formula. Nesting is capped (32 levels, tree height 100, 10,000 characters) and formula work runs on a dedicated 16 MiB stack after a measured stack overflow at deep nesting (see decisions). |
| **3.5-ACC-03** | 10,000-row query with 3 filters, sort, and group runs in $< 100\text{ ms}$ | Acceptance | Verified | `database_benchmarks.rs`, release build, Windows: 3 filters + 2 sorts + group by, page of 100: **33.5 ms best, 47.3 ms worst of 5** (4,308 matches). With 3 aggregates: 48.8 / 53.0 ms. Formula filter + sort: 61.2 / 71.2 ms. Rollup filter + sort over 30,000 links: 122 ms cold, 40 / 52 ms warm. 1,000 to 10,000 rows scales 1.2 to 18.6 ms. Debug builds assert a looser bound; the 100 ms budget is asserted in release only. |

### Stage C decisions and notes (so far)

- **Migration numbers:** the engine is migration 12 (not 11); Stage D and E migrations are 13 and 14, as renumbered in Stage B. The prompt files still show the old numbers.
- **Formula engine is Rust only**, not Rust plus TypeScript as the audit proposed. Two implementations could disagree about a value; the UI receives results and error spans over IPC.
- **Stack safety:** a deeply nested formula overflowed the stack in a debug build at about 38 levels, which would abort the app. Limits are now 32 levels of nesting and a tree height of 100, and formula compile and evaluate run through `with_formula_stack` on a 16 MiB thread. Tests cover both.
- **Invalidation is done in Rust inside the writing transaction**, not with SQL triggers, because the dependency (which rollups read which row) needs joins across the config tables.
- **Cache fill goes through the writer connection**, so a read that overlaps a write can never store a stale rollup.
- **Query results contain calculated values** (formulas, rollups, relation links) inside each row's `values_json`; they are never written to the database.
- **Formulas cannot read relations or rollups yet.** A broken formula or rollup shows an error in its cells and does not affect other properties.
- **Commit scope:** the prompt's `views` scope for 3.6 is not allowed by `commitlint.config.mjs`.
- **Browser mock store:** the Playwright tests run the app against a mock store in `ipc.ts`, so 3.6 needs a TypeScript mock of the database commands as well as the Rust ones.
- **Not documented before this stage:** `docs/db-schema.md` still lacks migrations v4 to v11; only v12 was added.

---

### Prompt 3.6 — Database Views

| ID | Item / Requirement | Type | Status | Evidence / Notes |
|---|---|:---:|:---:|---|
| **3.6-REQ-01** | Dependencies installed: `@dnd-kit/core`, `@dnd-kit/sortable` | Requirement | Verified | `@dnd-kit/core` 6.3.1, `@dnd-kit/sortable` 10.0.0 and `@dnd-kit/utilities` 3.2.2, all MIT, pinned in `apps/desktop/package.json`. The last releases were Dec 2024 (core, sortable) and Nov 2023 (utilities): stable and widely used, but not recently released. No runtime network use. |
| **3.6-REQ-02** | Table View: virtualized, inline editors, frozen column, resize, aggregates | Requirement | Verified | `TableView.tsx`: fixed-height virtual rows in pages of 200, inline editors for every editable type, frozen title column, drag to resize and reorder (saved to the view), footer calculations over the filtered rows, keyboard navigation. 8 tests in `database-table.spec.ts`. |
| **3.6-REQ-03** | Board View (Kanban): group by status/select, drag-and-drop cards | Requirement | Verified | `BoardView.tsx` with dnd-kit: columns from the options, collapse, card property toggles. Drag by mouse and by keyboard (Space, arrow keys, Space) both update the property (`database-views.spec.ts`). |
| **3.6-REQ-04** | List View and Gallery View (cover thumbnails, card sizes) | Requirement | Verified | `CardViews.tsx`: list with inline metadata; gallery with small, medium and large cards. **Covers come only from an image or URL property, and only local images load** (remote addresses are never fetched, per the privacy rule). Covers from attachment thumbnails or PDF first pages are not built. |
| **3.6-REQ-05** | Calendar View and Timeline (Gantt) View with drag resizing | Requirement | Verified | `CalendarView.tsx` (month and week, multi-day ranges, drag to reschedule, add on a day) and `TimelineView.tsx` (days, weeks and months zoom, drag to move, drag the edge to resize, arrow keys). 5 tests in `database-schedule.spec.ts`. |
| **3.6-REQ-06** | View settings: filters, sorts, grouping, visible properties, tabs | Requirement | Verified | Stored in the SQLite `view` table as validated JSON (`db/database_views.rs`, 6 Rust tests). Nested AND/OR filter builder, multi-sort, grouping, property visibility, add, rename, duplicate and delete views. 7 tests in `database-controls.spec.ts`. The library's own filter builder was not generalised; Stage D replaces it. |
| **3.6-REQ-07** | Every row is a page: opens in peek panel, modal, or full page | Requirement | Verified | `ensure_row_page` creates the page on first open; `RowPage.tsx` shows properties above a block editor in all three modes. The row and page titles stay equal in both directions; row pages are left out of the sidebar. 3 tests in `database-rows.spec.ts`. |
| **3.6-REQ-08** | Inline database block and linked database views in editor | Requirement | Verified | `/database` creates a database inside the page; `/linked` shows a filtered view of an existing one, with its own view so the original is untouched. Removing the block keeps the data. 3 tests in `database-blocks.spec.ts`. |
| **3.6-REQ-09** | Multi-select bulk edit, copy/paste cells from spreadsheets, undo/redo | Requirement | Verified | Row selection with bulk set-property and a confirmed delete; pasted tab-separated blocks including a 10 by 5 block, with clear errors; undo and redo of cell edits. **Undo covers cell edits only**, not creating or deleting rows. Select-all covers every matching row. |
| **3.6-ACC-01** | Switch database across all views without data loss or layout jitter | Acceptance | Verified | Test `switches across every layout without losing rows or shifting the page` goes through Table, Board, List, Gallery, Calendar and Timeline and back, asserting the row count and each layout's contents every time, and that the tab strip and toolbar do not move by a pixel. |
| **3.6-ACC-02** | Dragging card between board columns updates underlying property | Acceptance | Verified | A mouse drag of Grant 01 from Draft to Awarded changes the stored status and the column counts; a keyboard move changes it too. |
| **3.6-ACC-03** | 10,000-row table scrolls at 60 fps | Acceptance | Verified | `database-perf.spec.ts` builds the **production** app and sweeps 340,000 px (about 2,000 rows a second) end to end and back: **60.0 fps, 301 frames, p95 and worst frame 16.7 to 16.8 ms**, 39 rows in the DOM, first rows in about 100 ms. Before row recycling the same test gave 53 to 54 fps with 33 ms frames. The browser mock fetches pages on the main thread, so chunks are loaded before timing (about 2 s for all 50). In the development server (React dev checks on) the same sweep gave about 27 fps before row recycling and has not been re-measured since, so the test asserts against production only. |

### Stage C decisions and notes (3.6)

- **Browser mock engine.** Playwright runs the app against a browser mock, so `lib/database/mockDatabase.ts` reimplements the stored-property query engine in TypeScript. It does not support formula, relation or rollup properties; those are covered by the Rust tests and the Properties menu says the browser preview cannot create them. The Stage C guide's step of linking to **References** needs the References database from Stage D.
- **Row recycling.** A trace showed about 11 ms of JavaScript per frame, mostly building DOM for rows scrolling in. Reusing row elements (`TableView.tsx`) cut frames from 33 ms to 16.7 ms.
- **Non-modal dropdowns.** A modal Radix menu opened inside a page's database block made ProseMirror rebuild the block, closing the menu at once. The database view's menus are non-modal.
- **Flaky Stage B citation test, fixed here.** `research.spec.ts` "a trailing page locator pins the citation to a page" failed 4 of 8 runs on the unmodified Stage B source. The cause was in the app: typing `fowler, p. 14` searched for `fowler,` and `fowler, p`, which found nothing, so the menu briefly had no items and a quick Enter did nothing. A comma or a half-typed locator no longer changes the search text (`packages/citations`, with a unit test of every typing step). It now passes 15 of 15 repeated runs.
- **Run the e2e suite with one worker against the dev server.** Seven parallel Chromium instances starve a cold Vite dev server and every test times out. CI's two-core runners already use one worker. With one worker the whole suite passes: **91 of 91** (about 4.8 minutes), including the 10,000-row table benchmark.
- **Test artefacts.** The e2e run regenerates `docs/screenshots/*.png`; those changes were discarded rather than committed.
- **Backend additions beyond the prompt.** Page renames sync to the row title; row pages are excluded from `list_pages`; every database starts with a Table view.

---

## Stage D: Rebuild Library on Database Engine

### Prompt 3.7 — Library as Built-in Database

| ID | Item / Requirement | Type | Status | Evidence / Notes |
|---|---|:---:|:---:|---|
| **3.7-REQ-01** | Migration 13 (`0013_builtin_references_database.sql`): built-in References database, system properties, `reference_custom_property` table | Requirement | Verified | Creates `reference_custom_property` with a unique index on `(reference_id, property_id)` and seeds, for every live workspace, one References database (`is_builtin = 1`), 14 system properties (the 11 in the prompt plus year, date added and last edited) and the 4 default views. **The database id is per workspace** (`db-references-builtin-<workspace id>`), not the fixed id in the prompt, which could not be inserted by SQL; confirmed with the founder. `migration_13_leaves_every_reference_table_untouched` dumps every table outside the library layer (including full-text index storage) for 270 references in two workspaces: identical before and after, backup taken. `a_workspace_created_after_the_migration_matches_one_that_went_through_it` proves the SQL seed and the Rust seed agree. Migration tests updated to 13. |
| **3.7-REQ-02** | `ReferenceProjection` provider in Rust mapping DB queries to reference tables | Requirement | Verified | `db/projections/references.rs` plus a pluggable `RowSource` in the engine: filters, sorts, groups and calculations run in the one engine over `reference`, `creator`, `tag`, `collection`, `attachment` and `reference_custom_property`. `row` stays empty (asserted). `database_rows_match_the_phase_2_library_listing_exactly` compares every field of 294 live references with Phase 2's `list_items`. 18 tests in `references_database_tests.rs`. |
| **3.7-REQ-03** | One-time migration of `localStorage` saved views into SQLite `view` | Requirement | Verified | `migrateSavedViews.ts` with the pure translation in `packages/core/src/library-views.ts` (15 vitest tests). Defaults updated in place, other views added, `localStorage` kept as a backup, progress record for repeat runs, one shared run for concurrent calls (a race found by the e2e test). Two e2e tests: six saved views move once with filters and sort intact and the open view reopened; a view grouped by tag reports it cannot be kept. **Not 100% for every view**: grouping by tag or collection and sorting by tags cannot be expressed, and are reported in a message. |
| **3.7-REQ-04** | Custom user properties on references | Requirement | Verified | `+` at the end of the table header, simple property types only. Values live in `reference_custom_property`; `custom_properties_are_stored_apart_and_never_alter_the_reference_columns` asserts no reference table changes, not even a timestamp. Filter, sort, group, calculate and clear work; removing a property keeps its values. Formula, relation, rollup, files and ID are refused with a clear message. |
| **3.7-REQ-05** | Literature-review table template pre-filling from collections | Requirement | Verified | `db/literature_review.rs`, one transaction: Paper, Reference, Research question, Methodology, Sample size, Key findings, Limitations, Relevance; one row per live paper of the collection, linked by a citation property. Collection menu (right-click or `...`) and a toolbar button. 3 Rust tests and 1 e2e test. **Judgment call:** the *Paper* column starts as a copy of the title so the table is readable; authors and year are read live through the link and never copied. |
| **3.7-REQ-06** | 100% Phase 2 UI parity: CollectionsTree, AddItem, Peek, PDF open | Requirement | Verified | Kept: collections tree, smart collections, saved searches, tags, add, import, export, item panel, Open PDF, bulk bar (status, collection, tag, delete), search, clipboard paste import. Custom properties are now also in the item panel. Changed on purpose: Group by is any single-value property (no tag or collection grouping); the Columns menu is the Properties menu. Phase 2 e2e selectors that pointed at replaced widgets (row checkbox, title span, old filter panel) were updated in `library.spec.ts` and `reader.spec.ts`. |
| **3.7-ACC-01** | All Phase 2 exit checklist items continue to pass without regression | Acceptance | Verified | Rust: every suite passes, including the import, export, PDF, search and duplicate suites unchanged (fmt and clippy clean). The 6 Phase 2 library e2e tests pass. Full e2e run: **101 passed, 2 failed**; both failures were the reader spec opening a library row by the old title span (fixed, committed). After the fix the reader spec passes 5 of 6; the remaining test (`renders PDF viewer tab...`) waits 30 s for the PDF overlay and fails the same way on the unmodified Stage C code (3 of 3 runs), so it is pre-existing in this environment, not caused by this stage. Stage C's database specs all pass. |
| **3.7-ACC-02** | Custom properties appear and edit cleanly across Table, Board, Gallery | Acceptance | Verified | E2E `a custom property shows in the table, the board, the gallery and the item panel`: adds "Quality" (rating) with `+`, rates three papers by mouse, and sees the stars on 3 of 5 board cards and 3 of 5 gallery cards; another test edits it in the item panel and sees it in the table. Found and fixed a Stage C bug on the way: a mouse press inside an open cell editor closed it, so rating by mouse never worked in the table. |
| **3.7-ACC-03** | 20,000-row library scroll remains at 60 fps, detail open $< 100\text{ ms}$ | Acceptance | Verified | Release Rust benchmark, 20,000 references (`references_benchmarks.rs`): first page 34 to 48 ms, last page 49 to 55 ms, grouped by status 38 to 46 ms, collection + status + year sort 53 to 58 ms, 5,000 rows for a board 133 to 176 ms, open an item under 1 ms; Phase 2 `list_items` of everything was 179 ms. Production-build UI test (`library-perf.spec.ts`), 20,001 references: **59.9 fps** (57.4 in the full-suite run), p95 frame 16.7 ms, 34 to 40 rows in the DOM, item opens in 10 to 12 ms. **A budget miss was found and fixed:** the last page took 112 to 150 ms because a deep page sorts every row with nine columns; sorting ids only brought it to 49 to 55 ms. **Search is slower:** 194 to 199 ms for 20,000 (authors and tags are read per reference); it runs once per pause in typing and has a 500 ms ceiling in the test. `pnpm bench` (Phase 2 script) was run on a throwaway seeded database, not the real library: 20,000 rows in 208 ms, detail 0.22 ms; it simulates Phase 2's load-everything design and says little about the new path. |

### Stage D decisions and notes

- **Migration number and id scheme.** The migration is 13, as renumbered in Stage B; the prompt says 12. The audit's SQL inserted `db-references-builtin` into workspace `default-ws`, which only exists in the browser mock, with foreign keys on; and a fixed id cannot serve two workspaces. The founder chose one database per workspace with a derived id, created by the migration for existing workspaces and by `create_workspace` for new ones. The UI finds it with `get_references_database`. Stage E's Projects and Tasks should follow the same pattern.
- **Three more system properties** than the prompt lists (year, date added, last edited) so the Phase 2 columns (Year, Date added) exist.
- **Commits.** The prompt lists six; the first two are one commit because the seeding and the projection share a module. Follow-up commits fix bugs found by the tests.
- **Row source.** The engine reads rows from `row` or `reference` through one abstraction; the `DatabaseProvider` trait changed shape (it now receives the database), and the Stage C stand-in test was updated.
- **Custom property edits do not write to `reference`.** An early version bumped `updated_at`, which fired the search-index trigger and rewrote index storage. Now *Last edited* does not move for a custom edit.
- **Tag selection bug.** The tree names the selected tag by name; Phase 2's library looked it up by id, so selecting a tag highlighted it without filtering. It now filters.
- **Browser preview.** The mock serves the References database from `referenceFields.ts`; `the_browser_preview_describes_the_same_reference_fields_as_the_app` fails if it drifts from the Rust definitions.
- **Benchmark size.** The Rust benchmark uses 6,000 references in debug builds (20 s) and 20,000 in release.
- **Not done / limits.** Formulas, relations and rollups for references; grouping by tag or collection; the real Tauri app was not launched here, so the new IPC commands are covered by Rust tests and the browser mock but not by a run of the packaged app. Docs: `docs/library-database.md`, `docs/db-schema.md`, `docs/database-engine.md`.
- **Test artefacts.** The e2e run regenerates `docs/screenshots/phase-2/*.png`; those changes were discarded, so the Phase 2 library screenshots still show the old table.

---

## Stage E: Workflow Databases, Importers & Alpha Gate

### Prompt 3.8 — Workflow Databases and Templates

| ID | Item / Requirement | Type | Status | Evidence / Notes |
|---|---|:---:|:---:|---|
| **3.8-REQ-01** | Native plugins: `@tauri-apps/plugin-global-shortcut`, `@tauri-apps/plugin-notification` | Requirement | Deferred | Added `tauri-plugin-notification` 2.8.1 and `tauri-plugin-global-shortcut` 2.4.1 (crates) and the matching npm packages, pinned (MIT OR Apache-2.0, maintained by the Tauri team, no network use). Real desktop app run against a throwaway data folder (Windows 11): starts, applies migrations 1 to 14, creates the hidden Quick Capture window, registers the shortcut with no warning logged. The hotkey press itself could not be sent (this session denies synthetic keyboard input). |
| **3.8-REQ-02** | Migration 14 (`0014_workflow_databases.sql`): Projects and Tasks databases | Requirement | Verified | Migration 14 (the prompt says 13; Stage D used 13) adds `inbox_item`, `daily_note`, `sample_record`, `task_reminder_fired`. Projects and Tasks are seeded in Rust per workspace (ids `db-projects-builtin-<workspace id>`, `db-tasks-builtin-<workspace id>`) at start-up and on workspace creation, with a two-way Task-Project relation. `migration_14_adds_the_workflow_tables_and_databases_without_touching_data` upgrades a v13 database: backup taken, data kept, databases created. Seeding twice changes nothing and keeps renamed properties. Documented in `docs/db-schema.md`. |
| **3.8-REQ-03** | Task views (Today, This week, Kanban, Timeline) with local notifications | Requirement | Deferred | Views verified: new relative-date filter tokens (`@today`, `@week_start`, ...) resolved by the Rust engine and the browser preview from the same cases; 9 Rust tests in `workflow_tests.rs` (Today = due today or overdue and not done; This week = Monday to Sunday; Kanban groups; Timeline needs a date) and 3 browser tests. Reminders: `db::reminders` with a fixed clock, 12 tests (fires at due minus reminder, once, skips done and deleted, missed within 24 h, rescheduling). **The operating-system notification itself has not been seen** (see 3.8-ACC-02). |
| **3.8-REQ-04** | Quick Capture HUD (`Cmd/Ctrl+Shift+Space`) routing to Inbox | Requirement | Deferred | Hidden window created at start-up, shown by the global shortcut, Enter saves and hides; Inbox screen with To file / Filed / Set aside; make a task, page or library entry; edit; set aside. 7 Rust tests, 6 browser tests. Found and fixed a focus bug (Enter did nothing after choosing a type). **The real shortcut and window have not been run yet** (see 3.8-ACC-01). |
| **3.8-REQ-05** | Daily notes with calendar navigation in sidebar | Requirement | Verified | "Today's note" and a month calendar in the sidebar; notes under one "Daily notes" page; the first open creates the note with the Tasks Today view and the To-read view. 8 Rust tests (one page per day even for 6 simultaneous calls, deleted note or parent replaced) and 4 browser tests. A note is created when first opened, not in the background each morning. |
| **3.8-REQ-06** | Academic template gallery (Literature note, Experiment log, Thesis, etc.) | Requirement | Verified | Six templates (Literature note, Experiment log, Meeting note, Thesis chapter tracker, Reviewer response tracker, Journal club discussion) with original guidance text and no lorem ipsum (a test checks). The two trackers create a database with typed columns and a board view; the thesis tracker starts with six chapters. 8 browser tests. Limit: Meeting note action items are a to-do list, not rows of the Tasks database. |
| **3.8-REQ-07** | First-run sample workspace with single-click "Clear sample data" | Requirement | Verified | Welcome dialog on a brand-new install (anyone with data is never offered it); six real papers (details only), a project with four tasks, three linked notes. Clearing asks first and removes exactly the recorded records in one transaction (5 Rust tests incl. search index integrity and a user sub-page kept); 3 browser tests, including that the user's own page and task survive. |
| **3.8-ACC-01** | Quick capture HUD opens, captures note, and closes in $< 500\text{ ms}$ | Acceptance | Deferred | Measured: Enter to saved-and-hidden median **1.4 ms**, worst 2.5 ms over 10 captures, window shown to ready 0.1 ms (browser preview); storing a capture in Rust **0.18 ms**. Not measured: hotkey press to a visible window on a real desktop (synthetic input denied in this session). |
| **3.8-ACC-02** | Task reminder fires local OS notification at due time | Acceptance | Deferred | Real app run: a task due in 10 s with a 0-minute reminder was recorded as sent 11 s after its time, and the notification call logged no error. A toast was not seen on screen. The sending decision has 12 fixed-clock tests. |
| **3.8-ACC-03** | New user onboarding test completed in $< 10\text{ min}$ (`docs/user-tests/phase3.md`) | Acceptance | Deferred | Needs real testers. The protocol and form are in `docs/user-tests/phase3.md`; it records no results. Not run. |

---

### Prompt 3.9 — Importers from Notion/Obsidian, Trash, Wrap-up

| ID | Item / Requirement | Type | Status | Evidence / Notes |
|---|---|:---:|:---:|---|
| **3.9-REQ-01** | Notion export zip importer (pages, nested hierarchies, CSV databases) | Requirement | Verified | `packages/core` parsers (`workspace-import.ts`, `markdown-parse.ts`, `csv.ts`) with 46 unit tests plus 6 browser tests. Zip (including nested zips), hierarchy, folders, `_all.csv` preferred, typed columns and options inferred from values, row pages matched to rows, links by path, Notion id or title, images up to 5 MB, preview wizard (counts, properties, unmapped, warnings), one container page, rollback on failure, 0 unhandled exceptions. 331 pages and 1,000 rows in 1.2 to 1.4 s in the browser preview (not the Rust database). **Limits:** Notion exports lose column types, so they are guessed; relations, rollups, formulas and files in tables become text and are reported; no real Notion workspace was available, only written fixtures. |
| **3.9-REQ-02** | Obsidian vault directory importer (`[[wikilinks]]`, tags, frontmatter) | Requirement | Verified | Same parser module. Folder hierarchy (a note named like its folder is its folder's page), `.obsidian` skipped, canvases and bases reported, frontmatter read (values, lists, aliases; complex YAML reported) and shown as a table at the top of the page, wikilinks by title or alias with the nearest note first, image embeds, callouts, task lists, tags kept as text. **Deviation:** pages have no typed properties, so frontmatter is a table, not page properties. Note embeds (`![[Note]]`) are reported, not transcluded. |
| **3.9-REQ-03** | Universal export to Markdown zip and static HTML | Requirement | Verified | `doc-export.ts` (Markdown and HTML) and `exportWorkspace.ts`. Zip with sub-pages as folders, relative page links, embedded images written to `assets/`, databases as CSV, an index, escaped HTML (a script tag in content is inert); per-page Download .md and .html. 9 unit and 4 browser tests; an export re-imports through the Obsidian importer with every link resolved. **Limit:** the library of references has its own export, and is not in the workspace zip. |
| **3.9-REQ-04** | Comprehensive trash management with cascading restore and 30-day auto-purge | Requirement | Verified | Trash with Pages, References and Database rows (`db/trash.rs`, 11 Rust tests, 5 browser tests). A deleted branch is one item with its sub-pages counted. Restore now brings back only sub-pages deleted with it (it used to restore every trashed descendant, including ones deleted separately earlier). Delete for good asks first and the server refuses anything not in the Trash. Automatic removal after 7, 30 (default), 60 or 90 days, or never, once per start, with a backup first and nothing touched when nothing is old; purged papers lose their attachment rows but not their stored files. **Decision for the founder:** automatic removal is on by default at 30 days, as the prompt says; it is disclosed in the Trash and can be turned off. |
| **3.9-REQ-05** | Phase 3 Exit Check script (`tools/phase3-exit-check.md`) | Requirement | Verified | `tools/phase3-exit-check.md` written with measured numbers and a list of what was not verified. |
| **3.9-REQ-06** | Private Alpha tester kit (`docs/alpha-guide.md`) | Requirement | Verified | `docs/alpha-guide.md`: install, backup (matched to the real Settings and Library screens), how to report, honest limits. Written, not yet sent to anyone. |
| **3.9-REQ-07** | Founder Gate report (`docs/gate-phase3.md`) with kill/pivot evaluation | Requirement | Deferred | `docs/gate-phase3.md` is a template with the kill/pivot criteria, a 15-row interview table, how to count a yes, and the engineering criteria. **It has no interview results and no decision**, because no interviews are on record. |
| **3.9-REQ-08** | Roadmap, START-HERE, CHANGELOG updated (0.4.0); tag `v0.4.0-editor` | Requirement | Deferred | `docs/04-roadmap.md` (Phase 3 shown as built, gate pending), `START-HERE.md` and `CHANGELOG.md` (0.4.0, marked unreleased) updated. The tag `v0.4.0-editor` is set after the merge and the gate, by the founder. |
| **3.9-ACC-01** | Phase 3 exit checklist passes completely | Acceptance | Deferred | Measured and listed in `tools/phase3-exit-check.md`. Met: typing latency 5.19 ms (budget 16), 10,000-row scroll 60.0 fps, undo and redo (after a fix), 0 axe violations in 11 scans, import fidelity on fixtures. **Not met or not verified:** opening a 10,000-word page took 412 ms against a 300 ms budget (`main` measures 392 to 492 ms too); the hotkey and system notification on a real desktop; whole-app keyboard-only use; the first-ten-minutes user test. |
| **3.9-ACC-02** | Alpha guide and founder gate report completed | Acceptance | Deferred | Both documents exist. The alpha guide is complete. The gate report is not: it needs the interviews. |
| **3.9-ACC-03** | Zero data-loss bugs across import, editing, and database operations | Acceptance | Deferred | No data-loss bug is known. Import only adds (under one page) and takes itself back on failure; hard deletes are limited to the Trash, confirmed sample clearing and the optional purge (backup first). This is an absence of known bugs, not proof. |

### Stage E decisions and notes (3.8)

- **Migration 14, per-workspace ids, Rust seeding.** The prompt says migration 13 and fixed ids. Migration 13 is Stage D's; ids follow the Stage D pattern. Seeding is in Rust (one path), not SQL.
- **Task and project references are single.** The relation engine links rows, and the Library is not rows, so "References" is a citation property (one reference per cell). Several papers per task is not possible yet.
- **Commit scopes.** `workflow`, `import` and `export` are not allowed by `commitlint.config.mjs`; commits use `db`, `desktop`.
- **`NOTEBARN_DATA_DIR`** points the desktop app at a throwaway data folder, added so the real app can be run for testing without opening or migrating a real library.
- **Flaky tests found in the editor's `@` mention menu.** `research-bibliography`, `research-blocks` (Markdown export) and `editor-persistence` all type `@name` and press Enter at once; each failed once in some run and passed on retry. Running the bibliography and persistence specs 6 times each on `main` and on this branch gave 1 failing run of 6 on both, so the flakiness predates this branch.
- **Seen, not fixed (outside this stage):** `db/settings.rs` reads and writes a table called `setting`, but the schema defines `settings`, so resolver settings appear to be broken. The e2e run regenerates `docs/screenshots/*.png`; those changes were discarded.

### Stage E decisions and notes (3.9)

- **Import runs in TypeScript, not Rust.** Page content is a Yjs document that only the webview can write, so parsing and conversion are pure TypeScript in `@notebarn/core` (unit tested, and the same code runs in the browser tests). Archives are read with `fflate` (MIT, 0.8.3). Files come from `<input type="file">`, like the Phase 2 importers, so no dialog plugin was added.
- **Everything imported goes under one new page** so it can be undone by deleting that page.
- **Images are stored inside the page** as data (up to 5 MB each), the same as pasting an image does. Many large images make large documents. This is a risk for sync and the canvas (see the PR).
- **Undo was broken since Stage A.** 3.2-REQ-13 above says the per-page undo is Verified; no test covered it and Ctrl+Z did nothing. Fixed in this stage with five tests.
- **Design tokens changed** for contrast: tertiary text and the dark-mode accent (found by axe-core). Founder may want to review how the tertiary text looks.
- **Two new dependencies:** `fflate` 0.8.3 (MIT, in the app) and `@axe-core/playwright` 4.14.0 (MPL-2.0, dev only, unmodified). Native: `tauri-plugin-notification` 2.8.1 and `tauri-plugin-global-shortcut` 2.4.1.
- **Not done:** the real-desktop checks, the user test, the interviews, the roadmap's Highlights and Notes built-in databases.
