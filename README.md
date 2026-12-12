# Notebarn

> **Notebarn is not actively developed.** It is released under GPL-3.0-or-later; forks and community maintenance are welcome. Nobody is promised to answer issues, review pull requests or publish releases. Read [GOVERNANCE.md](GOVERNANCE.md) before you rely on it, and [docs/handoff.md](docs/handoff.md) if you want to take it over.

Notebarn is one workspace for what a student or researcher reads, thinks, writes and cites: a reference manager, a PDF reader, a block editor with databases, and a visual canvas. It is a desktop app for Windows and macOS that works offline.

It is **free, open source and has no account**. Nothing is paid and Notebarn runs no server for the app. AI features are optional and use your own OpenAI key. Without a key, AI is off and everything else works.

## Screenshots

Real screenshots, taken by `pnpm guide:screenshots` from the app in its sample workspace.

![The library: a table of papers with Check references, Import and Export in the toolbar.](apps/landing/assets/guide/library-overview.png)

| Citations | Canvas |
|---|---|
| ![A page with a citation and its bibliography.](apps/landing/assets/guide/citations-insert.png) | ![A canvas with two cards joined by an arrow.](apps/landing/assets/guide/canvas-connect.png) |

The website at [notebarn.in](https://notebarn.in) has [the user guide](https://notebarn.in/guide/) with three worked examples, [the privacy page](https://notebarn.in/privacy) and the [install steps](https://notebarn.in/download).

## What it does

- **Library.** Import from Zotero, BibTeX, RIS, CSL-JSON, EndNote XML or a list of DOIs. Collections, tags, saved searches, duplicate merging with undo.
- **Reader.** PDF reading with highlights and notes, local OCR for scanned pages, a reading queue.
- **Writing.** Block editor, linked pages, databases with views, citations in the CSL styles, export to Word, PDF and Markdown.
- **Canvas.** Arrange papers, highlights and notes in space.
- **Checks.** Reference verification against open scholarly records, retraction notices and a pre-submission checklist. These flag things for you to look at; they do not certify anything.
- **Your data.** A local SQLite library, backups, export and import of the whole library.

## Status and honest limitations

**Version 1.0.0.** Expect bugs, and keep backups of anything you care about.

- [Download the newest release](https://github.com/Arnav-Shrivastava/notebarn/releases/latest), or build it yourself. Releases are not code-signed (see below).
- Tested mainly on Windows 11. **On macOS only an automated start, update and removal has run; no person has tried it.** Windows 10 has not been tested ([docs/os-matrix.md](docs/os-matrix.md)).
- English only. [Translations are welcome](docs/translating.md).
- No sync between computers and no mobile app.
- Accessibility is tested automatically and by keyboard; nobody has yet tested it with a screen reader ([docs/accessibility.md](docs/accessibility.md)).
- AI answers can be wrong. The app shows where each statement came from so you can check it.
- No active maintainer. Replies, reviews and new releases are not promised ([GOVERNANCE.md](GOVERNANCE.md)). Version 1.0 does not update itself: look at the release page now and then.

## Unsigned releases: what to expect

Notebarn's release builds are **not code-signed or notarised**. The project has no budget for an Apple developer account or a Windows code-signing certificate ([why](docs/adr/0011-unsigned-releases.md)).

- Windows shows **Windows protected your PC** the first time. Computers with Smart App Control, and many work computers, will not run it at all.
- macOS blocks the first start of a downloaded copy.
- What you can check instead: the source is here, every release lists `SHA256SUMS`, and builds made by GitHub Actions carry an attestation naming the commit they came from.
- The safest route is to build it yourself.

The install steps, the checksum commands, updating and uninstalling are in **[INSTALL.md](INSTALL.md)**.

## Build it

### Prerequisites

| | |
|---|---|
| All systems | [Git](https://git-scm.com/), [Node.js 22](https://nodejs.org/) (see `.nvmrc`), [rustup](https://rustup.rs/), [CMake](https://cmake.org/download/) 4.2 or newer on your `PATH` |
| Windows | Visual Studio Build Tools with the "Desktop development with C++" workload, and the WebView2 runtime (included in Windows 11) |
| macOS | Xcode Command Line Tools |

On Windows, clone into a short folder such as `C:\dev\notebarn`: parts of the build fail when paths get very long. Installing CMake with the Visual Studio workload is not enough on its own: `cmake --version` must work in your terminal. The build uses the newest Visual Studio it finds, so an older CMake fails with "Could not create named generator".

pnpm 12.18.0 is installed below. rustup installs the pinned Rust toolchain (`rust-toolchain.toml`) the first time you build.

### Run the app

```bash
git clone https://github.com/Arnav-Shrivastava/notebarn.git
cd notebarn
npm install --global pnpm@12.18.0
pnpm install
pnpm --filter desktop tauri dev
```

The first build takes several minutes and uses every processor core, enough to make a computer unresponsive. To leave room for other work, set `CARGO_BUILD_JOBS=4` before building and, on Windows, `_CL_=-MP4` (the OCR library is compiled with C++ and otherwise starts as many compilers again inside each job).

It downloads the Rust and npm packages, the local search model (133 MB, from Hugging Face, checked against a SHA-256) and the Tesseract and Leptonica OCR sources. After that the app needs no network.

### Build installers

```bash
pnpm --filter desktop tauri build
```

The installers are written to `apps/desktop/src-tauri/target/release/bundle/`. They are not code-signed.

### Build and look at the website

```bash
pnpm build:site          # write the pages into apps/landing
pnpm check:site          # stale pages, broken links, third-party requests, prices
pnpm dev:landing         # http://localhost:4321
```

The site is generated and the generated files are committed; see [docs/deploy-site.md](docs/deploy-site.md).

No key, account or private value is needed for anything above.

## Run the tests

| Command | What it runs |
|---|---|
| `pnpm check` | Repository checks, formatting, lint, type check, Rust format and Clippy |
| `pnpm --filter "./packages/*" --filter extension test` | Unit tests of the shared packages and the browser extension |
| `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml` | Rust tests |
| `pnpm --filter desktop exec playwright install chromium` | The test browser, once |
| `pnpm --filter desktop test` | Browser tests of the app, then the speed tests |

Running the tests changes files you should not commit: `cargo test` rewrites `packages/core/src/generated/types.ts`, and the browser tests rewrite screenshots in `docs/screenshots/`. Put them back with `git checkout -- packages/core/src/generated docs/screenshots` (this also discards any changes of your own to those two folders).

Some speed tests have time limits and can fail on a busy computer. Run them again on their own before treating a failure as real.

## Repository layout

```
apps/desktop/     The app: Rust core (src-tauri) and React interface (src)
apps/extension/   Browser connector
apps/landing/     Static website
packages/         Shared code: ui, core, citations
docs/             How it is designed and why
tools/            Checks and scripts
```

Start with [docs/01-product-context.md](docs/01-product-context.md) and [docs/02-tech-stack.md](docs/02-tech-stack.md). What leaves your computer, and what does not, is in [docs/security.md](docs/security.md). The current plan is [docs/open-source-tracker.md](docs/open-source-tracker.md).

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md). Be kind: [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md). Report security problems privately: [SECURITY.md](SECURITY.md) (security@notebarn.in). Who decides what: [GOVERNANCE.md](GOVERNANCE.md).

## License

Copyright 2026 The Notebarn contributors. Notebarn is free software under the [GNU General Public License, version 3 or later](LICENSE), with no warranty. The licenses of what it is built from are in [THIRD_PARTY_LICENSES](THIRD_PARTY_LICENSES).

The Notebarn name and logo are not licensed with the code: see [TRADEMARK.md](TRADEMARK.md).
