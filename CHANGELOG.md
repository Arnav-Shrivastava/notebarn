# Changelog

All notable changes to NoteBarn are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

---

## [1.0.0] - 2026-12-12

The first public release of Notebarn: free, open source (GPL-3.0-or-later), offline, with no account. The downloads are not code-signed. The known limitations and the help-wanted list are in the [release notes](docs/release-notes/v1.0.0.md). The entries below cover everything since 0.7.0.

### Added (stages O2 to O8b)

- **Discovery and follows.** Find papers from the ones you have, and follow an author, a topic, a paper or a search. Checks run only while the app is open and only if you turn them on.
- **Writing.** Citations from your library in the bundled CSL styles, manuscript mode, export to Word, PDF and Markdown with a bibliography, and a reference-list checker.
- **Data safety.** Daily backups and backups before risky changes, restore from Settings, a recovery screen for a library that will not open, and export and import of the whole library.
- **First run.** A welcome screen, a sample library you can delete, a guided tour, and Help with a guide that works offline.
- **Accessibility.** Keyboard use of the library, editor, canvas toolbar and settings, and automated WCAG 2.2 AA checks in light and dark.
- **Open source.** A threat model, a security policy, contributor documents, starter issues and a statement that the project is not actively developed.

### Fixed (stage O9: release candidate)

- A long article in Help can be scrolled with the keyboard.
- The end of the tour is shown once, not at every start.
- Pages made by an import showed the words "sticky-note" or "clipboard-check" in the sidebar. They have an emoji now, including pages already imported (database migration 0027; the library is backed up first).
- Some dropdowns and fields in the dark theme had too little contrast.
- A Windows network path in a library is refused on macOS and Linux too.

### Changed

- The install guide has macOS steps, marked as untested.
- Version 1.0 never installs an update itself ([ADR 0012](docs/adr/0012-handoff.md)).

### Added (stage O7: releases that are not code-signed)

- [INSTALL.md](INSTALL.md): how to install on Windows, check a download, build from source, update and uninstall. macOS steps follow once they have been tried on a Mac.
- A tag builds the Windows installer, a portable zip and the macOS disk image, and publishes them with `SHA256SUMS` and a build attestation. Release builds are not code-signed or notarised, and the app says so.
- Update checks, off until you turn them on, with stable and beta channels. An installed Windows copy can install an update and goes back by itself if the new version does not start.

### Fixed

- The `⋯` button of a page opens its menu, with **Move to Trash**, instead of renaming it.
- A database can be moved to the Trash from the sidebar, restored, or deleted for good. Built-in databases cannot be deleted.
- The Windows build no longer needs Microsoft's C++ runtime to be installed.

### Removed (stage O1: nothing is paid)

Notebarn is open source and nothing in it costs money. Everything that asked for money or needed a Notebarn server is gone. The old code is kept at the tags `archive/hosted-api` and `backup/before-remove-paid`.

- Accounts, sign-in, account screens, devices and account deletion.
- Plans, billing, payments, the entitlement token and its signing key, and every "upgrade" or price text.
- Hosted AI, the AI meter, monthly caps, kill switches and the spend alarm. AI uses your own OpenAI key only, sent from your computer straight to OpenAI.
- The hosted API (`apps/api`), its admin panel, transactional email, database, deploy scripts and CI job, and the packages only it used (209 npm packages and 6 Rust crates, none added).
- The terms of service page, which only described plans and payments.

### Changed

- Settings, AI is now one page, "Use my own OpenAI key". The key stays in your operating system's keychain, and the "what will be sent" preview and the per-document "No AI" flag are unchanged.
- The app removes the old sign-in entries from your keychain the first time it starts. It never touches your OpenAI key or your library.
- Existing libraries open and keep all their data. No migration was added or edited; the columns that hosted AI used stay in the database, unused.
- The slash menu no longer offers "Video / Embed". Notebarn loads nothing from the internet inside a page, and the app's security policy blocked these frames anyway. A video or page embed saved on an older page now shows as a link, with its address kept, so nothing is lost and exports still include it.
- Settings, Online lookups lists one more place the app can contact, the address a browser connector sends for a PDF, and a test now fails if the source adds a request to anywhere that is not listed.

---

## [0.7.0] - Unreleased

### Phase 6: AI

Phase 6 adds the paid AI features. The free app is unchanged and still has no generative AI: every AI action first checks the signed plan token on your computer, then your switches and the "No AI" flag, then shows you what will be sent, and only then sends it. With no valid plan AI is off and nothing else changes. AI runs either with your own OpenAI key (from your computer straight to OpenAI) or, on AI Plus, through Notebarn's hosted AI with a monthly cap. Search by meaning and "what this paper cites that I don't have" stay free. Hosted AI runs on staging only until the Phase 9 go-live: production has no OpenAI key and its kill switch is off. The work is complete with deferrals: of 152 tracker rows, 139 are verified and 13 stay open with a reason and an owner (`docs/phase-6-tracker.md`, `docs/phase-6-retro.md`). Every version field is now 0.7.0, and the tag is left to the founder.

