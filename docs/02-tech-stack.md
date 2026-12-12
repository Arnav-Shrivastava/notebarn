# 02 — Tech Stack and Architecture

Status: decided direction. Phase 1 spikes completed with zero blockers; decisions documented in ADRs 0001–0010 under `docs/decisions/` and summarized in `docs/spikes/SUMMARY.md`. Versions are pinned at install time (use the latest stable; commit lockfiles).

> **Scope since 2026-12-09 (`docs/adr/0010-open-source.md`):** Notebarn is open source and nothing is paid. There are no accounts, and Notebarn runs no server for the app; only a static website remains. AI is bring-your-own-key. Signing and the update check are served from GitHub Releases (stage O7). The hosted backend that earlier versions of this document described was removed in stage O1; its code is recoverable from the tag `archive/hosted-api` and its old text is in `docs/archive/`.

**Not planned:** online sync, the Durable Object sync hub, Yjs sync rooms, blob sync, server-side version history, real-time collaboration, teams, publish to web, a public API or MCP server, SSO, and end-to-end encrypted workspaces (ADR 0009, ADR 0010). Where this document still describes one of these, it is marked "not planned" and kept only as design history.

## Architecture in one picture

```
┌──────────────────────── Desktop app (macOS, Windows) ────────────────────────┐
│  Webview UI: React 19 + TS + Vite + Tailwind + Radix                         │
│    ├─ Editor (Tiptap/ProseMirror + Yjs)   ├─ Canvas   ├─ PDF (pdf.js)        │
│    └─ IPC (typed)                                                            │
│  Rust core (Tauri v2): SQLite (WAL, FTS5, sqlite-vec) · file store · jobs ·  │
│    PDF text/OCR · embeddings (ONNX) · LlmProvider (own key) ·                │
│    update check (opt-in)                                                     │
└───────────────┬──────────────────────────────────────────────────────────────┘
                │ HTTPS, direct, only when the person starts it:
                │ own-key AI (OpenAI) and lookups (Crossref, OpenAlex, ...)
        ┌───────▼───────────────────────────────┐
        │ OpenAI, Crossref, OpenAlex, PubMed,   │
        │ arXiv, Semantic Scholar, Unpaywall    │
        └───────────────────────────────────────┘
Static website (landing page, docs, downloads) on Cloudflare Pages.
The app makes no request to any Notebarn server. The library never leaves
the computer. `apps/desktop/src-tauri/tests/network_capture_tests.rs` fails
if the source adds a request to anywhere else.
```

## Desktop app

