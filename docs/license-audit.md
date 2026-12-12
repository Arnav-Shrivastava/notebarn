# License audit

Written 2026-12-09 for the open-source decision (`docs/adr/0010-open-source.md`, stage O0). It lists every direct and transitive dependency of the desktop app, `packages/*`, `apps/api` and the other workspaces, flags anything that is not plainly permissive, and says which licenses the dependency set allows. **It does not choose the license. The founder chooses.** *Decision (2026-12-09): the founder chose GPL-3.0-or-later, as recommended below; see `docs/adr/0010-open-source.md`.* This is an engineering inventory, not legal advice; a lawyer should read the final choice and the notices (F-11).

## Result in one paragraph

No dependency forces a license on us. Nothing shipped in the macOS or Windows app is AGPL, SSPL, GPL-only, LGPL-only, "source available" or commercial. Two things need a decision or a clean-up before the repository is public: **`tldraw`**, which has a custom non-OSI license and is used only by the benchmark spike `spikes/canvas-5000` (not shipped), and **`elkjs`** (EPL-2.0 OR GPL-3.0-or-later), which is shipped through `mermaid` and is usable under either option. Weak-copyleft MPL-2.0 files are shipped (Rust crates from the Tauri stack, and `dompurify` which we can take under Apache-2.0); they are compatible with every license in the list. The repository itself is inconsistent today: `LICENSE` says "All rights reserved" while `apps/desktop/src-tauri/Cargo.toml` already says `license = "MIT"`. `THIRD_PARTY_NOTICES.md` does not yet cover the fonts, pdf.js, the npm and Rust libraries or the icons.

## Method

| Item | Value |
|---|---|
| Date | 2026-12-09, on branch `docs/open-source-scope` (from `origin/main` at `archive@32fe2f0`) |
| Rust | `cargo-license 0.7.0` (installed for this audit; `cargo-deny` was not used) on `apps/desktop/src-tauri/Cargo.lock`, the only Cargo workspace in the repository. Run with `--avoid-dev-deps --avoid-build-deps` for what is compiled into the app, `--filter-platform x86_64-pc-windows-msvc` and `aarch64-apple-darwin` for the two shipped platforms, and without filters for everything in the lock file. 749 crates including the app itself |
| npm | `pnpm 12.18.0`, `pnpm --filter <workspace> licenses list --json --long`, once with `--prod` and once without, for `desktop`, `@notebarn/api`, `@notebarn/extension`, `@notebarn/core`, `@notebarn/ui`, `@notebarn/citations`, `@notebarn/sync` and the five spikes. 981 distinct package versions |
| Limits | License strings are what each package declares in its metadata, not a reading of every license text. Spot-read where it mattered: `aws-lc-sys 0.47.0` (its `LICENSE` says OpenSSL-derived code is Apache-2.0, so no GPL conflict), `ring 0.17.14` (`Apache-2.0 AND ISC`), the `tldraw` package (its `LICENSE.md` only points to a web page, which was not read). C and C++ code that a `-sys` crate compiles (SQLite, Tesseract, Leptonica, `sqlite-vec`) is covered by the notes in `THIRD_PARTY_NOTICES.md` and below, not by the crate's declared license alone. `cargo-license` lists crates for every platform in the lock file; the appendix separates the ones compiled on macOS or Windows |

To reproduce: `cargo install --locked cargo-license`, then `cargo license --manifest-path apps/desktop/src-tauri/Cargo.toml --json`, and `pnpm --filter <workspace> licenses list --json --long`.

## Flags

Everything that is AGPL, GPL, LGPL, SSPL, "source available", commercial, custom or unknown, plus the weak-copyleft and data licenses worth knowing about. "Shipped" means it ends up in the macOS or Windows installer.

| # | Item | License as declared | Shipped? | Where it comes from | Issue and proposed handling |
|---|---|---|---|---|---|
| 1 | `tldraw` 5.6.0, `@tldraw/editor`, `@tldraw/driver` | `SEE LICENSE IN LICENSE.md`, which says "licensed under the tldraw license" and links to the project's repository. Reported as Unknown by the tools | **No** | `spikes/canvas-5000` only (a Phase 1 benchmark comparing canvas approaches; `docs/spikes/canvas-5000.md`) | Custom, non-OSI license; treat as **source-available or commercial** until read. Not in the app, but the spike would be public. Remove the dependency or delete the spike before the repository is public (stage O6), or read the license and record why it is fine. The result of the spike is already in `docs/spikes/` |
| 2 | `elkjs` 0.12.1 (graph layout, Eclipse ELK compiled to JavaScript) | `EPL-2.0 OR GPL-3.0-or-later` | **Yes** (via `mermaid` 12.3.0) | `apps/desktop` | Dual license, so we choose. Under EPL-2.0 it is weak copyleft at file level: keep its license text and make its source available (the unmodified package on npm is enough). Under GPL-3.0-or-later it is compatible with a GPL-3.0 or AGPL-3.0 project license. Record which option we use in `THIRD_PARTY_LICENSES` |
| 3 | `@img/sharp-win32-x64` 0.35.5 (libvips) | `Apache-2.0 AND LGPL-3.0-or-later` | No | Dev tooling: `sharp` comes in through `miniflare` and `wrangler`, which only `apps/api` uses | LGPL-3.0 in a build tool that is not distributed. Gone since `apps/api` was removed in stage O1 |
| 4 | MPL-2.0 Rust crates: `cssparser` 0.37.0 and 0.38.0, `cssparser-macros`, `dtoa-short`, `selectors` 0.38.0 and 0.41.0, `option-ext` | `MPL-2.0` | Yes | The Tauri stack (HTML and CSS parsing) and `dirs` | File-level copyleft. We use them unmodified, so the obligation is to keep the notice and offer their source (it is public on crates.io). Compatible with MIT, Apache-2.0, MPL-2.0, GPL-3.0 and AGPL-3.0 projects |
| 5 | `dompurify` 3.4.18 | `MPL-2.0 OR Apache-2.0` | Yes | `apps/desktop` (HTML sanitising) | We choose Apache-2.0. No issue |
| 6 | `axe-core`, `@axe-core/playwright`, `lightningcss` (and its Windows binary) | `MPL-2.0` | No | Accessibility tests and the Tailwind build | Dev tooling. Not distributed |
| 7 | `r-efi` 5.3.0 and 6.0.0 | `Apache-2.0 OR LGPL-2.1-or-later OR MIT` | No (UEFI targets only) | Transitive | We would use it under MIT or Apache-2.0 if it were ever built. No issue |
| 8 | `only` 0.0.2 | No license in its metadata (Unknown) | No | `@ladle/react` (component viewer in `packages/ui`) through `koa` | Dev tooling. Not distributed. Check upstream if we ever redistribute it |
| 9 | `caniuse-lite` | `CC-BY-4.0` | No | Browser-support data used by build tools | Dev tooling. Needs attribution only if distributed |
| 10 | `webpki-root-certs` 1.0.12 | `CDLA-Permissive-2.0` | Not on macOS or Windows | Transitive (Linux and other targets) | Permissive data license for the CA list. No issue |
| 11 | `ryu` | `Apache-2.0 OR BSL-1.0` | Yes | `serde_json` | `BSL-1.0` is the **Boost Software License** (permissive), not the Business Source License. We take it under Apache-2.0 anyway |
| 12 | Windows WebView2 Runtime and the system WebKit on macOS | Microsoft and Apple licenses | Not by us | Tauri uses the operating system's web view. By Tauri's default the Windows installer downloads Microsoft's bootstrapper | Proprietary system components, not copied into our repository or linked into our binary. State this in the notices. Linux's `webkit2gtk` (LGPL) is out of scope because we ship macOS and Windows only |
| 13 | Fonts: Inter, Source Serif 4, JetBrains Mono | `OFL-1.1` | Yes (self-hosted `woff2` files in `packages/ui/src/fonts/` and the landing page) | `packages/ui`, `apps/landing` | Free to use, embed and redistribute with any software license. Keep the OFL text and copyright lines (present as `OFL-*.txt`). The fonts may not be sold on their own, and a modified font may not use the reserved name. Not yet in `THIRD_PARTY_NOTICES.md` |
| 14 | Retraction Watch list | **No license stated** (`THIRD_PARTY_NOTICES.md`) | **No** (the user downloads it) | Fetched from `gitlab.com/crossref/retraction-watch-data` on the user's action | Not redistributed, so no license is needed for our repository. Still an open legal question about the feature (F-11 in `THIRD_PARTY_NOTICES.md`). Never commit the file or a sample taken from it beyond the small test fixture; see item 17 |
| 15 | DOAJ journal list | `CC0` for the journal metadata | No (the user downloads it) | Fetched from `doaj.org` | Fine. DOAJ's terms limit use of the DOAJ name, logo and look, not of the data |
| 16 | OpenAI API and the other scholarly APIs (Crossref, OpenAlex, PubMed, arXiv, Unpaywall) | Service terms, not software licenses | n/a | Called from the user's computer | Not a dependency to license, but a constraint: with BYOK the user accepts OpenAI's terms with their own key |
| 17 | Test fixtures | Unknown provenance | Not in the installer | `apps/desktop/src-tauri/tests/fixtures/` (including `retraction/retraction_watch_sample.csv`, `adversarial/*.pdf`), `apps/desktop/public/fixtures/*.pdf` | Confirm in O6 that each fixture was generated by us or is freely licensed, and that the Retraction Watch sample is small and covered by a clear position, before they become public |
| 18 | Bundled CSL styles and locales (stage O3) | `CC-BY-SA-3.0` (each of the 22 styles and 7 locale files says so in its own `<rights>` element, read 2026-12-10) | Yes (resource files, `src-tauri/resources/csl/`) | The CSL project's `styles` and `locales` repositories, at the commits in `resources/csl/NOTICE.txt` | Attribution and share-alike apply to these files. 3.0 is not one-way compatible with GPL-3.0, so they stay separate data files with their own notice and are not compiled into the program. Unmodified |

**No AGPL, SSPL, GPL-only, LGPL-only or commercial package is compiled into the app.** The only copyleft in the shipped set is MPL-2.0 (file level) and the `elkjs` dual license.

## How each flag was resolved (stage O6, 2026-12-11)

The table above is the audit as it stood on 2026-12-09. `THIRD_PARTY_LICENSES`, generated by `tools/third-party-licenses.mjs`, is now the list of what ships; `pnpm check:notices` fails when it no longer matches the lock files.

| # | Resolution |
|---|---|
| 1 | **Removed.** `tldraw` and the spike's tldraw component are gone from the repository and the lockfile. The measurements stay in `spikes/canvas-5000/benchmark-results.json` and `docs/spikes/canvas-5000.md` |
| 2 | `elkjs` is used under **GPL-3.0-or-later**, as stated at the top of `THIRD_PARTY_LICENSES` |
| 3 | Gone with `apps/api` (stage O1) |
| 4 | Used unchanged; each is listed with its source address, and the MPL-2.0 text is included |
| 5 | Taken under Apache-2.0, as stated in `THIRD_PARTY_LICENSES` |
| 6 to 11 | Nothing to do: development tools, platforms we do not ship, or permissive |
| 12 | The WebView2 loader that is linked into the Windows program is listed with its BSD-3-Clause text; the WebView2 Runtime itself is stated to be a Windows component |
| 13 | The three fonts and their OFL texts are in `THIRD_PARTY_LICENSES`, which the installers carry |
| 14 | The list is not redistributed. The 26 real rows that were a test fixture are replaced with made-up rows, so the repository holds none of it. Whether the feature's download of an unlicensed list is acceptable is still the founder's open legal question |
| 15, 16 | Nothing to license: downloaded by the person, or service terms |
| 17 | See `apps/desktop/src-tauri/tests/fixtures/README.md`: every fixture is generated by this project, made up, or a short factual metadata record from an open source |
| 18 | The styles and locales are listed with their licence and source commits; they stay separate data files |

Also checked: the application icons are Notebarn's own mark in every size; no icon from the Tauri template remains. The English OCR data's licence file was read in its repository on 2026-12-11 (Apache-2.0). Items that appear in no package manager (fonts, the embedding model, Tesseract, Leptonica, SQLite, the WebView2 loader, the Rust standard library, the CSL files) are listed by hand in the generator.

## The named libraries