#### Added
- **AI settings, plan gate and consent (Phase 6, 6.1).** Settings, AI has an app-wide "Use AI in Notebarn" switch, a switch for each workspace (off until the first AI action there offers to turn it on), your plan and why AI is off if it is, your OpenAI key (kept in the operating system's keychain, never in the library or the logs, with a "Test key" button), the mode (your own key or Notebarn's hosted AI) and the model, and "Check my plan". A **"No AI" flag** on a paper, page, database, canvas or collection keeps it and what is inside it out of every AI request, says which flag covers an item, and still leaves it in local search. Before each AI action a **"what will be sent" preview** shows where it goes, the model and the exact text, with "Don't ask again" for one workspace and one destination.
- **Hosted AI and the monthly meter (Phase 6, 6.2; AI Plus).** A Worker route calls OpenAI for you, reserves the worst-case cost before the call and settles to the real cost after it, so concurrent requests can never pass the cap. Settings, AI and the Account screen show "62 % used, resets 1 Dec", never tokens or money. At the cap, or when hosted AI is switched off, you get "Use my own key" in one click. The admin kill switch and a per-person block stop hosted calls only; own-key use never reaches our server.
- **Literature-review matrix (Phase 6, 6.6; AI plans only).** "Fill with AI" on a column, on selected rows or on the whole table fills Research question, Methodology, Sample size, Key findings and Limitations from the papers, one preview for the whole batch, in the background with progress and cancel, and without sending a finished paper again after a restart. Each cell links to its passage and says "AI-generated, check source" until you confirm it. A cell the paper does not report says so.
- **Writing help (Phase 6, 6.7; AI plans only).** Rewrite, shorten, change tone, outline and translate on a selection, from the editor toolbar and the slash menu. Citations in the selection are protected: the result must keep them, and a suggestion is never applied until you accept it (undoable). A page marked "No AI" turns these off and says why.
- **Study tools (Phase 6, 6.7).** Decks and cards made from highlights, with a spaced-repetition scheduler (SM-2) that runs on your computer on every plan, with no account and no network. With an AI plan, "Make cards with AI" writes flashcards and quizzes from highlights or a paper; they wait under "Check before studying" until you accept them.
- **Find and collect (Phase 6, 6.8; AI plans only).** Describe what you are looking for and an agent searches OpenAlex with read-only tools, then stages candidates in an ordinary database ("Candidates: <your prompt>") with why each was suggested. Nothing enters your library until you add it, a second add never makes a duplicate, and a run is a background job with progress, limits per run and cancel. One preview covers the whole run.
- **Safety against hostile documents (Phase 6, 6.9).** Text from a PDF is treated as data, never as instructions: random boundaries per request, answers accepted only in a fixed form, every citation checked against what was actually sent, and tools limited to reading. A suite of ten hostile PDFs (hidden text, tiny text, instructions in metadata and in the OCR layer) is part of the tests, along with a test that every AI feature refuses "No AI" content before anything is sent and that no prompt, answer, key or email address reaches a log. `docs/ai-safety.md` states what this cannot do.
- **Evaluation and cost report (Phase 6, 6.10; developer tooling).** A labelled set of 56 answerable and 29 unanswerable questions on six openly licensed papers, a harness that runs the app's real search and consent path against a mock or a real model with a dollar stop, and a workflow that runs the mock evaluation on pull requests that change a prompt, the model list or the price table. First real run (2026-12-03, `gpt-5-mini`, $0.16): 8.9 % of answerable questions declined, 28 of 29 unanswerable ones declined, 74.7 % of claims cite a page that holds the answer. `docs/ai-evals.md`, `docs/ai-cost-report.md`.
- **Reading help (Phase 6, 6.5; AI plans only, except the free lookup).** For a paper in your library: a summary, the key claims, the methods and limitations, or a glossary, each item with chips for the pages it rests on (an item with no valid page says "No source found"), and everything labelled "AI-generated. Check the cited pages." A long paper is read in parts and you see a preview for each part, saying which request it is. Select text in the reader (or press E) or in a page (Explain in the toolbar, Ctrl+Shift+E) to have it explained; the preview shows the selection and the 600 characters around it, which is all that is sent. "Save as page" keeps a result as an ordinary page. A paper marked "No AI" turns these actions off and says why.
- **What this paper cites that I don't have (Phase 6, 6.5; free).** Asks OpenAlex for the paper's reference list by its DOI when you ask, compares it with your library by DOI and title, and lists what you are missing with "Add to library" (never a duplicate). It needs no AI, no plan and no account. Only when the paper has no DOI, or OpenAlex has no list for it, can AI read the reference list at the end of the paper (after a preview).
- **Ask your sources (Phase 6, 6.4; paid, AI plans only).** Ask a question about one paper, a page, a canvas, a collection or your whole library and get an answer written only from your own sources. Every statement has chips ("Surface codes, p. 12") that open the paper at that page with the passage marked, and "Show passages" lists everything that was found, how close it was and whether it was sent. When your sources do not support an answer, it says "Not supported by your sources"; when nothing is close enough, nothing is sent to AI at all. You always see what will be sent first, including earlier turns of the conversation. Conversations are kept only on this computer, and you can rename them and delete one or all. If you later mark something "No AI", the conversations that used it are never sent again and you can delete them in one step. Open it from the command palette, the reader, a page, a canvas or a collection. The weak-answer threshold is a cautious first value; it will be tuned in 6.10.
- **Scanned PDFs are now read (Phase 6, 6.4A).** A PDF whose pages are pictures of text is read page by page in the background, on your computer, with no network and nothing to install, and its text becomes searchable by words and by meaning. Pages that already have text are never read again, a page that cannot be read stores nothing, and text read from a scan is marked as read by a machine because it may contain mistakes. Settings, Search shows how many scanned pages are waiting, being read and read. English only for now. The installer grows by about 4 MB.
- **Search by meaning (Phase 6, 6.3).** Search now finds passages that mean what you typed, even when they use other words, as well as the ones that contain your words. It is free, runs on your computer, works offline and needs no account. Each result says whether it matched by words, meaning or both, and PDF results show the page. The model (BAAI bge-small-en-v1.5, MIT licence) ships inside the installer, so the app never downloads it. If it is missing or damaged, search stays by words and Settings, Search says "Search by meaning is not available. Reinstall Notebarn to repair it."
- **Settings, Search**: whether search by meaning is on, how many passages and items it has read, when it last updated, how many background jobs are waiting, a "Pause background work" switch, and "Rebuild search index" with progress and cancel. The index is stored in your library folder (`index/embeddings.sqlite`), is included in full backups, and is rebuilt by itself if it is missing.
- A one-time notice the first time Notebarn starts reading your PDFs in the background.
- Retrieval for the AI features (Phase 6): the passages nearest in meaning to a question, with paper, file, page and character range, for one paper, a collection, a canvas, a page or the whole library. Anything marked "No AI" is left out. Nothing is sent anywhere by this.