| Layer | Choice | Notes |
|---|---|---|
| Shell | **Tauri v2** (ADR 0002) | Small native installers (~15–25 MB). System webviews validated in Phase 1 spikes (WebView2 on Windows: 113 fps canvas, 89.5 ms PDF open). **Electron fallback rejected** (not needed). |
| UI | **React 19 + TypeScript (strict) + Vite** | Same code can power a web version later. |
| Styling | **Tailwind CSS + Radix UI primitives**, Lucide icons, self-hosted Inter | Notion-style tokens in `docs/03-design-system.md`. |
| State | Zustand (or Jotai), TanStack Query | Keep local UI state simple; the database is the source of truth. |
| Editor | **Tiptap (ProseMirror)** with custom block nodes; Yjs binding | KaTeX (math), Shiki (code), Mermaid (diagrams). |
| Tables/virtualization | TanStack Table + TanStack Virtual; dnd-kit | Database views, boards, long lists. |
| Canvas | **Custom Transform Viewport + Spatial Index + 2D Canvas Connectors** (ADR 0003) | `rbush` 2D R-tree spatial index + CSS 3D transforms + HTML5 2D canvas connectors. Delivers 113 fps with 5,000 rich cards, 30.7 MB heap, and capped DOM nodes (394 elements). **`tldraw` rejected** (commercial licensing + phone-home telemetry violation); **`xyflow` rejected as core canvas** (140.7 MB heap bloat). |
| PDF | **pdf.js** (`pdfjs-dist`) (ADR 0004); **PDFium** (Rust) for background extraction | Highlight storage uses normalized $[0, 1]$ coordinate rects + W3C TextQuote anchors (prefix/suffix context). 100% anchor accuracy across 50 selections; 300-page monograph opens in 89.5 ms. |
| OCR | Tesseract in the Rust core | Background job queue. |
| Local DB | **SQLite via rusqlite**, WAL mode, **FTS5**, **sqlite-vec** (ADR 0005) | Rust owns the DB; UI talks over typed IPC. Schema v1 with core indexed columns and `extra_fields` JSON preserves 100% of metadata with 0 loss (1,278 items/sec import). SQLCipher / encrypted workspaces: **not planned**. |
| Embeddings | `BAAI/bge-small-en-v1.5` (MIT, 384 dimensions) run in Rust with `tract-onnx` and `tokenizers`; bundled in the installer, fetched at build time at a pinned revision and SHA-256 | Search by meaning, free, offline, no account. The installed app never downloads it. Vectors live in `<library>/index/embeddings.sqlite` (`sqlite-vec`), loaded into that file's connection only. See `docs/ai.md`. |
| Search | `SearchProvider` trait; `SqliteFtsSearchProvider` (FTS5, BM25) and `HybridSearchProvider` (FTS5 plus vector nearest neighbours, merged by reciprocal rank fusion, k = 60) | `search_unified` uses the hybrid provider and returns exactly the keyword results when the model is missing. Each result says whether it matched by words, meaning or both. |
| Background jobs | One worker thread over the `background_job` table (extract text, thumbnails, OCR, embed) | Low priority, a speed limit, a "Pause background work" setting, cancel between pages. Heavy work runs outside the database writer lock. |
| Citations | **hayagriva** (Rust) reading CSL style files from the CSL style repository (stage O3; citeproc-js is licensed CPAL-1.0 or AGPL-1.0, which cannot ship in a GPL-3.0 app, and citeproc-rs is not published). 22 styles and 7 languages are bundled, and people can add their own (`docs/writing.md`) | Metadata via Crossref, OpenAlex, PubMed, Unpaywall, arXiv and doi.org. Every host is listed in `src/net_hosts.rs` and in Settings, Online lookups; the contact email is empty by default and is sent only to Crossref, PubMed and Unpaywall, never as a shared Notebarn address (`docs/integrity.md`). Semantic Scholar is not used: its API licence does not allow use in a commercial product (tracker F-26, 2026-11-30). |
| LaTeX | **Tectonic as Sidecar CLI** (ADR 0006) | Standalone child process supervisor with pre-packaged offline package bundle (12.2 MB zip / 46.9 MB uncompressed in app data). Compiles plain articles in 954 ms and multi-chapter theses in 1,442 ms offline. Templates default to `natbib` or `backend=bibtex`. Invoked with `--untrusted`, `--only-cached`, and 30s timeout. Library crate and Biber rejected. |
| Doc export | Rust, in the app (`src-tauri/src/manuscript/`): DOCX written as OOXML with `zip`, PDF with `krilla` and `rustybuzz`, Markdown | One document model feeds all three, so citations and numbering agree. The `docx` npm library and a Pandoc sidecar, planned earlier, are not needed. |
| Browser connector | WebExtension (Manifest V3), Safari wrapper | Talks to the app via a token-protected local channel. |
| Office add-ins | Office.js (Word), Google Workspace add-on | Hardest integrations, and **a spike, not a decision** (S6, Phase 8). With no cloud library, an add-in has to reach the desktop app on the user's own computer through a **local bridge** (a local HTTPS endpoint served by the desktop app). Word add-ins need HTTPS and browsers restrict requests to localhost, so S6 tests Word for Windows, Mac and web and Google Docs from a normal browser, and records what the user must install and approve plus marketplace review lead times. Ships in v1.0 only if S6 passes and reviews do not block the launch. |
| Native plugins | `tauri-plugin-global-shortcut` and `tauri-plugin-notification` (Phase 3), plus window-state, deep-link and single-instance | Quick Capture opens from a global shortcut (Ctrl/Cmd+Shift+Space); task reminders are system notifications. Both run entirely on the computer; no network. The notification plugin needs permission from the operating system. A second hidden window (`quick-capture`) is created at start-up so the shortcut is instant; it loads the same bundle with `?window=quick-capture` and only the small capture screen. |
| Updates | Tauri updater plugin, checking an update key; a static manifest and the binaries on GitHub Releases | The installers are not code-signed (`docs/adr/0011-unsigned-releases.md`). Off until the user turns it on. Windows installs in place; macOS and the portable zip link to the release page (`docs/updater-design.md`). |
| Types across Rust/TS | Generate TS types from Rust (ts-rs or specta) | Single source of truth for IPC types. |