| Area | Library | Version | License | Notes |
|---|---|---|---|---|
| PDF reading in the UI | `pdfjs-dist` (Mozilla pdf.js), plus the bundled `apps/desktop/public/pdf.worker.min.mjs` | 6.5.438 | Apache-2.0 | The worker file is a minified copy that carries Mozilla's license header; list it in the notices |
| PDF writing in the UI | `pdf-lib` | ^1.17.1 | MIT | |
| PDF parsing and rendering in Rust | `lopdf`; `hayro` with `hayro-syntax`, `-interpret`, `-font`, `-cmap`, `-ccitt`, `-jbig2`, `-jpeg2000`, `-postscript` | 0.47.0; 0.9.0 (and sub-crates 0.1 to 0.9) | MIT; MIT OR Apache-2.0 | Pure Rust, no native library |
| OCR | Tesseract (compiled in by `tesseract-rs`), Leptonica, `eng.traineddata` from `tessdata_fast` | 5.5.5; 1.87.0; n/a | Apache-2.0; BSD-2-Clause; Apache-2.0 | `tesseract-rs` 0.6.0 is MIT. The `eng.traineddata` license is the one its repository states; no license file was read (`THIRD_PARTY_NOTICES.md` already says so). The build downloads the Tesseract and Leptonica sources from GitHub at pinned SHA-256 values |
| Embeddings (model) | `BAAI/bge-small-en-v1.5`, `onnx/model.onnx` (133,093,490 bytes) and `tokenizer.json` | revision `5c38ec7c405ec4b44b94cc5a9bb96e735b38267a` | MIT (read on the Hugging Face model card; the repository has no license file) | Fetched at build time from Hugging Face at the pinned checksum, bundled in the installer |
| Embeddings (runtime) | `tract-onnx` and the other `tract-*` crates; `tokenizers`; `esaxx-rs` | 0.23.11; 0.23.2; 0.1.10 | MIT OR Apache-2.0; Apache-2.0; Apache-2.0 | Pure Rust |
| Vector search | `sqlite-vec` | 0.1.9 | MIT OR Apache-2.0 | Compiles bundled C |
| Database | SQLite (public domain), built by `libsqlite3-sys` 0.40.0 (MIT) through `rusqlite` 0.43.0 (MIT, `bundled`); `r2d2` | | public domain; MIT; MIT OR Apache-2.0 | SQLite's public-domain dedication needs no notice, but we list it |
| Editor | `@tiptap/*` (core, react, starter-kit, table, task-list and others), `prosemirror-*`, `yjs`, `y-prosemirror`, `marked`, `katex`, `shiki`, `mermaid` | 3.34.0; 1.x; 13.6.33; 1.3.7; 16.4.2; 0.19.1; 4.6.0; 12.3.0 | MIT (all) | No paid or "pro" Tiptap extensions are used |
| UI | `react` and `react-dom` 19.3.1, `@radix-ui/*`, `cmdk`, `@dnd-kit/*`, `@tanstack/*`, `clsx`, `tailwind-merge`, `rbush` | | MIT | |
| Icons | `lucide-react` | 1.73.0 | ISC (Lucide states that some icons derive from Feather, MIT) | Include both texts in the notices. App icons in `src-tauri/icons` and the landing assets are ours (confirm in O6 that no template icon from Tauri remains) |
| Graph and charts | `d3-*`, `cytoscape` and plugins, `dagre-d3-es`, `elkjs` (see flag 2) | | ISC, BSD-3-Clause, MIT; EPL-2.0 OR GPL-3.0-or-later | |
| Desktop shell | `tauri` 2.12.6, `tauri-plugin-*`, `wry` 0.57.2, `tao` 0.37.2, `@tauri-apps/*` | | Apache-2.0 OR MIT (`tao`: Apache-2.0) | |
| Network and crypto | `reqwest` 0.13.5, `rustls` 0.23.46, `aws-lc-rs` 1.19.0 and `aws-lc-sys` 0.47.0, `ring` 0.17.14, `keyring` 4.2.0 | | Apache-2.0 OR MIT; Apache-2.0 OR ISC OR MIT; ISC AND Apache-2.0 AND MIT AND BSD-3-Clause (aws-lc); Apache-2.0 AND ISC | `ed25519-dalek` exists only to check entitlement tokens and goes away in O1 |
| Other data | `csv` 1.4.0, `zip` 9.6.1, `quick-xml` 0.42.0, `image` 0.25.10 | | MIT OR Unlicense; MIT; MIT; Apache-2.0 OR MIT | |
| Bundled files that are not code | Fonts (flag 13), the embedding model, `eng.traineddata`, `pdf.worker.min.mjs`, app icons | | see above | Stage O6 generates `THIRD_PARTY_LICENSES` and an About screen from this list |

## Added in stage O7 (2026-12-11)

For updates. `THIRD_PARTY_LICENSES` was regenerated and lists them. Appendix A above is the audit of 2026-12-09 and does not include them.

| Crate | Version | License | Why | Maintenance |
|---|---|---|---|---|
| `tauri-plugin-updater` | 2.14.1 (pinned) | Apache-2.0 OR MIT | Checks for a newer release, verifies the update key’s signature and its version, runs the Windows installer. Preferred over writing that ourselves | The Tauri team’s official plugin; the newest stable 2.x release (3.0 is an alpha) |
| `windows-sys` | 0.61.2 (pinned) | MIT OR Apache-2.0 | Finds the processes running the new program by full path, so a roll back ends only those. Windows only. Already built as part of Tauri | Microsoft’s official bindings |
| `minisign-verify` | 0.3.2 | MIT | The signature check, brought in by the plugin | Small, verify-only, by the author of libsodium |
| `osakit`, `objc2-osa-kit` | 0.3.1, 0.3.2 | MIT OR Apache-2.0; Zlib OR Apache-2.0 OR MIT | Brought in by the plugin on macOS only | `osakit` is a small third-party crate; `objc2-osa-kit` is part of the `objc2` project |

## Added in stage O8 (2026-12-12)

Two development tools for the website. Both are root `devDependencies`, pinned, used only on a maintainer's computer to build the site. **Neither is in the app or in an installer**, so neither is in `THIRD_PARTY_LICENSES`, and neither is part of the website's output. Both licenses are compatible with GPL-3.0-or-later.

| Package | Version | License | Why | Maintenance |
|---|---|---|---|---|
| `marked` | 16.4.2 | MIT | Turns sections of `README.md`, `INSTALL.md`, `SECURITY.md` and `TRADEMARK.md` into HTML so the website says exactly what those files say. Preferred over copying the text by hand, which drifts | Widely used Markdown parser, actively released |
| `sharp` | 0.35.6 | Apache-2.0; its prebuilt binaries are `Apache-2.0 AND LGPL-3.0-or-later` (they contain libvips) | Makes the AVIF, WebP and small PNG versions of the screenshots. The platform has no AVIF encoder; the alternative was shipping 2880-pixel PNG files | Widely used, actively released. LGPL-3.0-or-later is compatible with the project license, and nothing from libvips is distributed with Notebarn |

Packages that came in with them: `@img/colour` (MIT), `detect-libc` (Apache-2.0), `semver` (ISC), `@emnapi/runtime` (MIT) and the `@img/sharp-*` binary packages, one per platform (only the one for the computer is installed).

Removed: `tailwindcss` is no longer used by the website (the stylesheet is plain CSS, `apps/landing/assets/css/site.css`). It stays a dependency of the app.

## Which licenses the dependency set allows

All five candidates are allowed. The reasons and the one-line catches:

| License | Allowed by the dependencies? | The catch |
|---|---|---|
| MIT | Yes | Keep MIT, BSD, ISC, Apache-2.0, MPL-2.0 and OFL notices for what we bundle. MPL-2.0 and EPL-2.0 files keep their own licenses |
| Apache-2.0 | Yes | Same, plus a `NOTICE` file. The majority of the Rust ecosystem is already `MIT OR Apache-2.0` |
| MPL-2.0 | Yes | Our own files that we modify stay MPL-2.0. MPL-2.0 dependencies are fine |
| GPL-3.0 (or later) | Yes | Apache-2.0 dependencies are one-way compatible with GPL-3.0 (they would not be with GPL-2.0-only; there is no GPL-2.0-only dependency). `elkjs` must be used under its GPL-3.0-or-later option. MPL-2.0 files stay MPL-2.0 and are allowed in a GPL-3.0 work (MPL-2.0 section 3.3). OFL fonts, the MIT model and the Apache-2.0 Tesseract data are fine as separate components. WebView2 is a system component |
| AGPL-3.0 | Yes | Same as GPL-3.0. GPL-3.0 code may be combined into an AGPL-3.0 work |

### What each one means

"Contributors" means people who send us code. "Forks" means someone who copies the repository and changes it. "A company reselling" means a business that packages the app and sells it or sells services around it.

| License | Contributors | Forks | A company reselling the app |
|---|---|---|---|
| **MIT** | Easiest and most familiar; their code comes in under MIT by default. No patent promise from contributors. Notebarn cannot later change the license of accepted work without their consent unless we ask for a CLA | Free to copy, change and relicense, including as closed source. Must keep our copyright notice | May sell it closed-source, rebrand it (subject to the trademark policy) and owes nothing back. The name `Notebarn` is protected only by `TRADEMARK.md`, not by the license |
| **Apache-2.0** | Like MIT, plus an explicit patent license from each contributor and a patent-retaliation clause, which companies and universities like | Free to copy, change and relicense, including closed. Must keep notices, mark changes, and carry the `NOTICE` file | Same as MIT. The patent clause protects them as well as us. Explicitly does not grant trademark rights |
| **MPL-2.0** | Familiar to companies; patent grant included. Their changes to existing files stay open | Changes to MPL-covered files must be shared under MPL-2.0. New files can be under another license, so a fork can add closed modules | May sell binaries, may keep new files closed, must share modifications to our files. A middle path that few desktop projects use, so it may confuse contributors |
| **GPL-3.0** (or later) | Includes a patent grant. Some employers forbid contributing to GPL projects. Without a CLA nobody can relicense later (including us) without every contributor's consent. A Developer Certificate of Origin sign-off is enough | Forks must stay GPL-3.0 with source available, so improvements flow back to the public. Cannot be relicensed closed | May sell it, but must give every buyer the full source under GPL-3.0 and cannot add terms that restrict it, so they cannot sell a closed version. Cannot be put in stores whose terms add restrictions (the Apple App Store is the usual example). The brand still needs the trademark policy |
| **AGPL-3.0** | Same as GPL-3.0, and a larger share of companies ban AGPL outright, which can shrink the contributor pool | Same as GPL-3.0, plus: a modified version offered to users over a network must offer them its source | Same as GPL-3.0. The network clause only matters if someone runs a modified Notebarn as an online service. Notebarn has no server and is a desktop app, so the extra clause changes little today |

Precedent among tools like ours (from memory, check before quoting): Zotero and Logseq are AGPL-3.0; Obsidian is closed source. These are examples of choices, not requirements.

## Recommendation

**GPL-3.0-or-later**, with the standard "or later" so the project can follow future GPL versions. The founder decides.

Why:

1. **It answers the question you asked about resellers.** A company can still package and sell Notebarn, but cannot close it, and every improvement a commercial fork makes stays available to everyone. With MIT or Apache-2.0 nothing stops a closed, rebranded commercial fork.
2. **Nothing is paid, so we give up nothing.** The usual reason to prefer a permissive license is to keep the option of a proprietary edition or dual licensing. There is no paid edition any more (ADR 0010).
3. **The dependencies allow it cleanly.** There is no GPL-2.0-only or incompatible dependency. `elkjs` is available under its GPL option.
4. **AGPL-3.0 adds almost nothing here.** There is no server, so the network clause has nothing to bite on, while some contributors and institutions refuse AGPL. Choose AGPL only if you expect a hosted web version of Notebarn to appear and want it covered.
5. **The brand is protected separately**, by `TRADEMARK.md` (stage O6), under any license.

The honest cost of GPL-3.0: fewer corporate contributors, no Apple App Store distribution by us or by a fork under the standard terms, and no later relicensing without every contributor's consent (use a DCO sign-off and decide now that you accept this). If your priority is maximum adoption and you do not mind closed forks, choose **Apache-2.0** (not MIT, because of the patent grant); it is the better of the permissive pair for contributors.

Whatever is chosen, these must be done in stage O6: replace `LICENSE`, fix `Cargo.toml` and every `package.json` license field, fix the repository URL in `Cargo.toml` (it names `github.com/notebarn/notebarn`, not this repository), name a copyright holder (today `LICENSE` says "Notebarn", which is not a person or an incorporated entity), generate `THIRD_PARTY_LICENSES`, and resolve flags 1, 2, 14, 17 and 18 above.

## Inconsistencies found in the repository

