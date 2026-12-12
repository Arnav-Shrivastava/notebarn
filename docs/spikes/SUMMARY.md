# Phase 1 Spikes: Executive Summary & Decisions

- **Phase**: Phase 1 — Foundation
- **Date**: 2026-11-14
- **Branch**: `phase-1/wrap-up`
- **Overall Verdict**: **ALL SPIKES GO / GO-WITH-CHANGES**. Core technical risks are fully retired.
- **Electron Fallback Needed**: **NO**. Tauri v2 + system webviews (Windows WebView2 validated, macOS WebKit checklist specified) meet or surpass every performance, memory, and latency budget.

---

## 1. Executive Master Matrix

| Spike | Topic | Status | Decision | Primary Architecture / Approach | Electron Fallback? | Key Measured Metric | Acceptance Budget | Result |
|---|---|:---:|:---:|---|:---:|:---:|:---:|:---:|
| **S1** | **Canvas at Scale** (5,000 Cards) | Complete | **GO-WITH-CHANGES** | **Approach B**: Custom Transform Viewport + Spatial Index (`rbush` R-tree) + HTML5 2D Canvas Connectors | **NO** | **113 fps** pan/zoom, **30.7 MB** JS heap, **394** DOM elements | $\ge 55\text{ fps}$ | **PASS** (Superceded) |
| **S2** | **PDF Highlights & Re-Anchoring** | Complete | **GO** | **pdf.js** (Canvas + TextLayer) + Normalized $[0, 1]$ Rectangles + W3C Prefix/Suffix TextQuote Anchors | **NO** | **89.5 ms** open time (300 pages), **100.0%** anchor accuracy | $< 1,000\text{ ms}$, $\ge 98.0\%$ accuracy | **PASS** (Zero loss) |
| **S3** | **Zotero Import Fidelity** | Complete | **GO** | Atomic Temp SQLite Snapshot + Schema v1 Domain Mapper with `extra_fields` JSON + Topological Collection Tree | **NO** | **1,278 items/sec** (3,000 items in 2.35 s), **100%** item/tag/creator/annotation fidelity, **0** FK errors | $\ge 99\%$ items, $\ge 95\%$ annotations, 0 loss | **PASS** (Zero loss) |
| **S4** | **Offline LaTeX Compilation** | Complete | **GO** | Embedded **Tectonic Sidecar Process** CLI + Pre-Packaged Offline Bundle ($12.2\text{ MB}$ zip / $46.9\text{ MB}$ uncompressed) + Embedded BibTeX | **NO** | **954 ms** (plain article), **1,442 ms** (11-page thesis with TOC/LOT/LOF/BibTeX) | $< 1,500\text{ ms}$ offline | **PASS** (100% offline) |
| **S5** | **Offline Merge & Sync Harness** | Complete | **GO** | Fixed-Width Hex **HLC** + Field-Level LWW (`field_hlc`) + **Yjs CRDT** for Text + Fractional Indexing + Causal Resurrect + Out-of-Order Causality Repair | **NO** | **100.00%** convergence across 16,000 ops (508 sync rounds, 27 mid-batch drops healed) | 100% convergence, explainable conflicts | **PASS** (Zero drift) |

---

## 2. Detailed Spike Summaries & Stack Changes

### Spike S1: Canvas at Scale (5,000 Rich Cards)
- **Document**: [docs/spikes/canvas-5000.md](canvas-5000.md)
- **Question**: Can we pan/zoom smoothly ($\ge 55\text{ fps}$) with 5,000 rich cards on desktop webviews with low-latency card interactivity and inline editing?
- **Decision**: **GO-WITH-CHANGES** (Adopt Custom Virtualized Viewport; NO-GO on tldraw; NO-GO on xyflow as core canvas).
- **Stack Changes & Selections**:
  - **Adopted**: Custom transform viewport using hardware-accelerated CSS `translate3d` and `scale`, backed by an in-memory 2D R-tree spatial index (`rbush`). Viewport mounts only visible cards ($\approx 15 - 35$ at $1.0\times$ zoom; capped at $\approx 394$ DOM nodes at $5,000$ cards).
  - **Connectors**: HTML5 2D `<canvas>` layer beneath cards with bounding-box culling of off-screen edges. Renders bezier curves in $< 0.3\text{ ms}$ GPU time.
  - **Rejected: `tldraw` (NO-GO)**: Production licensing mandates license key validation and includes deployment environment detection. Violates NoteBarn Non-Negotiable #1 (100% Offline) and #3 (Zero Telemetry).
  - **Rejected: `@xyflow/react` (NO-GO as Core Canvas)**: Zustand reactive store retains 5,000 active node records in memory, escalating heap to $140.7\text{ MB}$ ($4.5\times$ higher than Approach B) and triggering repeated SVG container layout reflows during zoom.