## Website

There is no backend. The only thing Notebarn hosts is the static website (`apps/landing`: landing page, privacy page, docs and downloads) on Cloudflare Pages. The earlier design had Workers, a database, object storage, queues, email and payments for accounts and paid AI. None of it exists now (stage O1, `docs/removal-inventory.md`). Releases are plain files on GitHub Releases.

## AI plumbing

AI is optional and bring-your-own-key. With no key saved, AI is off and the rest of the app is unchanged. Local embeddings and local semantic search are not AI for these rules: they are always available and never leave the computer. The details are in `docs/ai.md`.

- **Provider and interface:** **OpenAI** is the AI provider, behind an `LlmProvider` interface (chat and structured output) so the provider or model can change without touching features.
- **The person's own key:** it is stored in the OS keychain, and the Rust core calls OpenAI directly with it. No Notebarn server is involved, which the network audit test checks.
- **Consent and control:** every AI action shows a "what will be sent" preview first (with a per-workspace "don't ask again"), there is a per-workspace AI switch, and a per-document "no AI" flag blocks any AI access to that content.
- **Grounding:** every answer carries source references (item id + page). If sources don't support an answer, the model says so. Retrieved text is treated as data (prompt-injection defences).
- **Cost safety:** per-feature maximum output tokens, low reasoning effort, at most two requests in flight and a hard cap on the steps of every agent run. The person sets a spending limit in their own OpenAI dashboard.

## Data model principles

- IDs: UUIDv7 (time-sortable). Every row has `workspace_id`, `created_at`, `updated_at`, `deleted_at` (tombstone), and a hybrid logical clock `hlc`. **These sync-ready columns stay on every table even though sync is not planned**: they cost nothing, give soft delete and ordering for free, and keep the door open (an addition, not a rewrite). Do not remove them, and add them to every new table.
- **Hybrid Logical Clock (HLC), design from Spike S5, not built as a sync feature:** Fixed-width, zero-padded hex strings (`TTTTTTTTTTTT:CCCC:NODEID`). Enables standard SQLite `<` and `>` string comparisons and `ORDER BY` indexing in native C with zero custom extension overhead.
- **Rich text and canvas content:** Yjs documents; updates persisted as binary blobs in SQLite (`doc_binary`).
- **Relational data** (references, properties, relations): the S5 design was field-level last-write-wins (LWW) via a dedicated `field_hlc` table. **Not built; not planned** (sync was removed, ADR 0009). Simpler, faster, and more predictable than full relational CRDTs. Preserves orthogonal edits across devices.
- **Zero field loss for external imports:** Schema v1 maintains core indexed columns (`title`, `doi`, `abstract`, `publication_title`, `date`, `citation_key`, `url`) combined with `extra_fields JSON` to store 100% of specialized academic attributes without schema churn.
- **Hierarchical ordering:** Fractional indexing strings with deterministic `(position ASC, id ASC)` tie-breaking for sidebar and database siblings.
- **Files:** Content-addressed blobs in a local file store (SHA-256). They stay on the computer; blob sync is not planned.
- **Search:** FTS5 virtual tables with synchronous triggers for metadata, PDF text, highlights, and notes. Vectors in `sqlite-vec`.

Core entities: `workspace`, `page`, `block` (inside Yjs), `database`, `property`, `row`, `view`, `reference` (item), `creator`, `collection`, `tag`, `attachment`, `annotation` (highlight/note/area), `link` (backlinks/relations), `canvas`, `canvas_item`, `reference_verification` and `integrity_dismissal` (results of the integrity checks and the flags a person dismissed), `blob`. (`sync_op` and `field_hlc` belonged to the removed sync design and are not planned.)

## Sync design (ADR 0007): not planned

**Status: not planned (ADR 0009, ADR 0010).** There is no online sync, no Durable Object hub, no Yjs sync rooms and no blob sync. This section is kept as design history, because Spike S5 proved the algorithms (fixed-width HLC timestamps, field-level last-writer-wins, causal tombstone arbitration, out-of-order repair, idempotent operations) with 100% convergence across 16,000 property-tested operations and 27 network drops. If sync is ever reconsidered, start from `docs/decisions/0007-hybrid-offline-sync.md` and the archived work on tag `archive/phase-5-stage-c`, and read the clock and write-granularity findings in `docs/phase-4-retro.md` first. Nothing in the product may depend on this design.