1. `LICENSE` says "Copyright (c) 2026 Notebarn. All rights reserved." `apps/desktop/src-tauri/Cargo.toml` says `license = "MIT"`. No `package.json` declares a license. Until a license is chosen the repository is "all rights reserved" in practice, which is the safe default.
2. `apps/desktop/src-tauri/Cargo.toml` names `repository = "https://github.com/notebarn/notebarn"`, but the repository lives under the founder's own GitHub account today.
3. `THIRD_PARTY_NOTICES.md` covers the embedding model, Tesseract, Leptonica, `eng.traineddata`, `hayro`, `csv`, the Retraction Watch list and DOAJ. It does not cover the fonts, pdf.js, the other crates and packages, or the icons.
4. The clean build needs the network: `build.rs` fetches the 133 MB embedding model from Hugging Face and the Tesseract build fetches sources from GitHub, both at pinned checksums. Stage O6's clean-clone test and O4's supply-chain review should document this.

## Appendices

The lists below are generated from the tool output and grouped by declared license. Counts first, then the full list per license in a collapsed block.

## Appendix A: Rust crates (`apps/desktop/src-tauri/Cargo.lock`)

Total 749 crates (including the app itself). 538 are compiled for macOS or Windows runtime builds; 204 are only for other platforms (Linux, BSD, WASM and similar), which we do not ship; 31 are development or build-time only.

### A1. Compiled into the macOS or Windows app

| License | Count |
|---|---:|
| Apache-2.0 OR MIT | 348 |
| MIT | 86 |
| Apache-2.0 OR MIT OR Zlib | 20 |
| Unicode-3.0 | 18 |
| MIT OR Unlicense | 14 |
| Apache-2.0 | 11 |
| BSD-3-Clause | 7 |
| MPL-2.0 | 5 |
| (Apache-2.0 OR MIT) AND Unicode-3.0 | 3 |
| Apache-2.0 OR BSD-3-Clause | 3 |
| Apache-2.0 OR BSD-2-Clause OR MIT | 2 |
| Apache-2.0 OR CC0-1.0 OR MIT-0 | 2 |
| Apache-2.0 OR ISC OR MIT | 2 |
| BSD-3-Clause AND MIT | 2 |
| BSD-3-Clause OR MIT | 2 |
| ISC | 2 |
| Zlib | 2 |
| (Apache-2.0 OR ISC OR MIT) AND (Apache-2.0 OR ISC OR MIT-0) AND (Apache-2.0 OR ISC) AND Apache-2.0 AND BSD-3-Clause AND ISC AND MIT | 1 |
| (Apache-2.0 OR ISC) AND ISC | 1 |
| (Apache-2.0 OR MIT) AND BSD-3-Clause | 1 |
| 0BSD OR Apache-2.0 OR MIT | 1 |
| Apache-2.0 AND ISC | 1 |
| Apache-2.0 AND MIT | 1 |
| Apache-2.0 OR Apache-2.0 WITH LLVM-exception OR MIT | 1 |
| Apache-2.0 OR BSL-1.0 | 1 |
| Apache-2.0 OR BlueOak-1.0.0 OR MIT | 1 |

<details><summary>Apache-2.0 OR MIT (348)</summary>

aes 0.9.4, ahash 0.8.15, anyhow 1.0.104, apple-native-keyring-store 1.0.2, arrayvec 0.7.9, ascii 1.1.0, async-trait 0.1.92, atomic-waker 1.1.2, autocfg 1.5.1, base64 0.13.1, base64 0.21.7, base64 0.23.1, bit-set 0.11.1, bit-set 0.8.0, bit-vec 0.10.2, bit-vec 0.8.0, bitflags 2.13.2, block-buffer 0.12.1, block-padding 0.4.2, borsh 1.8.1, bs58 0.5.1, bumpalo 3.20.3, camino 1.2.6, cargo-platform 0.1.9, cargo_toml 1.0.1, cbc 0.2.1, cc 1.12.0, cfg-if 1.0.5, chacha20 0.10.2, chrono 0.4.45, chunked_transfer 1.5.0, cipher 0.5.2, cmake 0.1.58, cmov 0.5.4, color 0.3.3, const-oid 0.10.3, cookie 0.18.3, core-foundation 0.10.1, core-foundation 0.9.4, core-foundation-sys 0.8.7, core-graphics 0.25.0, core-graphics-types 0.2.0, core_detect 1.0.0, cpubits 0.1.1, cpufeatures 0.3.1, crc32fast 1.5.5, crossbeam-channel 0.5.17, crossbeam-deque 0.8.8, crossbeam-epoch 0.9.21, crossbeam-utils 0.8.23, crypto-common 0.2.2, ctor 1.0.13, ctutils 0.4.8, curve25519-dalek-derive 0.1.1, daachorse 3.0.3, dary_heap 0.3.9, deranged 0.5.9, derive_builder 0.20.2, derive_builder_core 0.20.2, derive_builder_macro 0.20.2, digest 0.11.3, dirs 7.0.0, dirs-sys 0.5.0, displaydoc 0.2.7, downcast-rs 2.0.2, dtoa 1.0.11, dyn-clone 1.0.20, dyn-hash 1.0.0, ecb 0.2.1, ed25519 3.0.0, either 1.19.0, embed_plist 1.2.2, equivalent 1.0.3, erased-serde 0.4.11, errno 0.3.14, euclid 0.22.14, fallible-iterator 0.3.0, fallible-streaming-iterator 0.1.9, fastrand 2.5.0, fdeflate 0.3.7, fearless_simd 0.7.0, fearless_simd 1.3.0, filetime 0.2.30, find-msvc-tools 0.1.16, flate2 1.1.11, float-ord 0.3.2, fnv 1.0.7, font-types 0.12.7, foreign-types 0.5.0, foreign-types-macros 0.2.4, foreign-types-shared 0.3.1, form_urlencoded 1.2.3, futures-channel 0.3.34, futures-core 0.3.34, futures-io 0.3.34, futures-macro 0.3.34, futures-sink 0.3.34, futures-task 0.3.34, futures-util 0.3.34, getrandom 0.2.17, getrandom 0.3.4, getrandom 0.4.3, glifo 0.4.0, glob 0.3.4, global-hotkey 0.8.0, guillotiere 0.7.0, half 2.7.1, hashbrown 0.12.3, hashbrown 0.16.1, hashbrown 0.17.1, hashlink 0.12.2, hayro 0.9.0, hayro-ccitt 0.5.0, hayro-cmap 0.1.1, hayro-font 0.5.0, hayro-interpret 0.9.0, hayro-jbig2 0.4.0, hayro-jpeg2000 0.5.0, hayro-postscript 0.2.0, hayro-syntax 0.9.0, heck 0.5.0, hex 0.4.3, html5ever 0.39.0, http 1.5.0, httparse 1.10.1, httpdate 1.0.3, hybrid-array 0.4.15, iana-time-zone 0.1.65, ident_case 1.0.1, idna 1.1.0, idna_adapter 1.2.2, image 0.25.10, indexmap 1.9.3, indexmap 2.14.2, inout 0.2.6, inventory 0.3.25, ipnet 2.12.2, itertools 0.14.0, itertools 0.15.0, itoa 1.0.19, jobserver 0.1.34, json-patch 4.2.0, jsonptr 0.7.1, keyboard-types 0.7.0, keyboard-types 0.8.3, keyring 4.2.0, keyring-core 1.0.1, kurbo 0.13.1, lazy_static 1.5.1, libc 0.2.191, linebender_resource_handle 0.1.1, lock_api 0.4.14, lock_api 0.5.0, log 0.4.35, mac-notification-sys 0.6.15, maplit 1.0.2, markup5ever 0.39.0, matrixmultiply 0.3.11, md-5 0.11.0, memmap2 0.9.12, mime 0.3.18, minimal-lexical 0.2.1, monostate 0.1.18, monostate-impl 0.1.18, muda 0.20.0, multiversion_no_op 1.0.0, ndarray 0.17.2, notify-rust 4.19.0, num-bigint 0.4.8, num-complex 0.4.6, num-conv 0.2.2, num-integer 0.1.47, num-rational 0.4.2, num-traits 0.2.19, num_threads 0.1.8, once_cell 1.21.4, parking_lot 0.12.5, parking_lot 0.13.0, parking_lot_core 0.10.0, parking_lot_core 0.9.12, paste 1.0.15, pastey 0.2.3, peniko 0.6.1, percent-encoding 2.3.2, pin-project-lite 0.2.19, pkg-config 0.3.34, png 0.18.1, polycool 0.4.0, powerfmt 0.2.1, ppv-lite86 0.2.21, primal-check 0.3.4, proc-macro-crate 3.5.0, proc-macro2 1.0.107, quinn 0.11.12, quinn-proto 0.11.19, quinn-udp 0.5.16, quote 1.0.47, r2d2 0.8.10, rand 0.10.1, rand 0.9.5, rand_chacha 0.9.0, rand_core 0.10.1, rand_core 0.9.5, rand_distr 0.6.0, rand_pcg 0.10.2, rangemap 1.8.0, rapidhash 4.5.1, rawpointer 0.2.1, rayon 1.12.0, rayon-cond 0.4.0, rayon-core 1.13.0, read-fonts 0.41.0, read-fonts 0.46.0, ref-cast 1.0.27, ref-cast-impl 1.0.27, regex 1.13.1, regex-automata 0.4.18, regex-syntax 0.8.11, reqwest 0.13.5, rustc-hash 2.1.3, rustc_version 0.4.1, rustfft 6.4.1, rustls-pki-types 1.14.1, rustls-platform-verifier 0.7.0, rustversion 1.0.23, scheduled-thread-pool 0.2.8, scopeguard 1.2.0, security-framework 3.7.0, security-framework-sys 2.17.0, semver 1.0.28, serde 1.0.229, serde-untagged 0.1.9, serde_core 1.0.229, serde_derive 1.0.229, serde_derive_internals 0.29.1, serde_json 1.0.154, serde_repr 0.1.21, serde_spanned 1.1.3, serde_with 3.24.0, serde_with_macros 3.24.0, serialize-to-javascript 0.1.2, serialize-to-javascript-impl 0.1.2, servo_arc 0.4.3, sha2 0.11.3, shlex 2.0.1, signature 3.0.0, simdutf8 0.1.5, siphasher 1.0.4, skrifa 0.44.0, skrifa 0.49.0, smallvec 1.16.5, socket2 0.6.5, softbuffer 0.4.8, sqlite-vec 0.1.9, stable_deref_trait 1.2.1, static_assertions 1.1.0, strength_reduce 0.2.4, string-interner 0.20.0, string_cache 0.9.0, string_cache_codegen 0.6.1, stringprep 0.1.5, swift-rs 1.0.9, syn 2.0.119, syn 3.0.10, system-configuration 0.7.0, system-configuration-sys 0.6.0, tar 0.4.46, tauri 2.12.6, tauri-build 2.7.6, tauri-codegen 2.7.6, tauri-macros 2.7.6, tauri-plugin 2.7.2, tauri-plugin-deep-link 2.6.3, tauri-plugin-global-shortcut 2.4.1, tauri-plugin-log 2.10.2, tauri-plugin-notification 2.8.1, tauri-plugin-opener 2.7.3, tauri-plugin-single-instance 2.5.5, tauri-plugin-window-state 2.5.0, tauri-runtime 2.12.4, tauri-runtime-wry 2.12.5, tauri-utils 2.10.4, tauri-winrt-notification 0.8.1, tendril 0.5.1, thiserror 2.0.21, thiserror-impl 2.0.21, time 0.3.55, time-core 0.1.9, time-macros 0.2.32, tiny_http 0.12.0, tokio-rustls 0.26.6, toml 1.2.1+spec-1.1.0, toml_datetime 1.1.3+spec-1.1.0, toml_edit 0.25.19+spec-1.1.0, toml_parser 1.1.5+spec-1.1.0, toml_writer 1.2.0+spec-1.1.0, tract-core 0.23.11, tract-data 0.23.11, tract-extra 0.23.11, tract-hir 0.23.11, tract-linalg 0.23.11, tract-nnef 0.23.11, tract-onnx 0.23.11, tract-onnx-opl 0.23.11, tract-transformers 0.23.11, transpose 0.2.3, tray-icon 0.25.1, typed-path 0.13.0, typeid 1.0.3, typenum 1.20.1, unicode-bidi 0.3.18, unicode-normalization-alignments 0.1.12, unicode-segmentation 1.13.3, unicode_categories 0.1.1, url 2.5.9, utf8_iter 1.1.0, utf_types 1.0.0, uuid 1.29.3, vcpkg 0.2.15, vello_common 0.3.0, vello_cpu 0.3.0, version_check 0.9.5, web-time 1.1.0, web_atoms 0.2.6, weezl 0.2.1, window-vibrancy 0.8.1, windows 0.62.2, windows-collections 0.3.2, windows-core 0.62.2, windows-future 0.3.2, windows-implement 0.60.2, windows-interface 0.59.3, windows-link 0.2.1, windows-native-keyring-store 1.1.0, windows-numerics 0.3.1, windows-registry 0.6.1, windows-result 0.4.1, windows-strings 0.5.1, windows-sys 0.59.0, windows-sys 0.61.2, windows-targets 0.52.6, windows-threading 0.2.1, windows-version 0.1.7, windows_x86_64_msvc 0.52.6, wry 0.57.2, xattr 1.7.0, zeroize 1.9.0, zeroize_derive 1.5.0

