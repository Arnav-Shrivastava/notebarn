# Phase 3 retro: editor and databases

**Date:** 2026-11-20. **Status:** complete with deferrals, gate not evaluated. **Sources:** `docs/phase-3-tracker.md`, `tools/phase3-exit-check.md`, `git log`, and a `pnpm verify` run at the wrap-up.

## Summary

Phase 3 was built in about four calendar days (from the Phase 3 reconcile PR on 2026-11-16 at 23:18 to the last stage on 2026-11-20 at 17:02), against an estimate of 7 to 9 weeks. Five stages merged as archive PRs 36, 37, 38, 42 and 45: 95 commits, 288 files, about 58,000 lines added (lockfiles and screenshots excluded). Phase 1 took about three days and Phase 2 about two and a half, so the pace is consistent.

The code is built and measured. What is not done is everything that needs a person or another machine: the founder gate, the user test, real-desktop checks and macOS. Those are 14 deferred tracker items, each with an owner. Do not read the build speed as the project speed: the open items are the ones that decide whether to continue.

| Measure | Result |
|---|---|
| Tracker items | 107: 93 verified, 14 deferred |
| Rust tests | 243 passed, 0 failed (36 suites; fmt and clippy clean) |
| Core unit tests | 200 passed |
| Browser tests (Playwright) | 164 passed with one worker (5.3 min). `pnpm verify` as written (8 workers) passed 12 of 164 in 29 min: see "What broke", item 7 |
| Typing latency, 10,000-word page | 5.19 ms (budget 16 ms) |
| 10,000-row table scroll | 60.0 fps |
| 5,000-node graph | about 60 fps |
| Page open, 10,000 words | **412 to 449 ms (budget 300 ms): missed** |
| Axe violations | 0 in 11 scans |

## What went well

