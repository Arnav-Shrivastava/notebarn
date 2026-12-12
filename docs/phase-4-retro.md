# Phase 4 retro: canvas

**Date:** 2026-11-22. **Status:** complete with deferrals. **Sources:** `docs/phase-4-tracker.md`, the bodies of archive PRs 57, 58 and 59, `git log`, and a re-run of the core test suite on `main` at the wrap-up. The Rust suite, the browser suite and the release benchmarks were not re-run; their numbers are from the tracker and archive PR 59 (the Rust run was blocked because the desktop app was running and locked its executable, and a build in another folder failed in `aws-lc-sys`, probably on path length).

## Summary

Phase 4 was built in about 24 hours (first build commit 2026-11-21 12:32, last 2026-11-22 12:12, India time) against an estimate of 2 to 3 weeks. Three stages merged as archive PRs 57, 58 and 59: 52 commits, 152 files changed, about 37,500 lines added (lockfiles and screenshots excluded). Prompts 4.1 to 4.8 are built, including the optional presentation mode. Phase 3 took about four days against 7 to 9 weeks, so the pace holds.

As in Phase 3, the code is built and measured, and what is open is what needs a Mac, a real mouse in the desktop app, or a second machine. Of 138 tracker rows, 123 are verified. The other 15 are 10 in progress, 4 not started and 1 not applicable, each with a reason and an owner. **Do not read the build speed as the project speed.** The two roadmap exit criteria are the ones with open parts.

| Measure | Result |
|---|---|
| Tracker rows | 138: 123 verified, 10 in progress, 4 not started, 1 not applicable |
| Core unit tests | 258 passed in 18 files (re-run at the wrap-up) |
| Rust tests | 288 passed, 0 failed, 2 ignored at the end of Stage C (archive PR 59). Not re-run at the wrap-up |
| Browser tests (Playwright, one worker) | 278 passed, 1 failed at the end of Stage C (the pan benchmark gate; see "What broke", item 2). Not re-run at the wrap-up |
| Open a 5,000-item, 3,500-connector canvas | 61 ms for the database load (target 300 ms). Open to first frame in the browser: 315 ms at the end of Stage A, 165 to 289 ms for a sectioned canvas in Stage C |
| Pan and zoom at 5,000 cards, Windows | 59.8 fps headless on a quiet day; 86.5 fps in the real app (development build); S1 spike 113 fps |
| Mounted cards at 500, 2,000 and 5,000 | 7 at the same view; at most 144 during a run |
| Undo and redo | a 20-step mixed sequence returns every stored field to the start state and forward again, run 3 times in a row |
| Axe violations | none in the canvas, view, export and presentation scans (light and dark) |
| New network requests | none (tests abort every non-local request) |
| New dependencies | one: `rbush` 4.0.1 (MIT) and its types |

## Roadmap exit criteria and the four outline criteria

| Criterion | Status | Evidence | What is open (owner) |
|---|---|---|---|
| 60 fps pan and zoom at 5,000 cards on both OSes | **Windows only, not met as written** | 4.2-ACC-01: 59.8 fps headless (60 Hz clock caps the average), 1 % low 59.5; real app 86.5 fps in a development build | macOS never run (4.2-ACC-02, founder, F-3). Release-build desktop run not done. The automated gate (58 fps) failed at 55 to 57 fps on later runs. Zoomed far out the frame costs about 32 ms at 28 % zoom and panning at 10 % runs at 13 to 16 fps |
| Drag a highlight from the reader onto a canvas to make a linked card in one action | **Chromium only** | 4.4-ACC-01: a real HTML5 drag from the annotation list onto a canvas beside the reader, and synthetic events; one undo step | Not run in the desktop app on Windows or macOS (4.4-ACC-01, 4.4-REQ-01, 4.4-REQ-10, 4.4-ACC-05; founder, F-5, `tools/phase4-real-drag-check.md`) |
| Reload restores the exact layout | Verified | 4.1-ACC-01: Rust test and Playwright reopen | No test kills the process mid-write (founder-run check, not done) |
| 5,000-card benchmark on both OSes | Windows only | as in the first row | macOS (founder) |
| One-action highlight drag | Chromium only | as in the second row | founder |
| Deleting a source marks cards "source missing", never deletes them | Verified | 4.1-ACC-02 (all six source types, rows compared field by field), 4.4-ACC-04 (UI) | none |

## Zero known data-loss bugs