</details>

<details><summary>MIT (86)</summary>

block2 0.6.2, bytes 1.12.1, cargo_metadata 0.19.2, castaway 0.2.4, cfb 0.14.0, cfg_aliases 0.2.2, compact_str 0.9.1, darling 0.20.11, darling 0.24.1, darling_core 0.20.11, darling_core 0.24.1, darling_macro 0.20.11, darling_macro 0.24.1, derive-new 0.7.0, derive_more 2.1.1, derive_more-impl 2.1.1, dom_query 0.28.0, embed-resource 3.0.12, fancy-regex 0.17.0, fern 0.7.1, fs_extra 1.3.0, h2 0.4.21, http-body 1.1.0, http-body-util 0.1.5, hyper 1.12.0, hyper-util 0.1.21, ico 0.6.0, infer 0.22.0, libm 0.2.16, libsqlite3-sys 0.40.0, lopdf 0.47.0, metrics 0.24.6, mio 1.2.4, new_debug_unreachable 1.0.6, nix 0.32.0, nom 7.1.3, nom 8.0.0, nom-language 0.1.0, notebarn 0.7.0, objc2 0.6.5, objc2-encode 4.1.0, objc2-foundation 0.3.2, open 5.4.5, phf 0.13.1, phf_codegen 0.13.1, phf_generator 0.13.1, phf_macros 0.13.1, phf_shared 0.13.1, plist 1.10.3, precomputed-hash 0.1.1, quick-xml 0.42.0, rusqlite 0.43.0, schemars 0.8.22, schemars 0.9.0, schemars 1.2.3, schemars_derive 0.8.22, simd-adler32 0.3.10, slab 0.4.12, strsim 0.11.1, synstructure 0.14.0, tauri-winres 0.3.7, tesseract-rs 0.6.0, tokio 1.54.1, tokio-macros 2.7.2, tokio-util 0.7.20, tower 0.5.3, tower-http 0.6.11, tower-layer 0.3.3, tower-service 0.3.3, tracing 0.1.44, tracing-attributes 0.1.31, tracing-core 0.1.36, try-lock 0.2.5, ts-rs 12.0.1, ts-rs-macros 12.0.1, urlpattern 0.6.0, vswhom 0.1.0, vswhom-sys 0.1.3, want 0.3.2, webview2-com 0.39.1, webview2-com-macros 0.8.1, webview2-com-sys 0.39.1, winnow 1.0.5, winreg 0.56.0, zip 9.6.1, zmij 1.0.23

</details>

<details><summary>Apache-2.0 OR MIT OR Zlib (20)</summary>

bytemuck 1.25.2, bytemuck_derive 1.12.1, dispatch2 0.3.1, lru-slab 0.1.3, macro_rules_attribute 0.2.3, macro_rules_attribute-proc_macro 0.2.3, miniz_oxide 0.8.9, miniz_oxide 0.9.1, objc2-app-kit 0.3.2, objc2-core-foundation 0.3.2, objc2-core-graphics 0.3.2, objc2-exception-helper 0.1.1, objc2-io-surface 0.3.2, objc2-quartz-core 0.3.2, objc2-web-kit 0.3.2, raw-window-handle 0.6.2, static_vcruntime 3.0.0, tinyvec 1.13.3, zune-core 0.5.4, zune-jpeg 0.5.15

</details>

<details><summary>Unicode-3.0 (18)</summary>

icu_collections 2.4.0, icu_locale_core 2.4.0, icu_normalizer 2.4.0, icu_normalizer_data 2.4.0, icu_properties 2.4.0, icu_properties_data 2.4.0, icu_provider 2.4.0, litemap 0.8.3, potential_utf 0.1.6, tinystr 0.8.5, writeable 0.6.4, yoke 0.8.4, yoke-derive 0.8.4, zerofrom 0.1.8, zerofrom-derive 0.1.8, zerotrie 0.2.5, zerovec 0.11.9, zerovec-derive 0.11.7

</details>

<details><summary>MIT OR Unlicense (14)</summary>

aho-corasick 1.1.5, byteorder 1.5.0, byteorder-lite 0.1.0, csv 1.4.0, csv-core 0.1.13, jiff 0.2.43, jiff-core 0.1.5, jiff-tzdb 0.1.9, jiff-tzdb-platform 0.1.3, memchr 2.8.3, same-file 1.0.6, termcolor 1.4.1, walkdir 2.5.0, winapi-util 0.1.11

</details>

<details><summary>Apache-2.0 (11)</summary>

ab_glyph_rasterizer 0.1.10, borsh-derive 1.8.1, esaxx-rs 0.1.10, minijinja 3.1.0, prost 0.14.6, prost-derive 0.14.6, spm_precompiled 0.1.4, sync_wrapper 1.0.2, tao 0.37.2, tokenizers 0.23.2, zopfli 0.8.4

</details>

<details><summary>BSD-3-Clause (7)</summary>

alloc-no-stdlib 2.0.4, alloc-no-stdlib 3.0.0, alloc-stdlib 0.2.4, alloc-stdlib 0.3.0, curve25519-dalek 5.1.0, ed25519-dalek 3.0.0, subtle 2.6.1

</details>

<details><summary>MPL-2.0 (5)</summary>

cssparser 0.37.0, cssparser-macros 0.7.1, dtoa-short 0.3.5, option-ext 0.2.0, selectors 0.38.0

</details>

<details><summary>(Apache-2.0 OR MIT) AND Unicode-3.0 (3)</summary>

unicode-ident 1.0.27, unicode-normalization 0.1.26, unicode-properties 0.1.5

</details>

<details><summary>Apache-2.0 OR BSD-3-Clause (3)</summary>

moxcms 0.8.1, pic-scale 0.7.14, pxfm 0.1.30

</details>

<details><summary>Apache-2.0 OR BSD-2-Clause OR MIT (2)</summary>

zerocopy 0.8.66, zerocopy-derive 0.8.66

</details>

<details><summary>Apache-2.0 OR CC0-1.0 OR MIT-0 (2)</summary>

constant_time_eq 0.6.1, dunce 1.0.5

</details>

<details><summary>Apache-2.0 OR ISC OR MIT (2)</summary>

hyper-rustls 0.27.10, rustls 0.23.46

</details>

<details><summary>BSD-3-Clause AND MIT (2)</summary>

brotli 8.0.4, brotli 9.1.1

</details>

<details><summary>BSD-3-Clause OR MIT (2)</summary>

brotli-decompressor 5.0.3, brotli-decompressor 6.3.1

</details>

<details><summary>ISC (2)</summary>

rustls-webpki 0.103.17, untrusted 0.9.0

</details>

<details><summary>Zlib (2)</summary>

foldhash 0.2.0, zlib-rs 0.6.8

</details>

<details><summary>(Apache-2.0 OR ISC OR MIT) AND (Apache-2.0 OR ISC OR MIT-0) AND (Apache-2.0 OR ISC) AND Apache-2.0 AND BSD-3-Clause AND ISC AND MIT (1)</summary>

aws-lc-sys 0.47.0

</details>

<details><summary>(Apache-2.0 OR ISC) AND ISC (1)</summary>

aws-lc-rs 1.19.0

</details>

<details><summary>(Apache-2.0 OR MIT) AND BSD-3-Clause (1)</summary>

encoding_rs 0.8.44

</details>

<details><summary>0BSD OR Apache-2.0 OR MIT (1)</summary>

adler2 2.0.1

</details>

<details><summary>Apache-2.0 AND ISC (1)</summary>

ring 0.17.14

</details>

<details><summary>Apache-2.0 AND MIT (1)</summary>

dpi 0.1.2

</details>

<details><summary>Apache-2.0 OR Apache-2.0 WITH LLVM-exception OR MIT (1)</summary>

rustix 1.1.6

</details>

<details><summary>Apache-2.0 OR BSL-1.0 (1)</summary>

ryu 1.0.23

</details>

<details><summary>Apache-2.0 OR BlueOak-1.0.0 OR MIT (1)</summary>

anymap3 1.1.0

</details>

### A2. In the lock file but not used on macOS or Windows

Not shipped. Listed because the lock file contains them.

| License | Count |
|---|---:|
| Apache-2.0 OR MIT | 113 |
| MIT | 66 |
| Apache-2.0 OR MIT OR Zlib | 8 |
| Apache-2.0 OR Apache-2.0 WITH LLVM-exception OR MIT | 4 |
| Apache-2.0 OR BSD-3-Clause OR MIT | 2 |
| Apache-2.0 OR LGPL-2.1-or-later OR MIT | 2 |
| MPL-2.0 | 2 |
| Apache-2.0 | 1 |
| Apache-2.0 OR BSD-1-Clause OR MIT | 1 |
| Apache-2.0 OR ISC OR MIT | 1 |
| CC0-1.0 | 1 |
| CDLA-Permissive-2.0 | 1 |
| ISC | 1 |
| MIT OR Unlicense | 1 |

<details><summary>Apache-2.0 OR MIT (113)</summary>

android_log-sys 0.3.2, android_logger 0.15.1, android_system_properties 0.1.6, async-broadcast 0.7.2, async-channel 2.5.0, async-executor 1.14.1, async-io 2.6.0, async-lock 3.5.0, async-process 2.5.0, async-recursion 1.2.0, async-signal 0.2.14, async-task 4.7.1, bitflags 1.3.2, block-buffer 0.10.4, blocking 1.7.0, cesu8 1.1.0, concurrent-queue 2.5.0, const-random 0.1.18, const-random-macro 0.1.16, cpufeatures 0.2.17, crypto-common 0.1.7, dbus 0.9.12, digest 0.10.7, dlv-list 0.5.2, enumflags2 0.7.12, enumflags2_derive 0.7.12, env_filter 0.1.4, event-listener 5.4.2, event-listener-strategy 0.5.4, field-offset 0.3.6, futures-executor 0.3.34, futures-lite 2.6.1, hashbrown 0.14.5, heck 0.4.1, hermit-abi 0.5.3, hkdf 0.13.0, hmac 0.13.0, html5ever 0.40.1, iana-time-zone-haiku 0.1.2, jni 0.21.1, jni 0.22.4, jni-macros 0.22.4, jni-sys 0.3.1, jni-sys 0.4.1, jni-sys-macros 0.4.1, js-sys 0.3.107, libappindicator 0.9.0, libappindicator-sys 0.9.0, libdbus-sys 0.2.7, markup5ever 0.40.0, ndk 0.9.0, ndk-context 0.1.1, ndk-sys 0.6.0+11769913, num 0.4.3, num-iter 0.1.46, openssl-probe 0.2.1, ordered-stream 0.2.0, parking 2.2.1, piper 0.2.5, polling 3.11.0, portable-atomic 1.15.0, portable-atomic-util 0.2.8, proc-macro-crate 1.3.1, proc-macro-crate 2.0.2, proc-macro-error 1.0.4, proc-macro-error-attr 1.0.4, rustls-platform-verifier-android 0.1.1, secret-service 5.2.0, serde_spanned 0.6.9, servo_arc 0.5.0, sha2 0.10.9, signal-hook-registry 1.4.8, simd_cesu8 1.2.0, string_cache 0.11.0, syn 1.0.109, tao-macros 0.1.4, tempfile 3.27.0, thiserror 1.0.69, thiserror-impl 1.0.69, toml_datetime 0.6.3, toml_edit 0.19.15, toml_edit 0.20.2, wasm-bindgen 0.2.130, wasm-bindgen-futures 0.4.80, wasm-bindgen-macro 0.2.130, wasm-bindgen-macro-support 0.2.130, wasm-bindgen-shared 0.2.130, wasm-streams 0.5.0, web-sys 0.3.107, web_atoms 0.3.0, winapi 0.3.9, winapi-i686-pc-windows-gnu 0.4.0, winapi-x86_64-pc-windows-gnu 0.4.0, windows-sys 0.45.0, windows-sys 0.52.0, windows-targets 0.42.2, windows_aarch64_gnullvm 0.42.2, windows_aarch64_gnullvm 0.52.6, windows_aarch64_msvc 0.42.2, windows_aarch64_msvc 0.52.6, windows_i686_gnu 0.42.2, windows_i686_gnu 0.52.6, windows_i686_gnullvm 0.52.6, windows_i686_msvc 0.42.2, windows_i686_msvc 0.52.6, windows_x86_64_gnu 0.42.2, windows_x86_64_gnu 0.52.6, windows_x86_64_gnullvm 0.42.2, windows_x86_64_gnullvm 0.52.6, windows_x86_64_msvc 0.42.2, x11rb 0.13.2, x11rb-protocol 0.13.2, zbus-secret-service-keyring-store 1.0.1