- **The tracker made the phase auditable.** Every requirement had an ID, a status and an evidence column, and every deviation from a prompt was written down when it happened (migration renumbering, per-workspace database ids, the Rust-only formula engine, Canvas 2D instead of WebGL). That is why this wrap-up could check claims in an hour instead of re-deriving the phase.
- **Budgets were measured, not asserted, and measuring found real problems.** Row recycling took the 10,000-row table from 53 fps to 60. Sorting ids before reading rows took the last page of a 20,000-reference library from 112 to 150 ms down to 49 to 55 ms. Fuzzing the formula engine with 30,000 random token sequences found a stack overflow at about 38 levels of nesting, before any user could.
- **The founder was asked at the right moment.** The per-workspace database id scheme was a real fork (the prompt's fixed id could not be inserted) and it was decided before it spread into Stages D and E.
- **Local-first and privacy held.** No new network use. KaTeX and Mermaid are tested with every external host blocked. Covers in galleries load only local images. Migrations 10, 12, 13 and 14 are tested to back up and keep existing data.
- **Limits were written down, not hidden.** The browser mock, the canvas-link gap, the single-paper task link and the Notion import losses are all in the tracker and the CHANGELOG.

## What broke

1. **Undo and redo did nothing in the page editor from Stage A to Stage E, and the tracker said Verified.** No test covered it. It was found only when the exit check tried it, and fixed with five tests. This is the clearest example of a "Verified" that meant "built".
2. **A data-loss bug in Stage B.** A parent re-render during page load wrote an empty document over the saved one. It was caught and fixed in Stage B, but it is the failure the "no data loss" rule exists for, and it was in the most basic path (open a page).
3. **Three more Verified rows had no evidence** and were moved to Deferred in this wrap-up: no test kills the app mid-edit (3.1-ACC-01), no unfamiliar tester is on record (3.2-ACC-01), and the page-open figure was stale (3.2-ACC-02).
4. **Page open regressed from 257 ms (Stage A) to 392 to 492 ms on `main`, and nothing failed.** The test measures it but does not enforce the budget. The cause is unknown; the dependency bumps in archive PR 44 are the first suspect.
5. **Flaky tests around the `@` mention menu.** One was an app bug (typing `fowler, p. 14` searched for `fowler,` and briefly showed no results; it failed 4 of 8 runs). Another was a race where Enter is pressed as results settle, fixed in archive PR 46 after Stage E had merged.
6. **CI cost forced a trade.** One merge to `main` cost about 120 billed minutes, so archive PR 47 moved the browser tests, `cargo test` and the Windows Rust tests to manual runs. That was the founder's decision and is documented in `docs/ci-and-launch.md`, but it means nothing automatic now catches a platform-specific break.
7. **The documented full check does not run cleanly as written.** `pnpm verify` starts the Playwright suite with 8 workers; the tracker already records that parallel workers starve the dev server and every test times out, and says to use one worker. At the wrap-up the 8-worker run passed 12 of 164 tests in 29 minutes and the rest timed out; the same suite with `--workers=1` passed 164 of 164 in 5.3 minutes. The one-worker rule lives in a note, not in the script.
8. **Running the checks dirties the tree.** `pnpm verify` rewrote `packages/core/src/generated/types.ts` (about 1,980 changed lines) and the e2e run rewrites screenshots; both had to be discarded by hand, as in Stages C, D and E. Spike fixtures were also regenerated by a build once (`archive@126b10f`).
9. **A bug seen in Stage E is still there.** `db/settings.rs` reads a table called `setting`; the schema creates `settings`. Resolver settings are probably broken.

## Surprises

- **Building was never the bottleneck.** Writing the code took days; finding out what was actually true (undo, page open, the hotkey, the notification) took the exit check, and some of it could not be done at all in the build session (synthetic keyboard input was denied).
- **Two implementations of the query engine exist.** The UI tests run against a TypeScript mock that re-implements the stored-property engine, because Playwright has no Rust backend. It cannot do formulas, relations or rollups. A drift test guards the Reference fields only.
- **Rust cannot read page content.** Pages are Yjs documents that only the webview can write, so link context needed a migration, and the Notion and Obsidian importers had to be written in TypeScript. Anything on the server that needs page text will meet the same wall.
- **The Library is not made of rows.** The References database is a projection over the reference tables, not stored rows. That kept Phase 2 data untouched, but it means every database feature has to ask which kind of database it is on.
- **Stage merges were uneven.** Stage A merged on 11-17 at 01:45, B on 11-18 at 14:07, C nine hours later, D on 11-19 at 22:23 and E on 11-20 at 17:02. Between them came two rounds of dependency bumps (archive PRs 43 and 44), which touched everything the next stage built on.

## Re-estimate, based on this phase

- **Phase 4 (Canvas): 2 to 3 weeks, down from 3 to 4.** About a week to build, the rest for real-desktop checks and fixing what they find. Includes a short Stage 0 for the Phase 3 items the canvas depends on.
- **Phase 5 (Sync, accounts, billing): 5 to 7 weeks, down from 6 to 8.** About two to three weeks of coding; the rest is lead time that does not shrink (payments, GST, certificates, two-device testing).
- Phases 6 to 10 are not changed. They depend on model costs, review queues, a pilot and a penetration test, which do not run at coding speed.

## Top three risks for Phase 4 (Canvas)

1. **Every performance number is from Windows.** The canvas benchmark (113 fps at 5,000 cards), the table, the graph and the page budgets were all measured on Windows with WebView2 or headless Chromium. The Phase 3 exit check says "No macOS run", the canvas spike's macOS WebKit part is a checklist, and the Phase 4 exit says 60 fps on both systems. *Mitigation:* run the Phase 3 checks and the S1 benchmark on a Mac before the canvas build starts, so a WebKit surprise costs days, not the phase.
2. **Undo across geometry and text.** The phase prompt names it as a risk, and Phase 3 shows why: undo silently did nothing for four stages. A canvas mixes card positions (stored rows) with card text (Yjs), which have different undo mechanisms. *Mitigation:* decide the scope (per canvas, per session) up front and write the undo test before the feature.
3. **The canvas leans on Phase 3 pieces that are thin.** Page open is over budget for reasons not understood; cards from pages will inherit that. Images are stored inside pages (up to 5 MB each), so a card-heavy canvas can carry very large documents. There is no canvas IPC, so `[[` cannot link a canvas yet. Dragging a highlight from the reader into the editor was tested with synthetic drag events only, and the Phase 4 exit is a real drag. The Highlights built-in database was never built. *Mitigation:* a Stage 0 that finds the page-open cause, adds the canvas IPC, and runs one real drag.

## Top three risks for Phase 5 (Sync, accounts, billing)

1. **Fitting the sync design onto a schema it has not seen.** The spike proved the algorithms (HLC, field-level last-writer-wins, Yjs) on a small model. The app has since added five migrations, a virtual References database, derived tables (`rollup_cache`, the link index and full-text index are rebuilt from page content), and rules that hold only on one device: one daily note per day, one References database per workspace, a unique link index. Two devices that are offline on the same day can each create "today's note", and the merge has no rule for it. The 30-day Trash purge hard-deletes rows, while the sync design says an edit after a delete brings the row back; a purge on one device and an edit on another has no defined outcome. Page documents with embedded images can also be several MB. *Mitigation:* before building, list each Phase 3 table as synced, derived or local-only, and write the merge rule for every uniqueness rule and for purge.
2. **Lead times outside the code.** Razorpay and GST setup, Apple and Windows signing certificates, legal documents and trademark search all have waiting time. The roadmap says legal should start by Phase 3; `docs/gate-phase3.md` still says "founder to fill in", so the repo shows no start. *Mitigation:* start these now, in parallel with Phase 4, and put a date next to each.
3. **Not enough ways to test it.** Sync bugs lose data, and the checks that would catch them (two real devices, interrupted networks, Windows and macOS) are the ones this setup cannot run: CI is light by design, the browser mock cannot exercise Rust, and no Mac has been used. *Mitigation:* restore full CI before Phase 5 (`docs/ci-and-launch.md`), build a two-process test against real SQLite, and fix the one-worker problem in `pnpm verify` so the gate can be trusted.

## Before Phase 4 starts

1. **Founder:** the gate decision (`docs/gate-phase3.md`): 15 interviews, the tally, a written decision.
2. **Founder:** one real-desktop run on Windows and one on a Mac (hotkey, notification, quick capture), and one unfamiliar tester.
3. **Agent, when asked:** find the page-open cause, fix `setting` vs `settings`, make `pnpm verify` use one worker, and stop generated files from dirtying the tree.
4. **Founder:** confirm the Phase 3 deferral owners in `docs/phase-3-tracker.md`, and the missing `v0.1.0-landing` tag.