No data-loss bug is known in the canvas code. The evidence: every write step is one transaction and a step with one bad part writes nothing (`one_bad_part_writes_nothing`); Escape, a lost focus or a failed write during a gesture leaves the stored rows as they were; deletes are soft, and a purge works only from the Trash, after confirmation, with a backup first; migration 15 is tested from a seeded version 14 with a backup and every legacy value kept; deleting, trashing or purging a source leaves the card row unchanged. The limits, which matter more than the claim: absence of reports is not proof, and nobody has used this beyond the build sessions. Nothing ran on macOS. Only six of the 29 canvas commands have run over the real Tauri bridge. No test kills the app mid-write. Close to data loss but not a bug: a highlight, database or image deleted on its own has no Trash entry, so its card shows "Source missing" with the saved quote and no way to restore the source (a decision for the founder, `4.1-REQ-09`).

## What went well

- **The Phase 3 lessons were applied, and it showed.** The undo tests were written first and committed failing (`archive@9157fb1`: the module did not exist and 6 of 6 Playwright undo tests failed) before any undo code. Seven rows stayed "In progress" instead of being marked Verified because the real-app step was not run. That is the discipline Phase 3's "Verified meant built" lesson asked for, and it kept this wrap-up to an hour of checking rather than re-deriving the phase. At this wrap-up every spec file, Rust test and Playwright test title that the tracker cites was checked to exist (that check does not re-run them).
- **Measuring found a real problem again.** The first item-signals query (one self-joined CTE) took 2,313 ms for 5,000 items; four narrower reads paired in memory took 61.6 ms. A benchmark in the same stage caught it before any UI used it.
- **The spike carried the engine.** The S1 approach (a transform, `rbush`, a 2D canvas for connectors) held at 5,000 cards, and virtualising mounted cards kept the DOM flat (389 elements at every size). Opening a canvas is 61 ms.
- **Rules are enforced in the database as well as the UI**, and a drift test reads the browser mock's TypeScript and fails if its types or source states differ from Rust. The section nesting rule and the source-never-deletes rule are tested on the Rust side, not only through the screen.
- **Privacy and scope held.** One dependency in the whole phase, no new network use, no telemetry, and every deviation from a prompt written down when it happened (Ctrl+Arrow for nudge, `[` `]` for z-order, migration 16, the "Source missing" rule for a lone annotation).

## What broke

1. **The checks that need a person or a second machine did not run, for the second phase in a row.** Seven tracker rows are In progress and one is Not started for this reason (the real drag, the Phase 3 drags after the drag setting changed, saving exports, the commands over the real bridge, macOS). The headline criterion, the one-action drag, is verified only in a browser engine, and the agent's session cannot press a real mouse button. Stage B also changed a window-level setting (`dragDropEnabled: false`) that cannot be tested without the real app.
2. **A known failing test was merged twice.** The 58 fps pan gate in `canvas-perf.spec.ts` failed at 54.9 to 57.2 fps in Stage B and 56.4 to 56.7 in Stage C. Each time the same gate on an earlier commit also read about 56 on the same machine (`archive@e758950`: 55.9 and 58.2; `archive@de64676`: 55.7 and 56.4), while Stage A read 59.9 on a quieter day. The PRs call it machine load, and that is the best guess, but nobody has run it on a quiet machine since Stage A, so a small real regression is not ruled out. The gate was not loosened. archive PR 59 asked for a quiet-machine re-run before merging; it merged without a record of one.
3. **Dev-environment damage, not user data.** Early in Stage B a throwaway `git worktree` with directory junctions deleted real `node_modules` folders and some tracked files in `packages/*` when it was cleaned up. They were restored from git and reinstalled; nothing was committed from that state. It is recorded in archive PR 58.
4. **A test run covered only some test binaries.** After migration 15, the version 13 and 14 upgrade tests still expected version 14; they were fixed in `archive@e549d93`. Later, the core test count (443) also included stale compiled copies in a gitignored `dist` folder; the real figure was 240 (now 258), and `archive@edd01b3` made vitest run sources only.
5. **The documented full check still does not run as written.** `pnpm verify` ends with `pnpm --filter desktop test`, which is plain `playwright test`, and the config sets no `workers`. The Phase 3 retro found that parallel workers time out and that one worker is the supported way; the rule is still in notes, not in the script. `pnpm install --frozen-lockfile` also fails on `main` (`@notebarn/citations` "outdated"), found in Stage B and still open.
6. **Docs lag.** At the wrap-up `docs/alpha-guide.md` still says the canvas "is not built yet", `docs/db-schema.md` has no entry for migration 16's `delete_kind`, the app version is still 0.1.0 in all four manifests, and `tools/phase4-exit-check.md` holds only the save-file section. These are open tracker rows (4.9), not done here.
7. **All twelve decisions in the register are still "Open"** (P-1 to P-12), and F-2 and F-4 have no recorded answer. The prompts' defaults were built, so the product is consistent, but nothing records that the founder agreed.