</details>

<details><summary>MIT (66)</summary>

atk 0.18.2, atk-sys 0.18.2, cairo-rs 0.18.5, cairo-sys-rs 0.18.2, combine 4.6.9, crunchy 0.2.4, dlopen2 0.8.2, dlopen2_derive 0.4.3, dom_query 0.29.0, endi 1.1.1, gdk 0.18.2, gdk-pixbuf 0.18.5, gdk-pixbuf-sys 0.18.0, gdk-sys 0.18.2, gdkwayland-sys 0.18.2, gdkx11 0.18.2, gdkx11-sys 0.18.2, generic-array 0.14.7, gio 0.18.4, gio-sys 0.18.1, glib 0.18.5, glib-macros 0.18.5, glib-sys 0.18.1, gobject-sys 0.18.0, gtk 0.18.2, gtk-sys 0.18.2, gtk3-macros 0.18.2, is-docker 0.2.0, is-wsl 0.4.0, javascriptcore-rs 1.1.2, javascriptcore-rs-sys 1.1.1, libredox 0.1.25, memoffset 0.9.1, ordered-multimap 0.7.3, pango 0.18.3, pango-sys 0.18.0, phf 0.14.0, phf_generator 0.14.0, phf_macros 0.14.0, phf_shared 0.14.0, redox_syscall 0.5.18, redox_syscall 0.9.5, redox_users 0.5.3, rsqlite-vfs 0.2.0, rust-ini 0.21.3, schannel 0.1.29, soup3 0.5.0, soup3-sys 0.5.0, sqlite-wasm-rs 0.6.3, uds_windows 1.2.1, webkit2gtk 2.0.2, webkit2gtk-sys 2.0.2, winnow 0.5.40, x11 2.21.0, x11-dl 2.21.0, zbus 5.19.0, zbus 6.4.0, zbus_macros 5.19.0, zbus_macros 6.4.0, zbus_names 4.3.5, zbus_utils 6.1.0, zcheapstr 1.3.0, zruntime 0.2.4, zvariant 5.15.1, zvariant_derive 5.15.1, zvariant_utils 4.2.0

</details>

<details><summary>Apache-2.0 OR MIT OR Zlib (8)</summary>

objc2-cloud-kit 0.3.2, objc2-core-data 0.3.2, objc2-core-image 0.3.2, objc2-core-location 0.3.2, objc2-core-text 0.3.2, objc2-ui-kit 0.3.2, objc2-user-notifications 0.3.2, xkeysym 0.2.1

</details>

<details><summary>Apache-2.0 OR Apache-2.0 WITH LLVM-exception OR MIT (4)</summary>

linux-raw-sys 0.12.1, wasi 0.11.1+wasi-snapshot-preview1, wasip2 1.0.4+wasi-0.2.12, wit-bindgen 0.57.1

</details>

<details><summary>Apache-2.0 OR BSD-3-Clause OR MIT (2)</summary>

num_enum 0.7.6, num_enum_derive 0.7.6

</details>

<details><summary>Apache-2.0 OR LGPL-2.1-or-later OR MIT (2)</summary>

r-efi 5.3.0, r-efi 6.0.0

</details>

<details><summary>MPL-2.0 (2)</summary>

cssparser 0.38.0, selectors 0.41.0

</details>

<details><summary>Apache-2.0 (1)</summary>

gethostname 1.1.0

</details>

<details><summary>Apache-2.0 OR BSD-1-Clause OR MIT (1)</summary>

fiat-crypto 0.3.0

</details>

<details><summary>Apache-2.0 OR ISC OR MIT (1)</summary>

rustls-native-certs 0.8.4

</details>

<details><summary>CC0-1.0 (1)</summary>

tiny-keccak 2.0.2

</details>

<details><summary>CDLA-Permissive-2.0 (1)</summary>

webpki-root-certs 1.0.12

</details>

<details><summary>ISC (1)</summary>

libloading 0.7.4

</details>

<details><summary>MIT OR Unlicense (1)</summary>

jiff-static 0.2.43

</details>

### A3. Build-time and test-time only

Not shipped in the installer. Run on the build machine or in tests.

| License | Count |
|---|---:|
| Apache-2.0 OR MIT | 18 |
| MIT | 10 |
| Apache-2.0 | 1 |
| Apache-2.0 OR MIT OR Zlib | 1 |
| Apache-2.0 WITH LLVM-exception | 1 |

<details><summary>Apache-2.0 OR MIT (18)</summary>

autocfg 1.5.1, cargo_toml 1.0.1, cc 1.12.0, cfg-expr 0.15.8, cmake 0.1.58, find-msvc-tools 0.1.16, jobserver 0.1.34, pkg-config 0.3.34, rustc_version 0.4.1, shlex 2.0.1, string_cache_codegen 0.11.2, string_cache_codegen 0.6.1, system-deps 6.2.2, tauri-build 2.7.6, tauri-plugin 2.7.2, toml 0.8.2, vcpkg 0.2.15, version_check 0.9.5

</details>

<details><summary>MIT (10)</summary>

cfg_aliases 0.2.2, embed-resource 3.0.12, fs_extra 1.3.0, phf_codegen 0.13.1, phf_codegen 0.14.0, tauri-winres 0.3.7, version-compare 0.2.1, vswhom 0.1.0, vswhom-sys 0.1.3, winreg 0.56.0

</details>

<details><summary>Apache-2.0 (1)</summary>

minijinja 3.1.0

</details>

<details><summary>Apache-2.0 OR MIT OR Zlib (1)</summary>

static_vcruntime 3.0.0

</details>

<details><summary>Apache-2.0 WITH LLVM-exception (1)</summary>

target-lexicon 0.12.16

</details>

## Appendix B: npm packages (pnpm workspace)

1034 distinct package versions across all workspaces: 313 are bundled into the desktop app's web layer, 45 are used only by `apps/api` (removed in stage O1), and 676 are build, test and development tooling that is not shipped.

**Stage O1 result (measured on 2026-12-09 against the lockfiles at the tag `archive/hosted-api`).** `pnpm-lock.yaml` went from 1,307 to 1,098 package entries: 209 removed, 0 added (everything B2 lists, the Worker's own development tools such as `wrangler`, and `zod`, which the shared core package used only for the hosted API's messages). `Cargo.lock` went from 749 to 743 crates: 6 removed, 0 added (`ed25519-dalek`, `ed25519`, `curve25519-dalek`, `curve25519-dalek-derive`, `fiat-crypto`, `signature`, which only checked the old plan token). No dependency was added in O1. The tables above are the audit as of before the removal; the lockfiles are the current truth.

### B1. Bundled into the desktop app (production dependencies of apps/desktop, packages/ui and packages/core)

| License | Count |
|---|---:|
| MIT | 253 |
| ISC | 36 |
| Apache-2.0 | 7 |
| BSD-3-Clause | 6 |
| MIT OR Apache-2.0 | 4 |
| 0BSD | 2 |
| (MIT AND Zlib) | 1 |
| (MPL-2.0 OR Apache-2.0) | 1 |
| Apache-2.0 OR MIT | 1 |
| EPL-2.0 OR GPL-3.0-or-later | 1 |
| Unlicense | 1 |

<details><summary>MIT (253)</summary>