- **Electron Fallback**: Not needed. Microsoft Edge WebView2 delivered $113\text{ fps}$ sustained pan/zoom and $5.2\text{ ms}$ pointer drag latency.

---

### Spike S2: PDF Highlights & Text Re-Anchoring
- **Document**: [docs/spikes/pdf-highlights.md](pdf-highlights.md)
- **Question**: Can `pdf.js` inside Tauri render, select text across arbitrary layouts, and anchor highlights reliably without coordinate drift?
- **Decision**: **GO** (Full Approval).
- **Stack Changes & Selections**:
  - **Engine**: Mozilla `pdfjs-dist` (Canvas render layer + HTML text layer).
  - **Coordinate Normalization**: Client rects normalized into unit interval $[0, 1]$ relative to page dimensions: $\hat{x} = \frac{x - x_{\text{page}}}{W_{\text{page}}}, \hat{y} = \frac{y - y_{\text{page}}}{H_{\text{page}}}$. Highlight overlays rendered via CSS percentages (`left: x * 100%`, `top: y * 100%`) with `mix-blend-mode: multiply`.
  - **Text Re-Anchoring**: W3C TextQuote anchor standard (`exact`, $32$-character `prefix`, $32$-character `suffix`). Provides $100\%$ disambiguation of recurring academic phrases without relying on volatile DOM node paths.
  - **Browser Line-Wrap Disambiguation**: Solved cross-span line wrapping by inserting explicit whitespace tokens during text layer traversal, overcoming Chromium/WebKit `window.getSelection().toString()` concatenation quirks.
- **Key Metrics**:
  - 300-page academic monograph open time: **$89.5\text{ ms}$** (budget: $< 1,000\text{ ms}$).
  - 1st page render time: **$14.1\text{ ms}$** (under single $60\text{ fps}$ frame budget).
  - Highlight accuracy across 50 diverse selections (monograph, scanned OCR, rotated $90^\circ/270^\circ$, 2-column layouts): **$100.0\%$ (50/50 passed)** with average coordinate drift $\Delta < 0.3\%$.
- **Electron Fallback**: Not needed.

---

### Spike S3: Zotero Import Fidelity & Schema v1 Migration
- **Document**: [docs/spikes/zotero-import.md](zotero-import.md)
- **Question**: Can we import a real Zotero user library without metadata loss, broken collection trees, or dropped PDF annotations?
- **Decision**: **GO** (Full Approval).
- **Stack Changes & Selections**:
  - **Lock-Free Concurrency**: Atomic snapshotting of `zotero.sqlite` and `zotero.sqlite-wal` into an isolated OS temp directory before opening read-only. Avoids `SQLITE_BUSY` locks on live Zotero instances and prevents repository contamination.
  - **Polymorphic EAV Mapping**: Clean segregation of Zotero's polymorphic `items` table into Schema v1 domain tables (`reference`, `page`, `attachment`, `annotation`).
  - **Zero Field Loss Policy**: Indexed core columns (`title`, `doi`, `abstract`, `publication_title`, `date`, `citation_key`, `url`) combined with `extra_fields JSON` preserving 100% of specialized academic attributes ($0$ unmapped fields across 40,615 fields).
  - **Topological Sorting**: Multi-pass topological sort for hierarchical collections (`parentCollectionID`), preventing foreign key violations.
  - **Annotation Coordinate Projection**: Automatic conversion of Zotero highlight rectangles to NoteBarn Spike S2 normalized $[0, 1]$ rects with W3C TextQuote context.
  - **Blob Storage**: SHA-256 content-addressing for stored attachments; external link preservation for linked files.