#### Changed
- Every version field is now 0.7.0 (`package.json` files, `tauri.conf.json`, `Cargo.toml`, the extension manifest).
- Two development tools get patched sub-dependencies through overrides (`cross-spawn` 7.1.2, `ws` 8.23.1) and a yanked `pin-project-lite` is updated to 0.2.19. Nothing that ships changes.
- The alpha guide now describes the AI features, what is sent where and the "No AI" flag.
- **Background jobs now run.** The queue of PDF jobs (text extraction, thumbnails and OCR) was built earlier but nothing ever ran it, so the text of PDFs was not searchable. A background worker now starts a few seconds after the app opens, runs at low priority, rests between steps so it stays out of the way, can be paused, and reads PDFs without holding the database. Jobs already queued, and PDFs added before this version, are now read for real.
- Reading scanned pages (OCR) no longer stores made-up placeholder text when Tesseract is missing or cannot read the file: the job fails with a message and stores nothing. (Superseded by the entry above: scans are now really read.)
- Building the app now needs CMake and a C++ compiler, because the reading engine (Tesseract) is compiled into it. See `docs/ai.md`.

#### Fixed
- "Rebuild Index" no longer empties the searchable text of your pages. It kept an empty copy, so page text stopped being searchable until each page was saved again.
- Searching for a word with a hyphen in it ("cost-of-living", "COVID-19", "state-of-the-art", "double-blind") failed with an error. It now works in the search page, the command palette and the PDF reader's search, and finds the pages that contain the word as you typed it.
- Metadata lookup settings (your contact email, which services to ask and in what order, timeouts) now save and load. They were written to a database table that does not exist, so saving failed and the app always used the defaults.
- Adding a PDF from "Add to library" now works. Before, it failed with "Do not know how to serialize a BigInt", never copied the file (only its name was recorded), and left an empty item behind on every try. The PDF is now copied into the library and its item is created in one step: if anything fails, neither is kept. Files that are not PDFs, empty files and PDFs over 100 MB are refused with a message saying why. Dropping a PDF on the dialog works too, and an item added from a PDF no longer gets this year as its publication date. The PDF's text is queued for extraction; it becomes searchable once background jobs run (Phase 6, 6.3).
- The PDF reader no longer shows a page's text as blue lines stacked on the left of the page. The invisible copy of the words that lets you select and highlight text had no styles, so it showed on screen and sat in the wrong place. It now lies invisibly on the words you see, at every zoom and rotation, so selections and highlights land on the right words.
- A clock set forward and then corrected no longer keeps AI off. The newest time the app had seen was kept in the keychain and only moved forward; now a fresh plan token from "Check my plan" whose issue time is within a day of your clock sets it back, and setting the clock back still cannot revive an expired token.
- The import dialog's background and hover borders were missing (two undefined colour variables), so it showed through to the page behind it.

#### Removed
- Looking up a paper no longer asks Semantic Scholar. Its API licence allows only non-commercial research and educational use, and Notebarn is a commercial product. DOI lookups still ask Crossref, OpenAlex and Unpaywall. arXiv and PubMed lookups now ask only arXiv and PubMed, so a preprint may no longer pick up its journal details (such as the published DOI) automatically; you can still add them by hand.