@antfu/install-pkg 2.1.0, @braintree/sanitize-url 7.1.2, @dnd-kit/accessibility 3.1.1, @dnd-kit/core 6.3.1, @dnd-kit/sortable 10.0.0, @dnd-kit/utilities 3.2.2, @floating-ui/core 1.8.0, @floating-ui/dom 1.8.0, @floating-ui/react-dom 2.1.9, @floating-ui/utils 0.2.12, @iconify/types 2.0.0, @iconify/utils 3.1.7, @mermaid-js/parser 2.0.1, @napi-rs/canvas 1.1.1, @napi-rs/canvas-win32-x64-msvc 1.1.1, @pdf-lib/standard-fonts 1.0.0, @pdf-lib/upng 1.0.1, @radix-ui/number 1.1.3, @radix-ui/primitive 1.2.0, @radix-ui/react-arrow 1.1.17, @radix-ui/react-avatar 1.3.1, @radix-ui/react-checkbox 1.4.1, @radix-ui/react-collection 1.2.0, @radix-ui/react-compose-refs 1.1.5, @radix-ui/react-context 1.3.0, @radix-ui/react-context-menu 2.4.1, @radix-ui/react-dialog 1.3.1, @radix-ui/react-direction 1.2.0, @radix-ui/react-dismissable-layer 1.2.1, @radix-ui/react-dropdown-menu 2.2.1, @radix-ui/react-focus-guards 1.2.0, @radix-ui/react-focus-scope 1.3.1, @radix-ui/react-id 1.1.4, @radix-ui/react-menu 2.2.1, @radix-ui/react-popover 1.3.1, @radix-ui/react-popper 1.4.0, @radix-ui/react-portal 1.2.0, @radix-ui/react-presence 1.1.11, @radix-ui/react-primitive 2.2.0, @radix-ui/react-radio-group 1.5.1, @radix-ui/react-roving-focus 1.2.1, @radix-ui/react-scroll-area 1.4.0, @radix-ui/react-select 2.4.1, @radix-ui/react-slot 1.5.0, @radix-ui/react-switch 1.4.1, @radix-ui/react-tabs 1.2.1, @radix-ui/react-toast 1.3.1, @radix-ui/react-tooltip 1.4.1, @radix-ui/react-use-callback-ref 1.1.5, @radix-ui/react-use-controllable-state 1.3.0, @radix-ui/react-use-effect-event 0.0.5, @radix-ui/react-use-is-hydrated 0.1.3, @radix-ui/react-use-layout-effect 1.1.4, @radix-ui/react-use-rect 1.1.4, @radix-ui/react-use-size 1.1.5, @radix-ui/react-visually-hidden 1.2.13, @radix-ui/rect 1.1.3, @shikijs/core 4.6.0, @shikijs/engine-javascript 4.6.0, @shikijs/engine-oniguruma 4.6.0, @shikijs/langs 4.6.0, @shikijs/primitive 4.6.0, @shikijs/themes 4.6.0, @shikijs/types 4.6.0, @shikijs/vscode-textmate 10.1.0, @tanstack/react-store 0.11.2, @tanstack/react-table 9.3.1, @tanstack/react-virtual 3.14.26, @tanstack/store 0.11.2, @tanstack/table-core 9.3.1, @tanstack/virtual-core 3.19.11, @tiptap/core 3.34.0, @tiptap/extension-blockquote 3.34.0, @tiptap/extension-bold 3.34.0, @tiptap/extension-bubble-menu 3.34.0, @tiptap/extension-bullet-list 3.34.0, @tiptap/extension-code 3.34.0, @tiptap/extension-code-block 3.34.0, @tiptap/extension-document 3.34.0, @tiptap/extension-dropcursor 3.34.0, @tiptap/extension-floating-menu 3.34.0, @tiptap/extension-gapcursor 3.34.0, @tiptap/extension-hard-break 3.34.0, @tiptap/extension-heading 3.34.0, @tiptap/extension-horizontal-rule 3.34.0, @tiptap/extension-italic 3.34.0, @tiptap/extension-link 3.34.0, @tiptap/extension-list 3.34.0, @tiptap/extension-list-item 3.34.0, @tiptap/extension-list-keymap 3.34.0, @tiptap/extension-ordered-list 3.34.0, @tiptap/extension-paragraph 3.34.0, @tiptap/extension-placeholder 3.34.0, @tiptap/extension-strike 3.34.0, @tiptap/extension-table 3.34.0, @tiptap/extension-table-cell 3.34.0, @tiptap/extension-table-header 3.34.0, @tiptap/extension-table-row 3.34.0, @tiptap/extension-task-item 3.34.0, @tiptap/extension-task-list 3.34.0, @tiptap/extension-text 3.34.0, @tiptap/extension-underline 3.34.0, @tiptap/extensions 3.34.0, @tiptap/pm 3.34.0, @tiptap/react 3.34.0, @tiptap/starter-kit 3.34.0, @types/d3 7.4.3, @types/d3-array 3.2.2, @types/d3-axis 3.0.6, @types/d3-brush 3.0.6, @types/d3-chord 3.0.6, @types/d3-color 3.1.3, @types/d3-contour 3.0.6, @types/d3-delaunay 6.0.4, @types/d3-dispatch 3.0.7, @types/d3-drag 3.0.7, @types/d3-dsv 3.0.7, @types/d3-ease 3.0.2, @types/d3-fetch 3.0.7, @types/d3-force 3.0.10, @types/d3-format 3.0.4, @types/d3-geo 3.1.1, @types/d3-hierarchy 3.1.7, @types/d3-interpolate 3.0.4, @types/d3-path 3.1.1, @types/d3-polygon 3.0.2, @types/d3-quadtree 3.0.6, @types/d3-random 3.0.4, @types/d3-scale 4.0.9, @types/d3-scale-chromatic 3.1.0, @types/d3-selection 3.0.12, @types/d3-shape 3.2.0, @types/d3-time 3.0.4, @types/d3-time-format 4.0.3, @types/d3-timer 3.0.2, @types/d3-transition 3.0.9, @types/d3-zoom 3.0.9, @types/geojson 7946.0.16, @types/hast 3.0.5, @types/mdast 4.0.4, @types/react 19.3.0, @types/react-dom 19.3.0, @types/trusted-types 2.0.7, @types/unist 3.0.3, @types/use-sync-external-store 0.0.6, @upsetjs/venn.js 2.0.0, aria-hidden 1.2.6, ccount 2.0.1, character-entities-html4 2.1.0, character-entities-legacy 3.0.0, clsx 2.1.1, cmdk 1.1.1, comma-separated-tokens 2.0.3, commander 15.1.0, commander 7.2.0, cose-base 1.0.3, cose-base 2.2.0, csstype 3.2.3, cytoscape 3.35.0, cytoscape-cose-bilkent 4.1.0, cytoscape-fcose 2.2.0, dagre-d3-es 7.0.14, dayjs 1.11.23, dequal 2.0.3, detect-node-es 1.1.0, devlop 1.1.0, es-toolkit 1.53.2, fast-equals 5.4.5, fflate 0.8.3, get-nonce 1.0.1, hachure-fill 0.5.2, hast-util-to-html 9.0.6, hast-util-whitespace 3.0.0, html-void-elements 3.0.0, iconv-lite 0.6.3, import-meta-resolve 4.2.0, isomorphic.js 0.2.5, katex 0.18.10, katex 0.19.1, khroma 2.1.0, layout-base 1.0.2, layout-base 2.0.1, lib0 0.2.120, linkifyjs 4.4.0, lodash-es 4.18.1, marked 16.4.2, mdast-util-to-hast 13.2.1, mermaid 12.3.0, micromark-util-character 2.1.1, micromark-util-encode 2.0.1, micromark-util-sanitize-uri 2.0.1, micromark-util-symbol 2.0.1, micromark-util-types 2.0.3, oniguruma-parser 0.12.2, oniguruma-to-es 4.3.6, orderedmap 2.1.1, package-manager-detector 1.9.0, path-data-parser 0.1.0, pdf-lib 1.17.1, points-on-curve 0.2.0, points-on-path 0.2.1, property-information 7.2.0, prosemirror-changeset 2.4.6, prosemirror-commands 1.7.2, prosemirror-dropcursor 1.8.4, prosemirror-gapcursor 1.4.1, prosemirror-history 1.5.1, prosemirror-inputrules 1.5.1, prosemirror-keymap 1.2.3, prosemirror-model 1.25.13, prosemirror-schema-list 1.6.0, prosemirror-state 1.4.4, prosemirror-tables 1.8.5, prosemirror-transform 1.12.5, prosemirror-view 1.42.9, rbush 4.0.1, react 19.3.1, react-dom 19.3.1, react-remove-scroll 2.7.2, react-remove-scroll-bar 2.3.8, react-resizable-panels 4.24.0, react-style-singleton 2.2.3, regex 6.1.0, regex-recursion 6.0.2, regex-utilities 2.3.0, rope-sequence 1.3.4, roughjs 4.6.6, safer-buffer 2.1.2, scheduler 0.28.0, shiki 4.6.0, space-separated-tokens 2.0.2, stringify-entities 4.0.4, stylis 4.4.0, tailwind-merge 3.7.0, tinyexec 1.3.1, trim-lines 3.0.1, ts-dedent 2.3.0, unist-util-is 6.0.1, unist-util-position 5.0.0, unist-util-stringify-position 4.0.0, unist-util-visit 5.2.0, unist-util-visit-parents 6.1.0, use-callback-ref 1.3.3, use-sidecar 1.1.3, use-sync-external-store 1.7.0, vfile 6.0.3, vfile-message 4.0.4, w3c-keyname 2.2.8, y-prosemirror 1.3.7, y-protocols 1.0.7, yjs 13.6.33, zod 4.6.7, zwitch 2.0.4

</details>

<details><summary>ISC (36)</summary>

@ungap/structured-clone 1.4.0, d3 7.9.2, d3-array 3.2.5, d3-axis 3.0.1, d3-brush 3.0.1, d3-chord 3.0.2, d3-color 3.1.1, d3-contour 4.0.3, d3-delaunay 6.0.6, d3-dispatch 3.0.2, d3-drag 3.0.1, d3-dsv 3.0.2, d3-fetch 3.0.2, d3-force 3.0.1, d3-format 3.1.3, d3-geo 3.1.2, d3-hierarchy 3.1.3, d3-interpolate 3.0.2, d3-path 3.1.1, d3-polygon 3.0.2, d3-quadtree 3.0.2, d3-random 3.0.2, d3-scale 4.0.3, d3-scale-chromatic 3.1.1, d3-selection 3.0.1, d3-shape 3.2.1, d3-time 3.1.1, d3-time-format 4.1.1, d3-timer 3.0.2, d3-transition 3.0.2, d3-zoom 3.0.1, delaunator 5.1.0, internmap 1.0.1, internmap 2.0.3, lucide-react 1.73.0, quickselect 3.0.0

</details>

<details><summary>Apache-2.0 (7)</summary>

@chevrotain/cst-dts-gen 13.2.0, @chevrotain/gast 13.2.0, @chevrotain/regexp-to-ast 13.2.0, @chevrotain/types 13.2.0, @chevrotain/utils 13.2.0, chevrotain 13.2.0, pdfjs-dist 6.5.438

</details>

<details><summary>BSD-3-Clause (6)</summary>

d3-array 2.12.1, d3-ease 3.0.2, d3-path 1.0.9, d3-sankey 0.12.3, d3-shape 1.3.7, rw 1.3.3

</details>

<details><summary>MIT OR Apache-2.0 (4)</summary>

@tauri-apps/plugin-deep-link 2.6.3, @tauri-apps/plugin-global-shortcut 2.4.1, @tauri-apps/plugin-notification 2.8.1, @tauri-apps/plugin-window-state 2.5.0

</details>

<details><summary>0BSD (2)</summary>

tslib 1.14.1, tslib 2.9.1

</details>

<details><summary>(MIT AND Zlib) (1)</summary>

pako 1.0.11

</details>

<details><summary>(MPL-2.0 OR Apache-2.0) (1)</summary>

dompurify 3.4.18

</details>

<details><summary>Apache-2.0 OR MIT (1)</summary>

@tauri-apps/api 2.12.5

</details>

<details><summary>EPL-2.0 OR GPL-3.0-or-later (1)</summary>

elkjs 0.12.1

</details>

<details><summary>Unlicense (1)</summary>

robust-predicates 3.0.3

</details>

### B2. Production dependencies that only apps/api used (removed in stage O1, 2026-12-09)

| License | Count |
|---|---:|
| MIT | 42 |
| Apache-2.0 | 2 |
| BSD-3-Clause | 1 |

<details><summary>MIT (42)</summary>

@better-auth/core 1.7.27, @better-auth/drizzle-adapter 1.7.27, @better-auth/kysely-adapter 1.7.27, @better-auth/memory-adapter 1.7.27, @better-auth/mongo-adapter 1.7.27, @better-auth/passkey 1.7.27, @better-auth/prisma-adapter 1.7.27, @better-auth/telemetry 1.7.27, @better-auth/utils 0.5.1, @better-fetch/fetch 1.3.3, @hexagon/base64 1.1.28, @levischuck/tiny-cbor 0.2.11, @noble/ciphers 2.4.0, @noble/hashes 2.4.0, @peculiar/asn1-android 2.11.1, @peculiar/asn1-cms 2.11.1, @peculiar/asn1-csr 2.11.1, @peculiar/asn1-ecc 2.11.1, @peculiar/asn1-pfx 2.11.1, @peculiar/asn1-pkcs8 2.11.1, @peculiar/asn1-pkcs9 2.11.1, @peculiar/asn1-rsa 2.11.1, @peculiar/asn1-schema 2.11.1, @peculiar/asn1-x509 2.11.1, @peculiar/asn1-x509-attr 2.11.1, @peculiar/utils 2.0.3, @peculiar/x509 1.14.3, @simplewebauthn/browser 13.3.0, @simplewebauthn/server 13.3.3, @standard-schema/spec 1.1.0, better-auth 1.7.27, better-call 1.4.6, defu 6.1.7, hono 4.13.19, jose 6.2.18, kysely 0.29.9, nanostores 1.5.5, pvtsutils 1.3.6, pvutils 1.2.0, rou3 0.9.2, set-cookie-parser 3.2.2, tsyringe 4.10.0

</details>

<details><summary>Apache-2.0 (2)</summary>

drizzle-orm 0.45.4, reflect-metadata 0.2.2

</details>

<details><summary>BSD-3-Clause (1)</summary>

asn1js 3.1.0

</details>

### B3. Build, test and development tooling (not shipped)

Includes the spikes, the browser extension and the landing-page build.

| License | Count |
|---|---:|
| MIT | 581 |
| Apache-2.0 | 31 |
| ISC | 29 |
| BSD-3-Clause | 8 |
| BSD-2-Clause | 6 |
| MIT OR Apache-2.0 | 4 |
| MPL-2.0 | 4 |
| Unknown | 4 |
| (MIT OR CC0-1.0) | 2 |
| Apache-2.0 OR MIT | 2 |
| Apache-2.0 AND LGPL-3.0-or-later | 1 |
| Apache-2.0 AND MIT | 1 |
| BlueOak-1.0.0 | 1 |
| CC-BY-4.0 | 1 |
| CC0-1.0 | 1 |

<details><summary>MIT (581)</summary>