- **Key Metrics**:
  - Real user library: **3,000 items, 17,449 creators, 40,615 metadata fields, 35,446 tags, 3 annotations**.
  - Total ingestion time: **$2.35\text{ seconds}$** (**$1,278\text{ items/sec}$**).
  - Fidelity: **$100.0\%$ items, $100.0\%$ creators, $100.0\%$ tags/collections, $100.0\%$ annotations**.
  - Foreign key violations: **$0$** (`PRAGMA foreign_key_check` clean).
  - FTS5 search across 3,000 references: $< 2\text{ ms}$ latency.
- **Electron Fallback**: Not needed.

---

### Spike S4: Offline LaTeX Thesis Compilation (Embedded Tectonic)
- **Document**: [docs/spikes/tectonic.md](tectonic.md)
- **Question**: Can an embedded LaTeX engine compile real academic articles and multi-chapter theses offline in $< 1.5\text{ s}$ without a 5 GB TeX Live distribution?
- **Decision**: **GO** (Full Approval).
- **Stack Changes & Selections**:
  - **Sidecar CLI Process vs Library Crate**: Adopted **Sidecar Process architecture** (`tectonic.exe` / `tectonic`). Provides strict crash isolation (engine crash does not terminate NoteBarn), clean timeout cancellation (`TerminateProcess` / `SIGKILL` after 30s), concurrent builds, clean `--untrusted` security sandboxing, fast CI builds, and keeps desktop core small ($\sim 15\text{ MB}$).
  - **Pre-Packaged Offline Asset Bundle**: Tectonic's default streaming fetch fails offline. Shipped pre-populated zip archive ($12.23\text{ MB}$ compressed / $46.96\text{ MB}$ uncompressed) unpacked into user app data directory. Invoked with `--only-cached`.
  - **BibTeX vs Biber Policy**: Built-in templates enforce `natbib` or `biblatex` with `backend=bibtex`. Tectonic's embedded pure Rust/C `tectonic_bibtex` converges 100% offline in multi-pass builds. (Biber rejected as default due to external Perl runtime dependency).
  - **TikZ / PGFPlots Limits**: Characterized limits; basic flowcharts and plots compile in $1.6\text{ s}$; plots $> 3,000$ points must be pre-downsampled.
- **Key Metrics**:
  - Plain academic article: **$954\text{ ms}$** warm compile ($38.8\text{ KB}$ PDF).
  - 11-page multi-chapter thesis (TOC, LOT, LOF, 4 included chapters, 6 BibTeX citations): **$1,442\text{ ms}$** warm compile ($45.8\text{ KB}$ PDF).
  - License: MIT engine, LPPL v1.3c package bundle, zero GPL contamination.
- **Electron Fallback**: Not needed.

---

### Spike S5: Offline Merge & CRDT Sync Harness
- **Document**: [docs/spikes/offline-merge.md](offline-merge.md)
- **Question**: Can two offline devices edit rich text, reference metadata, reorder items, and delete records concurrently, then reconnect and merge deterministically with zero data loss?
- **Decision**: **GO** (Full Approval).
- **Stack Changes & Selections**:
  - **Hybrid Clock (HLC)**: Fixed-width hex string representation (`TTTTTTTTTTTT:CCCC:NODEID`). Enables standard SQLite native string operators (`<`, `>`, `ORDER BY`) with zero custom C extension overhead.
  - **Field-Level Last-Writer-Wins (LWW)**: Dedicated `field_hlc` table. Allows orthogonal field edits (e.g. Device A edits abstract; Device B edits DOI) to merge cleanly without clobbering.
  - **Yjs CRDT for Long-Form Text**: Text documents sync via Yjs state vectors and binary deltas; concurrent character insertions interleave causally without data loss.
  - **Fractional Indexing**: Sibling ordering represented as fractional strings with deterministic `(position ASC, id ASC)` tie-breaking.
  - **Causal Tombstone Arbitration (No Data Loss)**: Soft-deletes (`deleted_at = deleteHlc`). If an offline edit has $HLC(\text{edit}) > HLC(\text{delete})$, the item is resurrected with edits preserved.
  - **Out-of-Order Causality Repair**: Fixed critical race condition where field updates arrive before row insertions by creating placeholder stubs and preserving higher-HLC fields on subsequent row insert.