## Security

- Encryption in transit (TLS) for every request the app makes. Notebarn holds no user data on any server. End-to-end encrypted workspaces are not planned.
- The person's OpenAI key lives in the OS keychain, goes only to OpenAI and is never logged.
- Secrets only in the OS keychain or an ignored `.env` file, never in the repository. `.env.example` documents every variable.
- Dependency review on every added package. Renovate/Dependabot for updates.
- Published checksums and build attestations for every release; an update is checked against the project's update key before it is installed.

## Repository layout (pnpm workspace)

```
notebarn/
├─ AGENTS.md
├─ .agents/workflows/
├─ docs/  prompts/
├─ apps/
│  ├─ landing/        static landing page (Phase 0)
│  ├─ desktop/        Tauri app (src-tauri = Rust core; src = React UI)
│  ├─ extension/      browser connector (MV3)
│  ├─ word-addin/     Office.js add-in (only if spike S6 passes)
│  └─ gdocs-addon/    Google Workspace add-on (only if spike S6 passes)
└─ packages/
   ├─ ui/             design system (tokens, components)
   ├─ core/           shared types, schema, validation
   └─ citations/      CSL formatting, identifier parsing
```

## Conventions

- Package manager: pnpm, which also runs the tasks across packages (`pnpm -r`). Node: current LTS. Rust: stable.
- Lint/format: **Biome** (ADR 0001). Rust: `cargo fmt`, `cargo clippy -D warnings`.
- Tests: Vitest (unit), Playwright (web/UI), Rust `cargo test` (+ property tests for sync/merge), WebDriver for Tauri E2E.
- Commits: Conventional Commits, enforced with commitlint + husky.
- Env: `.env.example` committed; real `.env` / `.dev.vars` ignored.
- Testing against a throwaway library: set `NOTEBARN_DATA_DIR` to an empty folder before starting the desktop app, so it never opens or migrates a real library.
- i18n-ready: no hard-coded user-facing strings in components after Phase 1 (use a message catalog).
- Performance budgets: cold start under 2 s on a mid-range laptop; typing latency under 16 ms in a 10,000-word page; canvas 60 fps at 5,000 cards (virtualized); opening a 300-page PDF under 1 s.

## CI/CD

- GitHub Actions: lint, typecheck, test on every PR; Tauri build matrix (macOS, Windows) producing installers that are not code-signed; release workflow from a version tag (`docs/releasing.md`).
- Cloudflare Pages Git integration for `apps/landing`, the static website.

## Costs to plan for

- No code-signing certificates (`docs/adr/0011-unsigned-releases.md`). The update key is free and kept by the maintainer.
- Domain(s), legal, and trademark filing.
- Nothing else: there is no server to run and no AI to pay for. People pay OpenAI directly if they choose to use their own key.

## Known risks (status after Phase 1 spikes)

1. **Canvas with 5,000 rich cards on desktop webviews:** **RETIRED / DE-RISKED** in Spike S1. Custom virtualized viewport achieved 113 fps with 30.7 MB heap on WebView2.
2. **Offline merge of two devices editing same note/reference:** **RETIRED / DE-RISKED** in Spike S5. Hybrid HLC field LWW + Yjs CRDT achieved 100% convergence across 16,000 property-tested ops.
3. **Importing real Zotero library with attachments/annotations:** **RETIRED / DE-RISKED** in Spike S3. Ingested 3,000-item library in 2.35 s with 100% fidelity and 0 loss.
4. **Word and Google Docs add-ins talking to a local app (HTTPS/localhost restrictions):** Open risk for Phase 8, tested by spike S6 (local bridge). With no cloud library there is no cloud fallback, so a no-go means the add-ins move to v1.1 or are dropped.
5. **Tectonic compiling a real thesis template fully offline:** **RETIRED / DE-RISKED** in Spike S4. Sidecar with 12.2 MB offline bundle compiled multi-chapter thesis with BibTeX in 1.44 s.
6. **Citation-support checks reliability:** Open risk for Phase 7. Ship as flags, never verdicts.