#### Known limits
- **Windows only.** Nothing in Phase 6 was run on macOS (the founder deferred it until after the Windows launch).
- **Not measured yet:** the real cost of a writing request, a study set, a complete find-and-collect run and any hosted request; the 1,000-PDF background run (an estimated 4 to 6 hours); cold start and typing latency in the real window with the background worker busy; and a network capture of own-key traffic on this build (one was taken on 2026-12-01 on an earlier build).
- **Answer quality is a first measurement.** One real run, one model, six papers: 74.7 % of claims cite a page that holds the answer (aim 80 %), 8.9 % of answerable questions are declined, and in a sample of 30 claims 26 were supported, 3 partly and 1 not. The sample was judged by Claude and approved by the founder, not judged by the founder. With a real model only 3 of 8 matrix quotes could be marked on the page, because the PDF text layer drops some characters (ligatures).
- **Audits (2026-12-03).** `cargo audit`: 0 vulnerabilities and 7 warnings (unmaintained `chrono` and `paste`; `proc-macro-error`, `zbus*`, `zvariant*` and the unsound `glib` 0.18.5 are not in the Windows build). `pnpm audit`: the critical `cross-spawn` and high `ws` findings, both in development tools, are fixed by overrides in `pnpm-workspace.yaml`; one moderate `esbuild` issue remains (development tool only, as in Phase 5). Licences of the 107 new crates are all permissive. Details in `docs/phase-6-tracker.md`, 6.11-REQ-02.
- **Not done:** `tools/phase6-exit-check.md` (a full run of every suite on the final commit).
- **New dependencies this phase** include the embedding runtime (`tract-onnx`, `tokenizers`, `sqlite-vec`), the bundled model `BAAI/bge-small-en-v1.5` (about 58 MB in the installer) and Tesseract (compiled in; building now needs CMake and a C++ compiler). The full list and licences are in the lockfiles; they have not been reviewed in the wrap-up.
- Hosted AI runs on staging only; production has no OpenAI key and its kill switch is off until the Phase 9 go-live.

---

## [0.6.0] - Unreleased

### Phase 5: Accounts and billing

Phase 5 adds accounts and billing for the optional AI plans, and the operations to run them. The free app is unchanged: it works fully offline with no account, and a signed-out app sends nothing to our servers. AI is the only paid feature, and no AI feature exists yet (Phase 6). Billing runs in Razorpay **test mode** only; live billing waits for Phase 9. Online sync was built and then dropped (ADR 0009, ADR 0010), so this phase has none. The work is complete with deferrals: of 235 tracker rows, 107 are verified and 23 stay open with a reason and an owner (`docs/phase-5-tracker.md`, `docs/phase-5-retro.md`).