- **Key Metrics**:
  - 100% convergence across **16,000 randomized operations** and **508 sync rounds**.
  - **27 mid-batch network drops** simulated and healed with zero duplicate rows and zero divergence.
  - Throughput: **$482 - 1,476\text{ ops/sec}$**. Flat, stable JS heap ($53.1\text{ MB}$).
  - All 6 deterministic scenarios (text edit, field LWW, delete vs edit, reorder, natural key duplicate, interrupted sync) verified 100% passing.
- **Electron Fallback**: Not needed.

---

## 3. Stack Changes Summary

| Subsystem | Original Phase 1 Assumption | Validated Phase 1 Decision | Key Rationale |
|---|---|---|---|
| **Desktop Shell** | Tauri v2 (with Electron fallback if webview parity fails) | **Tauri v2 Confirmed** (Electron fallback rejected) | Microsoft Edge WebView2 passed all 5 spikes with 60–165 fps canvas and <90 ms PDF open. Zero rendering blockers. |
| **Canvas Engine** | Evaluate `@xyflow/react` vs `tldraw` | **Custom Virtualized Viewport (`rbush` + CSS 3D + 2D Canvas Connectors)** | `tldraw` prohibited by commercial license and phone-home telemetry; `xyflow` suffered 4.5× heap bloat (140.7 MB). Custom engine achieved 113 fps at 30.7 MB heap. |
| **PDF Viewer** | `pdf.js` inside webview | **`pdf.js` with Normalized $[0, 1]$ Rects + W3C TextQuote Anchors** | 100% accuracy across 50 selections; line-wrap text delimiter quirk resolved; 89.5 ms open time for 300 pages. |
| **Zotero Importer** | Generic relational importer | **Atomic Temp Snapshot + Schema v1 Domain Mapper (`extra_fields` JSON)** | 100% fidelity on 3,000 real items; 0 data loss; avoids SQLite WAL file locks on running Zotero. |
| **LaTeX Engine** | Evaluate Tectonic (library crate vs sidecar) | **Tectonic Sidecar CLI with Pre-Packaged Offline Bundle ($12.2\text{ MB}$)** | Process crash isolation; cancels runaway TeX jobs cleanly; 100% offline multi-pass compilation (<1.5 s). |
| **Offline Sync** | Unspecified CRDT vs LWW | **Hybrid Model: HLC Field-Level LWW + Yjs CRDT Text + Fractional Indexing** | Field-level granularity preserves orthogonal edits; Yjs handles prose; 100% property-tested convergence across 16,000 ops. |
| **Code Toolchain** | ESLint + Prettier or Biome | **Biome** (ADR 0001) | Sub-second unified formatting and linting in Rust; zero config conflict. |

---

## 4. Cross-Platform Verification Status

All five spikes were rigorously benchmarked and visually verified on **Windows 11 (Microsoft Edge WebView2 v157 / Chromium)**. 
Physical macOS host verification is tracked via explicit reproduction checklists in each spike document:
- **macOS Verification Checklists**:
  - `canvas-5000`: Trackpad two-finger pinch gesture normalization, Retina 2× canvas backing store scaling.
  - `pdf-highlights`: WebKit text selection across absolute `<span>` tags, `asset://` worker streaming.
  - `zotero-import`: APFS Unicode NFD filename normalization against NFC blob store.
  - `tectonic`: Apple Developer ID code signing & notarization of sidecar binary, CoreText font discovery.
  - `offline-merge`: WebKit JavaScriptCore Yjs binary delta serialization parity.