## Surprises

- **Building was not the bottleneck, again.** Eight prompts in about a day; the rest of the effort is deciding what was true. The real-app list grew faster than anyone can clear it.
- **Virtualising fixed the DOM, not the drawing.** Mounted cards stay at about 7 to 144, but when zoomed out every card is still drawn at low detail on one 2D canvas. At 28 % zoom a frame costs about 32 ms before any gesture, and at the 10 % limit with 5,000 cards on screen panning runs at 13 to 16 fps. The 60 fps criterion holds on the 0.3x to 1.2x benchmark path, not on a full zoom-out. A bitmap cache or a level-of-detail draw would be the next step if it matters.
- **The write model and the sync design disagree.** ADR 0007 and `docs/02-tech-stack.md` say field-level last-writer-wins with a `field_hlc` table. The table is not in any migration or source file, and the canvas, by the Phase 4 prompt, writes whole rows with a new HLC each (4.1-REQ-08). Undo and paste overwrite whole rows. See risk 1.
- **The clock is not a hybrid logical clock.** `generate_hlc` returns a wall-clock timestamp, a counter fixed at `0000` and the node id, and all 163 call sites pass `"node0"`, directly or through a constant. Two devices have the same node id and nothing advances the clock when a later timestamp is received. The tracker noted the millisecond resolution; the shared node id was found at this wrap-up by reading the code.
- **Reading the viewport writes the row.** The viewport is saved on idle and on close through `update_canvas`, which rewrites the whole canvas row (name, settings and all) with a new HLC. Panning on one device would win a last-writer-wins race against a rename on another.
- **Prompts and reality drifted in small ways.** Plain arrows had to keep walking between items for keyboard users, so nudge moved to Ctrl+Arrow; Ctrl+[ and Ctrl+] belong to tab history, so z-order uses `[` and `]`. Each was recorded in `docs/canvas-shortcuts.md` and the PR.

## Re-estimate, based on this phase

- **Phase 5 (Sync, accounts, billing): 5 to 7 weeks, unchanged.** Phase 4 ran on a spike that had already fitted the schema; Phase 5's has not. Plan about a week up front to fit the design to the schema (below), two to three weeks of coding, and the rest as lead time and two-device testing.
- **Phase 6 (AI): 6 to 8 weeks, unchanged.** It depends on Phase 5 and on model costs, and local embeddings need macOS measurements that do not exist yet.
- Phases 7 to 10 are not changed. The roadmap total for phases 5 to 10 is 43 to 61 weeks.

## Canvas tables and what sync needs from each

Phase 3's retro asked for this list before sync starts. "Synced" means the row travels between devices; "derived" means it can be rebuilt on each device and should not need a merge rule; "local-only" stays on one device.

| Table or field | Class | Merge rule needed |
|---|---|---|
| `canvas`: `name`, `description`, `icon`, `order_key`, `deleted_at` | Synced | Field-level last-writer-wins. `order_key` is fractional with an `(order_key, id)` tie-break already |
| `canvas.settings` (JSON: rejected layout suggestions, saved presentation order) | Synced | Merge per key, not the whole text. Rejected suggestions are a set (union); the presentation order is last-writer-wins |
| `canvas.viewport` | **Local-only** (today it is synced by accident) | Move out of the synced row, or exclude from sync, so a pan does not bump the HLC of a rename |
| `canvas_item`: position, size, `type`, `style`, `order_key`, `is_locked`, `deleted_at`, `delete_kind` | Synced | Field-level last-writer-wins, so a move on one device and a lock or colour change on another both survive. Undo, paste and restore write whole rows today and must write only changed fields, or they will overwrite another device's later edits |
| `canvas_item.parent_item_id` (section), `group_id` | Synced | A repair rule after merge: a member of a section deleted on another device goes to "unsorted"; the one-level section rule is enforced per device and can be broken by a merge |
| `canvas_item.source_id`, `source_type` | Synced | The source may be purged on another device (the Trash purge hard-deletes). The card keeps its snapshot and shows "Source missing", which holds, but the purge-versus-edit outcome is not defined (carried over from Phase 3) |
| `canvas_item.source_snapshot`, `text_preview` | **Derived** | Rebuilt from the source and the card's Yjs document on each device. Today they are stored and refreshed on open, on focus and on events, so two devices write the same rows in turn. Exclude from sync, or let identical values merge without a conflict |
| Source status (`ok`, `in_trash`, `missing`) | Derived | Computed on read, never stored. No rule needed |
| `canvas_connector` | Synced | Field-level last-writer-wins. After merge, a connector whose end item is deleted is hidden, as now. Two devices rerouting one connector: last writer wins |
| `canvas_item_yjs_snapshot`, `canvas_item_yjs_update` (one Yjs document per text card) | Synced | Yjs updates merge by themselves. Compaction must stay per device and keep the state needed to merge; a 5,000-card canvas can hold thousands of small documents, so sync them in batches by canvas, not one room each |
| Blobs (canvas images, up to 5 MB) | Synced as blobs | Content-addressed, so a duplicate is free. They sync in the background, not through the sync socket |
| Nested canvases (`canvas` item pointing at a canvas) | Synced | The cycle rule is enforced per device. Two devices can each nest A in B and B in A offline, and a merge makes a cycle; the open and export code must tolerate a cycle, and a repair step must break it |
| Undo history, selection, collapsed panels, minimap toggle, presentation state | **Local-only** | None. Undo does not survive a restart and must not sync |
| The hidden selection table database (`db-canvas-selection-*`) | **Local-only**, session | None. It is removed when its tab closes and holds no copied data |