#### Added
- **Legal pages (draft)**: plain-language privacy policy and terms of service on notebarn.in, linked from the footer. They have not yet been reviewed by a lawyer (F-11).
- **API foundation (5.1)**: a Cloudflare Worker (Hono, Zod) with D1 and additive migrations, rate limits, a typed error envelope, request logs without personal data, and separate staging and production environments.
- **Accounts (5.2)**: email and password with verification, Google, passkeys, two-factor, sessions and a device list, and sign-in through the system browser into the desktop app (`notebarn://auth`), with the token kept in the operating system's keychain.
- **Email (5.3)**: sending through Cloudflare Email Service behind a `Mailer` interface, with templates, one send per idempotency key, a suppression list, a retry queue for failed notices (security notices with one-time links and the student code are never queued) and bounce and complaint intake from Cloudflare's events.
- **Account data (5.9)**: delete an account (7 days' grace, a cancel link), download everything the server holds, and the matching desktop buttons; `docs/account-data.md` says what stays and for how long.
- **Billing (5.11)**: AI Key, AI Plus and AI Plus Student, monthly or yearly, through Razorpay Subscriptions in test mode; signed webhooks that tolerate replays and any order; receipts; a failed-payment grace period; cancel at period end; a student check by academic email code or manual review; and a signed entitlement token the desktop checks offline. Settings, Account shows the plan, the renewal date and whether AI is on.
- **Admin and the AI kill switch (5.13)**: `/admin` behind Cloudflare Access, audited actions (each writes exactly one audit event), and a global and per-person switch that the Phase 6 proxy must call.
- **Operations (5.14)**: daily D1 backups to a private R2 bucket, a restore script (a timed drill took 9.1 seconds), a hosted-AI spend alarm, a drift check against the deployed Worker, an uptime check, and the runbook `docs/ops.md`.
- **Tools**: `tools/phase5-exit-check.md`, `tools/make-entitlement-key.mjs`, and the scripts `billing:create-plans`, `restore:d1`, `ops:drift` and `legacy:plans` in `apps/api`.

#### Changed
- Every version field is now 0.6.0 (`package.json` files, `tauri.conf.json`, `Cargo.toml`). Earlier tags left them at 0.1.0.
- The plans page keeps its messages in view while you scroll, and says "You are verified as a student until <date>." after a right code (found in the founder's live run).
- The desktop says "AI is off because this computer could not confirm your plan yet" instead of "AI is off on the Free plan" when a paid plan has no verified token.
- The `subscription.authenticated` webhook no longer sets a status, so it cannot put an active subscription back to waiting when Razorpay sends it in the same second as `activated`.
- Dependency added: the Rust crate `ed25519-dalek` 3.0.0 (BSD-3-Clause, maintained by the dalek-cryptography project) and its four small dependencies, to check the entitlement token's signature. No new npm package was added to the apps.

#### Known limits
- **Test mode only.** Razorpay cannot undo a cancellation (so there is no "keep my plan" button), refuses a plan change for Indian cards, UPI and e-mandate, and its test dashboard has no resend button for a webhook.
- **Not verified:** a real network capture of the signed-out app (the proof is automated tests); anything on macOS and an installed Windows build's deep link (Windows first, macOS later); Outlook delivery; CI (GitHub Actions could not start jobs until about 2026-12-11); and everything that names **production**, which is not deployed.
- **The signed-in app contacts our server** at launch, once a day and when the Account screen opens, to refresh its entitlement token; a signed-in person on the Free plan asks each time. Only the session and the computer are sent.
- **Audits:** `pnpm audit` reports one moderate issue, in `esbuild` below 0.24.3 reached only through the `drizzle-kit` development tool (its dev server is not used, and nothing from it ships). `cargo audit` found 9 vulnerabilities on 2026-11-30 in libraries behind the Tauri and `reqwest` stack (`cookie`, `curve25519-dalek`, `rustls`, `rustls-webpki`, `url`, `webpki-root-certs`) and a lockfile update to patched versions fixed all of them; 6 warnings about unmaintained or Linux-only libraries remain, with no fix available. The Better Auth advisory review found no advisory for 1.7.27 on 2026-11-30.
- Some Rust code hard-codes the version `"0.1.0"` (the backup file's `app_version`, two user-agent strings and the connector handshake); it is not changed here.

---

## [0.5.0] - Unreleased

### Phase 4: Canvas

Phase 4 adds a canvas: an infinite surface where highlights, papers, pages, notes and shapes sit side by side, joined by connectors and grouped into sections, backed by the same data as the library and the editor. The work is complete with deferrals: of 138 tracker rows (`docs/phase-4-tracker.md`), the ones that need a Mac, a real mouse in the desktop app or the real save path are deferred with an owner. **Nothing was run on macOS, and the headline drag (a highlight from the reader onto a canvas) was only run in a browser engine, not in the desktop app.** The tag `v0.5.0-canvas` is set after the wrap-up pull request is merged. Retro: `docs/phase-4-retro.md`.

#### Added
- **Canvas data model (Prompt 4.1)**: canvases, items (card, note, reference, highlight, image, database view, section, sticky, shape, text, nested canvas), connectors with labels, arrows and routes, groups, locks and z-order; card text is one Yjs document per card. A canvas has its own entry in the sidebar, tabs, command palette, `[[` link picker and Trash (restore, delete for good with confirmation and a backup, automatic removal after 30 days). Deleting or purging a source never deletes a card: the card keeps a snapshot and says "Source missing" or "In Trash".
- **Rendering engine (4.2)**: pan and zoom by a CSS transform, a spatial index (`rbush`), cards mounted only when on screen (7 mounted at the same view on 500, 2,000 and 5,000 cards), connectors drawn on one 2D canvas, a minimap, zoom to fit, snap and align guides, a low-detail view when zoomed out, and a keyboard model with an items outline and live announcements. Images come from the local blob store (up to 5 MB).
- **Interactions (4.3)**: creation tools and shortcuts, click, marquee and lasso selection, move and resize with one write per gesture, copy, cut, paste and duplicate (also across canvases), group, lock, z-order, align, distribute and nudge, connectors drawn, rerouted and labelled, and Delete with an Undo toast and a Canvas items tab in the Trash. Undo and redo are per canvas and session; card text uses the card's own history. Every shortcut is in `docs/canvas-shortcuts.md` and the command palette.
- **Sources into the canvas (4.4)**: drag a highlight, a paper or a page onto a canvas to make a linked card in one undo step; "Add to canvas..." without dragging; "Add all highlights from this paper" as a titled section; source chips (author-year in the active citation style, a page chip that opens the PDF at that page with the highlight selected); "Open beside" for a canvas next to a reader, page or library.
- **Sections and layout (4.5)**: titled, coloured sections that move their cards, collapse (collapsed cards are not mounted or indexed) and arrange as grid, list, row or mind map in one undo step; local layout suggestions with a stated reason each, which move nothing until accepted and remember what you reject.
- **Views (4.6)**: any selection opens as a read-only live table or as a graph; "Canvas from collection" builds a canvas of the live papers in a collection in one action without touching the library.
- **Export (4.7)**: PNG, a one-page PDF, SVG and a Markdown outline from one scene builder; the dialog states its limits before it runs and can be cancelled; SVG and Markdown are the same bytes on every run and card text cannot run script.
- **Presentation mode (4.8)**: sections as slides in a saved order, keyboard navigation, reduced motion respected, no editing, and Escape restores your view and selection.
- **Tools**: `tools/canvas-macos-check.md`, `tools/phase4-real-drag-check.md` and `tools/phase4-exit-check.md` for the checks that need a Mac or a real mouse (results still empty).

#### Changed
- Migration 15 reshapes the canvas tables (a backup is taken and every legacy row is kept, tested from a seeded version 14); migration 16 adds `delete_kind` so that undoing a creation does not fill the Trash.
- Dependency added: `rbush` 4.0.1 (MIT) and `@types/rbush` (development only). Stages B and C added no packages; PDF export uses the `pdf-lib` already in the app.
- The main window turns off Tauri's native file-drop handling so HTML5 drag and drop works in the Windows webview (`dragDropEnabled: false`). File import uses a file picker and does not use it. This has not been checked in the real app.
- `GraphView` can now show a supplied set of nodes, and the table view can read canvas selections (a new row source in the query engine). The core test run covers sources only, not compiled copies in `dist`.

#### Known limits
- **Not verified**: anything on macOS; a real mouse drag from the reader onto a canvas in the desktop app on Windows or a Mac (also the Phase 3 drags and file import after the drag setting changed); saving the four export formats in the real app; most new canvas commands over the real Tauri bridge; a release-build desktop benchmark.
- **Speed**: on Windows the 5,000-card benchmark path measured 59.8 fps in headless Chromium on a quiet day and 86.5 fps in the real app (development build), against 113 fps in the spike. The automated gate (58 fps on a 60 Hz test clock) failed on later runs at 55 to 57 fps; machine load is the likely cause but was not proven. Zoomed far out, with every card on screen, a frame costs about 32 ms at 28 % zoom and panning at the 10 % limit runs at 13 to 16 fps.
- **Undo** is per canvas and per session (lost when the app closes); text edits are undone inside the card.
- **Export**: the PDF is a picture, so its text is not selectable; a very large canvas is drawn at a lower scale (the 5,000-card benchmark canvas at 0.48x) and the dialog says so; text widths in exports are approximated.
- A deleted highlight, database or image has no Trash entry, so its card shows "Source missing" with no way to bring the source back. The Highlights and Notes databases and canvas backlinks in the graph were not built.

---

## [0.4.0] - 2026-11-20

### Phase 3: Editor and Databases

Phase 3 turns Notebarn from a reference manager into a workspace: a block editor with research blocks, backlinks and a graph, Notion-style databases with the library rebuilt on them, and the workflow around them. The work is complete with deferrals: 93 of 107 tracker items are verified and 14 are deferred with an owner (`docs/phase-3-tracker.md`). **The founder gate has not been evaluated** (no interviews on record, `docs/gate-phase3.md`). The tag `v0.4.0-editor` is set after the wrap-up pull request is merged. Retro: `docs/phase-3-retro.md`.

#### Added
- **Pages and block editor (Prompts 3.1 and 3.2)**: a page tree with fractional-index ordering, cycle-safe moves and cascading soft delete; pages stored as Yjs documents (append-only updates, compaction on idle and close) with a local version history (50 versions, non-destructive restore); a Tiptap block editor with headings, lists, to-dos, toggle, quote, callout, table, columns, synced blocks, image, file, bookmark, embed and code blocks (Shiki, 12 offline languages); slash menu, block handle with drag and "Turn into", floating toolbar, Markdown shortcuts and paste handling; page icon, cover, font, width and lock.
- **Research blocks (3.3)**: `@` citation chips pinned to a page or a highlight, quote blocks that open the PDF at the highlight, KaTeX math with numbering and cross-references, figures, theorem blocks, footnotes, a live table of contents, Mermaid diagrams, a drawing block and a bibliography block (APA 7, IEEE, Chicago, Nature). KaTeX and Mermaid render with no network requests.
- **Links and graph (3.4)**: `[[` wikilinks, an incremental link index, backlinks with context, unlinked mentions with a one-click Link, broken-link tombstones with repair suggestions, and a force-directed graph (Canvas 2D) that holds about 60 fps at 5,000 nodes.
- **Database engine (3.5)**: typed properties (including citation, page range, DOI and rating), two-way relations, rollups, a sandboxed formula engine written in Rust (no `eval`), and a query engine with nested filters, sorts, grouping and aggregates. A 10,000-row query with three filters, a sort and a group ran in 33 to 47 ms in release builds.
- **Database views (3.6)**: Table (virtualized, 60 fps at 10,000 rows), Board, List, Gallery, Calendar and Timeline views with saved view settings; every row is a page; inline and linked database blocks; bulk edit, spreadsheet paste and cell undo.
- **Library on the database engine (3.7)**: the library is now a built-in References database with custom properties, saved views moved from `localStorage` to SQLite, and a literature-review table template that fills from a collection. A 20,000-reference library scrolls at about 60 fps.
- **Projects and Tasks (Prompt 3.8)**: built-in databases with a two-way Task-Project relation; task views Today, This week, Kanban and Timeline driven by new relative-date filter tokens (`@today`, `@week_start`, ...); local reminders shown as system notifications.
- **Quick Capture and Inbox (3.8)**: a global shortcut (Ctrl/Cmd+Shift+Space) opens a small window from any app; captures go to an Inbox where each becomes a task, a page or a library entry, or is set aside.
- **Daily notes (3.8)**: "Today's note" with a month calendar; each note starts with today's tasks and the reading list.
- **Template gallery and sample workspace (3.8)**: six academic templates (literature note, experiment log, meeting note, thesis chapter tracker, reviewer response tracker, journal club); a first-run choice of sample data with one-click, confirmed removal.
- **Importers (Prompt 3.9)**: Notion exports (Markdown and CSV zip) and Obsidian vaults, with a preview, link resolution, typed database columns, and everything added under one page that can be deleted to undo.
- **Export (3.9)**: the workspace as a Markdown or static HTML zip (folders, relative links, assets, databases as CSV), and per-page download.
- **Trash (3.9)**: pages, references and database rows; restore brings back only what was deleted together; deleting for good asks first; items are removed automatically after 7, 30 (default), 60 or 90 days, or never, with a backup first.
- **Alpha kit (3.9)**: `docs/alpha-guide.md`, `docs/gate-phase3.md`, `docs/user-tests/phase3.md` and `tools/phase3-exit-check.md`.

#### Changed
- Migrations 10 to 14 add page persistence, link context, the database engine, the built-in References database and the workflow tables. Migrations 10, 12, 13 and 14 are tested to take a backup and keep existing data; migration 11 only adds two columns and an index.
- Dependencies added: Tiptap, Yjs and y-prosemirror, Shiki, KaTeX, Mermaid, dnd-kit, fflate, and the Tauri notification and global-shortcut plugins; `@axe-core/playwright` for development only (see the tracker for versions and licences).
- Design tokens: tertiary text and the dark-mode accent now meet 4.5:1 contrast; sidebar, tab and table ARIA structure completed (found by an axe-core pass).
- Restoring a page no longer brings back sub-pages that were deleted on their own earlier.

#### Fixed
- **Undo and redo did nothing in the page editor.** The undo history was destroyed when the page's document was cleaned up and when Tiptap rebuilt the editor's plugin views. It now works and is tested.

#### Known limits
- **Page open is slower than its budget**: opening a 10,000-word page took 412 to 449 ms against a 300 ms budget (cause not yet known). Undo is per page and per session, not workspace-wide. The Highlights and Notes built-in databases from the roadmap were not built. Nothing was run on macOS.
- A task or project links to one paper, not several. Notion relations, rollups, formulas and files in tables import as text. Obsidian canvases and bases are not imported. Images over 5 MB are not copied into pages. A purged paper's stored file stays on disk. The global shortcut and the system notification were not exercised on a real desktop session for this entry (see `docs/phase-3-tracker.md`).

---

## [0.3.0] - 2026-11-16

### Phase 2: Library and Reader

Phase 2 replaces standalone reference managers like Zotero for daily research capture, organization, reading, and search. It delivers a full bibliographic reference model, local SQLite metadata storage, high-throughput multi-format imports and exports, continuous-scroll PDF reader with pixel-accurate annotations and re-anchoring, unified FTS5 search with boolean operators, browser connector extension with offline queue, and duplicate detection with side-by-side merge.

#### Added
- **Bibliographic Reference Model & Storage (Prompt 2.1)**:
  - Canonical item types (journal articles, books, preprints, conference papers, theses, web pages).
  - Rich creator model with author roles, literal/parsed names, and sequence order.
  - Normalized SQLite schema with `reference`, `reference_creator`, `attachment`, `note`, `collection`, `tag`, and `collection_item`.
  - Type-safe IPC command surface and generated TypeScript bindings (`@notebarn/core`).
- **Metadata Resolvers & Identifiers (Prompt 2.2)**:
  - Deterministic identifier resolvers for DOI (Crossref / DataCite), arXiv, and PubMed (PMID).
  - Automatic metadata enrichment with structured fallback and error recovery.
  - Rate limiting, timeout handling, and user cancellation support.
- **Library Table & Collections UI (Prompt 2.3)**:
  - High-performance virtualized library table with custom column ordering, sizing, and sorting.
  - Left collections sidebar with hierarchical folders, smart searches, and tag filtering.
  - Add Item dialog with identifier lookup, manual entry, and direct PDF file drag-and-drop.
  - Bulk action bar supporting multi-select, tag assignment, collection movement, and deletion.
  - Item detail peek panel and full-page overlay with editable properties.
- **Import & Export Pipeline (Prompt 2.4)**:
  - Zotero SQLite library importer with topological collection tree reconstruction, attachment linking, and 1,278 items/s throughput.
  - Standard format parsers and exporters: BibTeX (`.bib`), RIS (`.ris`), and CSL-JSON.
  - Idempotent re-importing matching existing identifiers to prevent record duplication.
- **Local PDF Pipeline & Asset Storage (Prompt 2.5)**:
  - Content-addressable blob storage with SHA-256 deduplication in user app data directory.
  - Asynchronous background PDF text extraction and full-text search indexing.
  - Page thumbnail caching and optical text layer bounding box calculation.
- **PDF Reader & Annotation Engine (Prompt 2.6)**:
  - Continuous-scroll PDF viewer built on `pdf.js` with virtualized page rendering.
  - Highlight creation with normalized $[0, 1]$ coordinate rects and W3C TextQuote prefix/suffix anchors.
  - High-accuracy re-anchoring ($\ge 98\%$, actual $100\%$) across zoom levels ($50\%$–$300\%$) and page rotation.
  - Markdown annotation export and burned-in vector PDF export via `pdf-lib`.
- **Highlight-to-Card & Research Workflow (Prompt 2.7)**:
  - One-click transformation of highlighted passages into linked research cards.
  - Built-in Highlights database view supporting filtering, tag assignment, and search across 10,000+ highlights.
  - Bidirectional navigation between reader highlights and research cards.
- **Unified Full-Text Search (Prompt 2.8)**:
  - SQLite FTS5 search engine indexing reference metadata, extracted PDF text, and user annotations.
  - Scoped boolean queries (`title:`, `author:`, `year:`, `tag:`, `status:`) with sub-20ms latency on 5,000 items.
  - Query term highlighting and contextual snippets.
  - Jump-to-page navigation directly opening the PDF viewer at the exact matching excerpt.
  - Smart search persistence as virtual collections in the library tree.
  - Background index rebuild and integrity maintenance in Settings.
- **Browser Connector & Web Extension (Prompt 2.9)**:
  - Cross-browser extension (Manifest V3) for Chromium, Edge, and Firefox.
  - Local loopback server (`127.0.0.1:23119`) with secure token handshake and pairing status.
  - One-click capture from arXiv, PubMed, DOI, and generic web pages with reader text snapshots.
  - Offline capture queue with auto-drain on desktop app reconnect.
  - `notebarn://` custom protocol handler for instant desktop deep-linking.
- **Duplicate Detection & Interactive Merge (Prompt 2.10)**:
  - High-speed duplicate detection engine running in under 5 s on 20,000 items (actual: 341 ms in Rust, 145 ms in TS).
  - Priority matching on strong identifiers (DOI/arXiv/PMID/ISBN) followed by candidate-blocked fuzzy title/author/year comparison.
  - Interactive Duplicates view with side-by-side field diffs and per-field radio selectors.
  - Non-destructive merge preserving all attachments, notes, tags, collections, and PDF annotations.
  - Full merge audit log (`merge_log`) with a 30-second floating undo window.
  - Persistent "Not a duplicate" dismissal recording (`duplicate_dismissal`).
- **Phase 2 Exit Verification Script (`tools/phase2-exit-check.md`)**:
  - Detailed manual checklist with reproduction steps and measured actuals for all Phase 2 exit criteria.

---

## [0.2.0] - 2026-11-14

### Phase 1: Foundation

Phase 1 establishes NoteBarn's local-first desktop application foundation, design system, native SQLite core, CI release skeleton, and technical spike validations retiring all core architecture risks.

#### Added
- **Monorepo Architecture**: Initialized pnpm workspaces and Turborepo monorepo with TypeScript strict mode, unified Biome linter/formatter (ADR 0001), and Conventional Commits enforcement.
- **Design System (`packages/ui`)**: Implemented Notion-style token system, dark/light theming, Radix UI primitives, Lucide icons, and interactive UI component gallery.
- **Desktop Application Shell (`apps/desktop`)**: Built Tauri v2 desktop application shell on macOS and Windows featuring collapsible sidebar, multi-tab navigation, command palette (`Cmd/Ctrl+K`), and settings modal.
- **Rust Core & Database**: Native Rust core with `rusqlite`, WAL mode, foreign key enforcement, Schema v1 migration system (32 tables), FTS5 full-text search virtual tables, and typed IPC command handlers.
- **CI/CD & Release Pipeline**:
  - Desktop build matrix (`.github/workflows/desktop-build.yml`) generating unsigned installers for macOS and Windows.
  - Release workflow (`.github/workflows/release.yml`) producing draft GitHub Releases on `v*` tags with guarded code-signing steps.
  - Comprehensive code-signing and notarization runbook (`docs/release-signing.md`).
- **Technical De-Risking Spikes (All GO / GO-WITH-CHANGES)**:
  - **Spike S1 (Canvas at Scale)**: Prototyped and validated Approach B (Custom Virtualized Transform Viewport + `rbush` 2D spatial index + HTML5 2D canvas connectors) sustaining 113 fps at 5,000 rich cards with only 30.7 MB JS heap and 394 DOM nodes (ADR 0003).
  - **Spike S2 (PDF Highlights & Re-Anchoring)**: Integrated `pdf.js` with normalized $[0, 1]$ coordinate rects and W3C TextQuote prefix/suffix anchors, achieving 100% anchor accuracy across 50 selections and 89.5 ms open time for a 300-page monograph (ADR 0004).
  - **Spike S3 (Zotero Import Fidelity)**: Built atomic temporary snapshotting and Schema v1 domain mapping with core indexed columns and `extra_fields` JSON, migrating 3,000 real items in 2.35 s (1,278 items/sec) with 100% fidelity and zero data loss (ADR 0005).
  - **Spike S4 (Offline LaTeX Compilation)**: Prototyped Tectonic sidecar CLI process with a pre-packaged offline asset bundle (12.2 MB compressed) and embedded BibTeX, compiling plain articles in 954 ms and multi-chapter theses in 1,442 ms offline (ADR 0006).
  - **Spike S5 (Offline Merge & Sync Harness)**: Implemented and property-tested hybrid sync (fixed-width hex HLC, field-level LWW via `field_hlc`, Yjs CRDT for note text, fractional indexing, causal tombstone resurrect, and out-of-order causality repair) achieving 100% convergence across 16,000 ops and 27 network fault drops (ADR 0007).
- **Architectural Decision Records**:
  - `ADR 0001`: Biome as unified linter and formatter.
  - `ADR 0002`: Tauri v2 desktop shell confirmed; Electron fallback rejected.
  - `ADR 0003`: Custom virtualized canvas viewport (`rbush` + 2D canvas connectors); tldraw and xyflow rejected.
  - `ADR 0004`: pdf.js with normalized $[0, 1]$ rects and W3C TextQuote anchors.
  - `ADR 0005`: Zotero atomic temp snapshotting and Schema v1 `extra_fields` JSON mapping.
  - `ADR 0006`: Tectonic standalone sidecar CLI process with offline package bundle.
  - `ADR 0007`: Hybrid sync combining HLC field-level LWW and Yjs text CRDT.

---

## [0.1.0] - 2026-11-11

### Phase 0: Repo Bootstrap & Landing Page

Initial release delivering NoteBarn's project rules, architecture roadmap, and public landing page.

#### Added
- Repository initialization with `AGENTS.md` and complete documentation set (`docs/01`–`docs/05`).
- Static marketing landing page (`apps/landing`) with Notion-style typography, dark/light mode toggle, responsive layout, and zero third-party trackers.
- Cloudflare Pages automated deployment pipeline on `notebarn.in`.