@adobe/css-tools 4.5.0, @alloc/quick-lru 5.3.0, @babel/code-frame 7.29.7, @babel/compat-data 7.29.7, @babel/core 7.29.13, @babel/generator 7.29.13, @babel/generator 7.29.15, @babel/helper-annotate-as-pure 7.29.7, @babel/helper-compilation-targets 7.29.13, @babel/helper-create-class-features-plugin 7.29.13, @babel/helper-globals 7.29.7, @babel/helper-member-expression-to-functions 7.29.14, @babel/helper-module-imports 7.29.7, @babel/helper-module-transforms 7.29.13, @babel/helper-module-transforms 7.29.14, @babel/helper-optimise-call-expression 7.29.7, @babel/helper-plugin-utils 7.29.7, @babel/helper-replace-supers 7.29.7, @babel/helper-skip-transparent-expression-wrappers 7.29.13, @babel/helper-string-parser 7.29.13, @babel/helper-string-parser 7.29.15, @babel/helper-validator-identifier 7.29.7, @babel/helper-validator-option 7.29.7, @babel/helpers 7.29.13, @babel/parser 7.29.13, @babel/parser 7.29.15, @babel/plugin-syntax-jsx 7.29.7, @babel/plugin-syntax-typescript 7.29.7, @babel/plugin-transform-modules-commonjs 7.29.14, @babel/plugin-transform-react-display-name 7.29.7, @babel/plugin-transform-react-jsx 7.29.7, @babel/plugin-transform-react-jsx-development 7.29.7, @babel/plugin-transform-react-jsx-self 7.29.7, @babel/plugin-transform-react-jsx-source 7.29.7, @babel/plugin-transform-react-pure-annotations 7.29.7, @babel/plugin-transform-typescript 7.29.15, @babel/preset-react 7.29.7, @babel/preset-typescript 7.29.7, @babel/runtime 7.29.13, @babel/template 7.29.7, @babel/traverse 7.29.13, @babel/traverse 7.29.15, @babel/types 7.29.11, @babel/types 7.29.15, @clack/core 1.6.0, @clack/prompts 1.9.0, @cloudflare/vitest-plugin 1.9.0, @cspotcode/source-map-support 0.8.1, @esbuild-kit/core-utils 3.3.2, @esbuild-kit/esm-loader 2.6.5, @esbuild/win32-x64 0.18.20, @esbuild/win32-x64 0.25.12, @esbuild/win32-x64 0.28.2, @exodus/bytes 1.16.0, @formatjs/fast-memoize 3.1.7, @formatjs/icu-messageformat-parser 3.5.23, @formatjs/icu-skeleton-parser 2.1.13, @formatjs/intl 6.1.5, @img/colour 1.1.0, @inquirer/ansi 2.0.10, @inquirer/confirm 6.3.5, @inquirer/core 12.0.6, @inquirer/figures 2.0.10, @inquirer/type 4.2.1, @jridgewell/gen-mapping 0.3.13, @jridgewell/remapping 2.3.5, @jridgewell/resolve-uri 3.1.2, @jridgewell/sourcemap-codec 1.6.0, @jridgewell/trace-mapping 0.3.31, @jridgewell/trace-mapping 0.3.9, @ladle/react 5.1.1, @ladle/react-context 1.0.1, @mdx-js/mdx 3.1.1, @mdx-js/react 3.1.1, @mrleebo/prisma-ast 0.16.0, @mswjs/interceptors 0.41.9, @nodelib/fs.scandir 2.1.5, @nodelib/fs.stat 2.0.5, @nodelib/fs.walk 1.2.8, @open-draft/deferred-promise 2.2.0, @open-draft/deferred-promise 3.0.0, @open-draft/logger 0.3.0, @open-draft/until 2.1.0, @oxc-project/types 0.156.0, @poppinss/colors 4.1.6, @poppinss/dumper 0.6.5, @poppinss/exception 1.2.3, @radix-ui/react-accessible-icon 1.2.0, @radix-ui/react-accordion 1.3.1, @radix-ui/react-alert-dialog 1.2.1, @radix-ui/react-aspect-ratio 1.2.0, @radix-ui/react-collapsible 1.2.1, @radix-ui/react-form 0.3.0, @radix-ui/react-hover-card 1.2.1, @radix-ui/react-label 2.1.17, @radix-ui/react-menubar 1.2.1, @radix-ui/react-navigation-menu 1.4.1, @radix-ui/react-one-time-password-field 0.2.1, @radix-ui/react-password-toggle-field 0.2.1, @radix-ui/react-progress 1.2.1, @radix-ui/react-separator 1.2.0, @radix-ui/react-slider 1.6.1, @radix-ui/react-toggle 1.2.1, @radix-ui/react-toggle-group 1.2.1, @radix-ui/react-toolbar 1.2.1, @radix-ui/react-use-escape-keydown 1.1.6, @radix-ui/react-use-previous 1.1.4, @rolldown/binding-win32-x64-msvc 1.2.19, @rolldown/pluginutils 1.0.0-beta.27, @rolldown/pluginutils 1.1.1, @rollup/rollup-win32-x64-gnu 4.68.2, @rollup/rollup-win32-x64-msvc 4.68.2, @sindresorhus/is 7.2.0, @sindresorhus/merge-streams 2.3.0, @testing-library/dom 10.4.2, @testing-library/jest-dom 7.0.1, @testing-library/react 16.3.3, @testing-library/user-event 14.6.12, @tiptap/extension-code 3.33.1, @tiptap/extension-highlight 3.33.1, @tiptap/extension-list 3.33.1, @tiptap/extension-typography 3.13.0, @tldraw/state 5.6.0, @tldraw/state-react 5.6.0, @tldraw/store 5.6.0, @tldraw/tlschema 5.6.0, @tldraw/utils 5.6.0, @tldraw/validate 5.6.0, @types/aria-query 5.0.4, @types/babel__core 7.20.5, @types/babel__generator 7.27.0, @types/babel__template 7.4.4, @types/babel__traverse 7.28.0, @types/chai 5.2.3, @types/chrome 0.3.7, @types/debug 4.1.13, @types/deep-eql 4.0.2, @types/estree 1.0.10, @types/estree-jsx 1.0.5, @types/har-format 1.2.16, @types/katex 0.16.8, @types/mdx 2.0.14, @types/ms 2.1.0, @types/node 18.19.130, @types/node 26.6.6, @types/node-fetch 2.6.13, @types/prismjs 1.26.6, @types/rbush 4.0.0, @types/set-cookie-parser 2.4.10, @types/statuses 2.0.6, @types/unist 2.0.11, @types/yargs 17.0.24, @types/yargs-parser 21.0.3, @vitejs/plugin-react 4.7.0, @vitejs/plugin-react 6.3.0, @vitejs/plugin-react-swc 3.11.0, @vitest/mocker 5.1.0, @vitest/spy 5.1.0, @xyflow/react 12.12.1, @xyflow/system 0.0.84, abort-controller 3.0.0, accepts 1.3.8, acorn 8.19.0, acorn-jsx 5.3.2, agentkeepalive 4.6.0, ansi-regex 5.0.1, ansi-regex 6.6.0, ansi-styles 4.3.0, ansi-styles 5.2.0, ansi-styles 6.2.3, any-promise 1.3.0, arg 5.0.2, assertion-error 2.0.1, astring 1.9.0, asynckit 0.4.0, auth 1.7.27, autoprefixer 10.6.2, bail 2.0.2, bcp-47 2.1.2, bcp-47-match 2.0.3, binary-extensions 2.3.0, boxen 8.0.1, braces 3.0.3, browserslist 4.29.5, buffer-from 1.1.2, bundle-name 4.1.1, c12 4.0.0-rc.4, cache-content-type 1.0.1, call-bind-apply-helpers 1.0.2, call-bound 1.0.4, camelcase 8.0.0, camelcase-css 2.0.1, chai 6.3.0, chalk 5.3.0, chalk 5.6.2, character-entities 2.0.2, character-reference-invalid 2.0.1, chokidar 3.6.0, chokidar 4.0.3, cjs-module-lexer 1.2.3, classcat 5.0.5, classnames 2.5.1, cli-boxes 3.0.0, co 4.6.0, collapse-white-space 2.1.0, color-convert 2.0.1, color-name 1.1.4, combined-stream 1.0.8, commander 12.1.0, commander 4.1.1, confbox 0.3.2, content-disposition 0.5.4, content-type 1.0.5, convert-source-map 2.0.0, cookie 1.1.1, cookies 0.9.2, cross-spawn 7.1.2, css-selector-parser 3.3.0, css.escape 1.5.1, data-urls 8.0.0, debug 4.4.3, decimal.js 10.6.0, decode-named-character-reference 1.3.0, decode-uri-component 0.5.1, deep-equal 1.0.1, default-browser 5.5.1, default-browser-id 5.0.1, define-lazy-prop 3.0.0, delayed-stream 1.0.0, delegates 1.0.0, depd 1.1.2, depd 2.0.0, destr 2.0.5, destroy 1.2.0, direction 2.0.1, dlv 1.1.3, dom-accessibility-api 0.5.16, dom-accessibility-api 0.6.3, drizzle-kit 0.31.11, dunder-proto 1.0.1, ee-first 1.1.1, emoji-regex 10.6.0, emoji-regex 8.0.0, encodeurl 1.0.2, error-stack-parser-es 1.0.5, es-define-property 1.0.1, es-errors 1.3.0, es-module-lexer 2.3.2, es-object-atoms 1.1.2, es-set-tostringtag 2.1.0, esast-util-from-estree 2.0.0, esast-util-from-js 2.0.1, esbuild 0.18.20, esbuild 0.25.12, esbuild 0.28.2, escalade 3.2.0, escape-html 1.0.3, escape-string-regexp 5.0.0, estree-util-attach-comments 3.0.0, estree-util-build-jsx 3.0.1, estree-util-is-identifier-name 3.0.0, estree-util-scope 1.0.1, estree-util-to-js 2.0.0, estree-util-visit 2.0.0, estree-walker 3.0.3, event-target-shim 5.0.1, eventemitter3 4.0.7, exsolve 1.2.0, extend 3.0.2, fast-glob 3.3.3, fast-string-truncated-width 3.0.3, fast-string-width 3.0.2, fast-wrap-ansi 0.2.2, fdir 6.5.0, fill-range 7.1.1, filter-obj 5.1.0, form-data 4.0.6, form-data-encoder 1.7.2, formdata-node 4.4.1, fraction.js 5.3.4, fresh 0.5.2, function-bind 1.1.2, generator-function 2.0.1, gensync 1.0.0-beta.2, get-east-asian-width 1.7.0, get-intrinsic 1.3.0, get-port 7.2.0, get-proto 1.0.1, get-tsconfig 4.14.3, globby 14.1.0, globrex 0.1.2, gopd 1.2.0, graphql 16.15.0, has-symbols 1.1.0, has-tostringtag 1.0.2, hasown 2.0.4, hast-util-classnames 3.0.0, hast-util-from-parse5 8.0.4, hast-util-has-property 3.0.0, hast-util-parse-selector 4.0.0, hast-util-raw 9.2.0, hast-util-select 6.0.4, hast-util-to-estree 3.1.3, hast-util-to-jsx-runtime 2.3.7, hast-util-to-parse5 8.0.1, hast-util-to-string 3.0.1, hastscript 9.0.3, headers-polyfill 5.0.1, history 5.3.0, html-encoding-sniffer 7.0.0, http-assert 1.5.0, http-errors 1.8.1, humanize-ms 1.2.1, ignore 7.0.14, indent-string 4.0.0, inline-style-parser 0.2.7, inline-style-parser 0.2.9, is-alphabetical 2.0.1, is-alphanumerical 2.0.1, is-binary-path 2.1.0, is-core-module 2.18.0, is-decimal 2.0.1, is-docker 3.0.0, is-extglob 2.1.1, is-fullwidth-code-point 3.0.0, is-generator-function 1.1.2, is-glob 4.0.3, is-hexadecimal 2.0.1, is-in-ssh 1.0.0, is-inside-container 1.0.0, is-node-process 1.2.0, is-number 7.0.0, is-plain-obj 4.1.0, is-plain-object 5.1.0, is-potential-custom-element-name 1.0.1, is-regex 1.2.1, is-wsl 3.1.1, jiti 1.21.7, jiti 2.7.0, js-tokens 4.0.0, jsdom 31.0.1, jsesc 3.1.0, json5 2.2.3, keygrip 1.1.0, kleur 3.0.3, kleur 4.1.5, koa 2.16.4, koa-compose 4.1.0, koa-convert 2.0.0, lilconfig 2.1.0, lilconfig 3.1.5, lines-and-columns 1.2.4, lodash.isequal 4.5.0, lodash.isequalwith 4.4.0, lodash.merge 4.6.2, lodash.throttle 4.1.1, lodash.uniq 4.5.0, longest-streak 3.1.0, loose-envify 1.4.0, lz-string 1.5.0, magic-string 1.4.5, markdown-extensions 2.0.0, markdown-table 3.1.0, math-intrinsics 1.1.0, mdast-util-find-and-replace 3.0.4, mdast-util-from-markdown 2.1.0, mdast-util-gfm 3.1.0, mdast-util-gfm-autolink-literal 2.1.0, mdast-util-gfm-footnote 2.1.0, mdast-util-gfm-strikethrough 2.0.1, mdast-util-gfm-table 2.0.1, mdast-util-gfm-task-list-item 2.0.1, mdast-util-mdx 3.0.0, mdast-util-mdx-expression 2.0.1, mdast-util-mdx-jsx 3.2.1, mdast-util-mdxjs-esm 2.0.1, mdast-util-phrasing 4.1.0, mdast-util-to-markdown 2.2.3, mdast-util-to-string 4.0.0, media-typer 0.3.0, merge2 1.4.1, micromark 4.0.3, micromark-core-commonmark 2.0.4, micromark-extension-gfm 3.0.0, micromark-extension-gfm-autolink-literal 2.1.0, micromark-extension-gfm-footnote 2.1.0, micromark-extension-gfm-strikethrough 2.1.0, micromark-extension-gfm-table 2.1.2, micromark-extension-gfm-tagfilter 2.0.0, micromark-extension-gfm-task-list-item 2.1.0, micromark-extension-mdx-expression 3.0.1, micromark-extension-mdx-jsx 3.0.2, micromark-extension-mdx-md 2.0.0, micromark-extension-mdxjs 3.0.0, micromark-extension-mdxjs-esm 3.0.0, micromark-factory-destination 2.0.1, micromark-factory-label 2.0.1, micromark-factory-mdx-expression 2.0.3, micromark-factory-space 2.1.0, micromark-factory-title 2.0.1, micromark-factory-whitespace 2.0.1, micromark-util-chunked 2.0.1, micromark-util-classify-character 2.0.1, micromark-util-combine-extensions 2.0.1, micromark-util-decode-numeric-character-reference 2.0.2, micromark-util-decode-string 2.0.1, micromark-util-edit-map 1.0.0, micromark-util-events-to-acorn 2.0.3, micromark-util-html-tag-name 2.0.1, micromark-util-normalize-identifier 2.0.1, micromark-util-resolve-all 2.0.1, micromark-util-subtokenize 2.1.0, micromatch 4.0.8, mime-db 1.52.0, mime-types 2.1.35, min-indent 1.0.1, miniflare 5.20261119.0-beta, mitt 3.0.1, modern-tar 0.8.6, ms 2.1.3, msw 2.15.0, mz 2.7.0, nanoid 3.3.20, negotiator 0.6.3, node-domexception 1.0.0, node-fetch 2.7.0, node-releases 2.0.63, normalize-path 3.0.0, object-assign 4.1.1, object-hash 3.0.0, obug 3.0.0, on-finished 2.4.2, open 10.2.0, open 11.0.4, outvariant 1.4.3, parse-entities 4.0.2, parse5 8.1.1, parse5-parser-stream 8.1.1, parseurl 1.3.3, path-key 3.1.1, path-parse 1.0.7, path-to-regexp 6.3.0, path-type 6.0.0, pathe 2.0.3, picomatch 2.3.2, picomatch 4.0.7, pirates 4.0.7, pkg-types 2.4.0, postcss 8.5.33, postcss-import 15.1.0, postcss-js 4.1.0, postcss-load-config 6.0.1, postcss-nested 6.2.0, postcss-selector-parser 6.1.6, postcss-value-parser 4.2.0, powershell-utils 0.2.1, prettier 3.10.1, pretty-format 27.5.1, prism-react-renderer 2.4.1, prompts 2.4.2, prop-types 15.8.1, punycode 2.3.1, query-string 9.5.1, queue-microtask 1.2.3, radix-ui 1.8.1, rbush 3.0.1, rc9 3.1.0, react-hotkeys-hook 4.6.2, react-inspector 6.0.2, react-is 16.13.1, react-is 17.0.2, react-refresh 0.17.0, read-cache 1.0.2, readdirp 3.6.0, readdirp 4.1.2, recma-build-jsx 1.0.0, recma-jsx 1.0.1, recma-parse 1.0.0, recma-stringify 1.0.0, redent 3.0.0, rehype-class-names 2.0.0, rehype-raw 7.0.0, rehype-recma 1.0.0, remark-gfm 4.0.1, remark-mdx 3.1.1, remark-parse 11.0.0, remark-rehype 11.1.2, remark-stringify 11.0.0, require-directory 2.1.1, resolve 1.22.14, resolve-pkg-maps 1.0.0, rettime 0.11.12, reusify 1.1.0, rolldown 1.2.19, rollup 4.68.2, run-applescript 7.1.0, run-parallel 1.2.0, safe-buffer 5.2.1, safe-regex-test 1.1.0, shebang-command 2.0.0, shebang-regex 3.0.0, sisteransi 1.0.5, sisteransi 2.0.0, slash 5.1.0, source-map-support 0.5.21, split-on-first 3.0.0, statuses 1.5.0, statuses 2.0.2, std-env 4.3.0, strict-event-emitter 0.5.1, string-width 4.2.3, string-width 7.2.0, string-width 8.3.0, strip-ansi 6.0.1, strip-ansi 7.2.0, strip-indent 3.0.0, style-to-js 1.1.21, style-to-object 1.0.14, style-to-object 2.0.2, sucrase 3.35.1, supports-color 10.2.2, supports-preserve-symlinks-flag 1.0.0, tagged-tag 1.0.0, tailwindcss 3.4.19, thenify 3.3.1, thenify-all 1.6.0, tinybench 6.2.3, tinyglobby 0.2.17, tldts 7.4.19, tldts-core 7.4.19, to-regex-range 5.0.1, toidentifier 1.0.1, tr46 0.0.3, tr46 7.0.0, trough 2.2.0, tsconfck 3.1.6, tsscmp 1.0.6, tsx 4.23.15, type-is 1.6.18, typed-query-selector 2.12.3, undici 7.30.2, undici 8.12.4, undici-types 5.26.5, undici-types 8.9.0, unenv 2.0.0-rc.24, unicorn-magic 0.3.0, unified 11.0.5, unist-util-position-from-estree 2.0.0, until-async 3.0.2, update-browserslist-db 1.3.4, util-deprecate 1.0.2, vary 1.1.2, vfile-location 5.0.4, vite 6.4.6, vite 8.3.8, vite-tsconfig-paths 5.1.4, vitest 5.1.0, vitest-axe 0.1.0, w3c-xmlserializer 6.0.0, web-namespaces 2.0.1, web-streams-polyfill 4.0.0-beta.3, whatwg-mimetype 5.0.0, whatwg-url 17.3.0, whatwg-url 5.0.0, why-is-node-running 3.2.1, widest-line 5.0.0, wrap-ansi 7.0.0, wrap-ansi 9.0.2, ws 8.23.1, wsl-utils 0.1.0, wsl-utils 1.0.1, xmlchars 2.2.0, yargs 17.7.3, yargs 18.2.0, ylru 1.4.0, yocto-spinner 1.2.2, yoctocolors 2.2.0, youch 4.1.0-beta.10, youch-core 0.3.3, zod 4.6.6, zustand 4.5.7