## Top three risks for Phase 5 (Sync, accounts, billing)

1. **The sync design and the code disagree about the clock and about granularity.** The design (ADR 0007, `docs/02-tech-stack.md`) calls for a hybrid logical clock in a fixed-width hex format, field-level last-writer-wins and a `field_hlc` table. The code has a wall-clock timestamp with a fixed counter and one node id at all 163 call sites, no `field_hlc` table, and canvas writes that overwrite whole rows. Consequences: two devices cannot break a tie, a device with a fast clock wins every race, a move on one device and a lock on another lose one of them, and an undo on one device can wipe a later edit from another. Every module that writes a clock uses the same function. *Mitigation:* before any sync code, fix `generate_hlc` (a real hybrid clock, one node id per device, advanced on receive), decide field-level or row-level per table using the list above, and move viewport, snapshots and previews out of the synced path. Write the merge rule for every uniqueness and shape rule (section nesting, canvas cycles, one daily note per day) and for the Trash purge.
2. **Volume and shape of canvas data.** One drag of 5,000 cards is one step with 5,000 row writes and 5,000 new HLCs; select-all and undo are the same again (140 to 170 ms in the database each). Text cards are one Yjs document each, in two tables. Opening a canvas refreshes snapshots and may write rows. Synced naively this is thousands of operations per gesture and thousands of small documents per canvas, on a backend where every socket message is a billed request. *Mitigation:* batch an undo or paste step as one sync operation, sync Yjs by canvas not by card, and measure operation count and bytes for a 5,000-card canvas before choosing the room layout. The sync spike used 16,000 operations; Phase 4's own benchmark canvas alone is 8,500 rows.
3. **The checks that would catch sync bugs cannot be run in this setup, and the lead-time work has not started on record.** Sync loses data when it is wrong, and it needs two real devices, interrupted networks, Windows and macOS. The last two phases have ended with the real-device list unrun, and no macOS run has ever been made. The browser mock cannot exercise Rust, and CI is light by design (`docs/ci-and-launch.md`). The Phase 3 retro asked for the Razorpay and GST setup, signing certificates and legal work to begin in Phase 4; `docs/gate-phase3.md` still says "founder to fill in" for legal, and nothing in the repo shows the others started. *Mitigation:* before Phase 5, get a Mac and a second Windows device or VM, restore full CI, make `pnpm verify` use one worker, build a two-process test against real SQLite, and put a date next to each lead-time item.

## Before Phase 5 starts

1. **Founder:** say "tag it" after this PR merges (`v0.5.0-canvas` and a release). Decide whether the app version should be bumped to 0.5.0 first (all four manifests read 0.1.0, as at every earlier tag).
2. **Founder:** fill in `tools/phase4-real-drag-check.md` and the save-file table in `tools/phase4-exit-check.md` on Windows and on a Mac, and run `tools/canvas-macos-check.md` and the 5,000-card benchmark on a Mac (F-3, F-5).
3. **Founder:** answer the decisions register (P-1 to P-12) and F-4, even if only "defaults accepted", and decide whether annotations, databases and images should get Trash entries.
4. **Founder:** re-run `pnpm --filter desktop exec playwright test canvas-perf.spec.ts` on a quiet machine and compare with 59.8 fps.
5. **Agent, when asked:** bring `docs/alpha-guide.md` and `docs/db-schema.md` up to date for the canvas and migration 16, finish `tools/phase4-exit-check.md`, fix `pnpm verify` and the stale lockfile, and then the sync-fit week above.