</details>

<details><summary>Apache-2.0 (31)</summary>

@chevrotain/cst-dts-gen 12.0.0, @chevrotain/gast 12.0.0, @chevrotain/regexp-to-ast 12.0.0, @chevrotain/types 12.0.0, @chevrotain/utils 12.0.0, @cloudflare/workerd-windows-64 1.20261119.1, @drizzle-team/brocli 0.10.2, @playwright/test 1.65.1, @puppeteer/browsers 3.2.7, @swc/core 1.16.22, @swc/counter 0.1.3, @swc/types 0.1.28, @typescript/typescript-win32-x64 7.0.2, aria-query 5.3.0, aria-query 5.3.2, baseline-browser-mapping 2.11.35, chevrotain 12.0.0, chromium-bidi 157.0.8090-0, cloudflare 5.2.0, detect-libc 2.1.2, didyoumean 1.2.2, expect-type 1.4.0, playwright 1.65.1, playwright-core 1.65.1, puppeteer-core 25.17.0, sharp 0.35.5, ts-interface-checker 0.1.13, typescript 7.0.2, webdriver-bidi-protocol 1.0.2, workerd 1.20261119.1, xml-name-validator 5.0.0

</details>

<details><summary>ISC (29)</summary>

ansi-align 3.0.1, anymatch 3.1.3, boolbase 1.0.0, cli-width 4.1.0, cliui 8.0.1, cliui 9.0.1, electron-to-chromium 1.5.479, fastq 1.20.3, get-caller-file 2.0.5, glob-parent 5.1.2, glob-parent 6.0.2, idb 7.1.1, inherits 2.0.4, isexe 2.0.0, lru-cache 5.1.1, mute-stream 3.0.0, picocolors 1.1.1, quickselect 2.0.0, saxes 6.0.0, semver 6.3.2, semver 7.8.6, setprototypeof 1.2.0, signal-exit 4.1.0, which 2.0.2, y18n 5.0.8, yallist 3.1.1, yaml 2.9.1, yargs-parser 21.1.1, yargs-parser 22.0.0

</details>

<details><summary>BSD-3-Clause (8)</summary>

devtools-protocol 0.0.1182435, devtools-protocol 0.0.1717327, intl-messageformat 12.1.5, react-intl 12.1.7, source-map 0.6.1, source-map 0.7.6, source-map-js 1.2.2, tough-cookie 6.1.0

</details>

<details><summary>BSD-2-Clause (6)</summary>

dotenv 16.3.1, dotenv 17.4.2, entities 9.0.0, nth-check 2.1.1, webidl-conversions 3.0.1, webidl-conversions 8.0.1

</details>

<details><summary>MIT OR Apache-2.0 (4)</summary>

@cloudflare/kv-asset-handler 0.5.1, @cloudflare/unenv-preset 2.16.2, @cloudflare/workers-utils 0.56.0, wrangler 4.166.0

</details>

<details><summary>MPL-2.0 (4)</summary>

@axe-core/playwright 4.14.0, axe-core 4.14.1, lightningcss 1.33.0, lightningcss-win32-x64-msvc 1.33.0

</details>

<details><summary>Unknown (4)</summary>

@tldraw/driver 5.6.0, @tldraw/editor 5.6.0, only 0.0.2, tldraw 5.6.0

</details>

<details><summary>(MIT OR CC0-1.0) (2)</summary>

type-fest 4.41.0, type-fest 5.10.0

</details>

<details><summary>Apache-2.0 OR MIT (2)</summary>

@tauri-apps/cli 2.12.5, @tauri-apps/cli-win32-x64-msvc 2.12.5

</details>

<details><summary>Apache-2.0 AND LGPL-3.0-or-later (1)</summary>

@img/sharp-win32-x64 0.35.5

</details>

<details><summary>Apache-2.0 AND MIT (1)</summary>

@swc/core-win32-x64-msvc 1.16.22

</details>

<details><summary>BlueOak-1.0.0 (1)</summary>

lru-cache 11.5.3

</details>

<details><summary>CC-BY-4.0 (1)</summary>

caniuse-lite 1.0.30001823

</details>

<details><summary>CC0-1.0 (1)</summary>

@speed-highlight/core 1.2.24

</details>

## Added in stage O3 (2026-12-10)

Four direct Rust dependencies for citations and export. Their licenses were read from `cargo metadata` on the lock file.

| Crate (pinned) | License | Why | Maintenance on 2026-12-10 |
|---|---|---|---|
| `hayagriva` 0.10.1 (features: `csl-json` only) | MIT OR Apache-2.0 | Formats citations and bibliographies from CSL styles | Maintained by the Typst project |
| `citationberg` 0.7.0 | MIT OR Apache-2.0 | Reads CSL style and locale files; `hayagriva`'s own parser, named directly to read titles and style classes | Maintained by the Typst project |
| `krilla` 0.7.0 (features: `raster-images`, `simple-text`) | MIT OR Apache-2.0 | Writes the PDF export, with embedded and subsetted fonts | Maintained by the author of `hayro`, used by Typst |
| `rustybuzz` 0.20.1 | MIT | Measures text so the PDF export can break lines; the version `krilla` already depends on | In maintenance only: the HarfBuzz project has moved its Rust work to `harfrust`. Replace it when `krilla` does |
| `unicode-normalization` 0.1.26 | MIT OR Apache-2.0 | Joins a LaTeX accent and its letter into one character when a `.bib` file is read; already in the lock file as a dependency of other crates | Maintained by the unicode-rs organisation |

They bring 43 further crates, all under MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, 0BSD, CC0-1.0 or Unicode-3.0 (the ICU collation data). One of them, `serde_yaml` 0.9.34, is marked deprecated by its author; it comes through `hayagriva` and reads no file of ours.

The existing `image` crate gained its `webp` feature, to turn WebP pictures into PNG for the Word export. It uses `image-webp` (MIT OR Apache-2.0), which `krilla` already brings.

Bundled files that are not code, new in this stage: the CSL styles and locales (flag 18) and the TrueType files of Source Serif 4 and JetBrains Mono for the PDF export (`src-tauri/resources/fonts/`, OFL-1.1, license texts beside them, unmodified).

## Added in stage O4 (2026-12-10)

One direct Rust dependency, so that file and folder dialogs are opened by Rust and the page can only name paths the person picked. Licenses were read from `cargo metadata` on the lock file.

| Crate (pinned) | License | Why | Maintenance on 2026-12-10 |
|---|---|---|---|
| `tauri-plugin-dialog` =2.8.4 | MIT OR Apache-2.0 | The system file and folder dialogs | Maintained by the Tauri team |

It brings two further crates: `tauri-plugin-fs` 2.7.1 (MIT OR Apache-2.0; its commands are granted to nothing) and `rfd` 0.17.2 (MIT).

Two existing crates gained a feature: `rusqlite` `limits` (caps on a database somebody else made) and `uuid` `v4` (the browser pairing code). `serde` and `serde_json` moved up to 1.0.230 and 1.0.157; their licenses are unchanged.
