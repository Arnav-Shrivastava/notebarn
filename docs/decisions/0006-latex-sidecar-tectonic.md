# 0006 — Offline LaTeX Compilation: Tectonic Sidecar Process Architecture

## Decision

We adopt **Tectonic as an isolated standalone sidecar CLI process** bundled with a **Pre-Packaged Offline Asset Bundle ($12.2\text{ MB}$ compressed)** and enforce **Embedded BibTeX (`natbib` / `biblatex` with `backend=bibtex`)** as NoteBarn's default LaTeX compilation engine. We reject compiling Tectonic directly as a Rust library crate.

## Context & Rationale

In Spike S4, we evaluated whether an embedded LaTeX engine could compile complex academic articles and multi-chapter theses offline without requiring users to install a $> 5\text{ GB}$ TeX Live distribution.

1. **Sidecar Process vs Library Crate**:
   - *Crash Isolation*: XeTeX macro expansion can segfault or panic on malformed TeX source. A sidecar process confines crashes to a child process boundary without terminating NoteBarn.
   - *Timeout Cancellation*: Runaway macros or infinite loops are terminated cleanly via `TerminateProcess` / `SIGKILL` by the sidecar supervisor after 30 seconds.
   - *Compilation Concurrency*: Tectonic's Web2C static state forces crate usage behind a global mutex (`static LOCK: Mutex<()>`), preventing concurrent document compilation. Sidecar processes run independently.
   - *CI Velocity & Binary Size*: Compiling C/C++ dependencies (FreeType2, HarfBuzz, ICU, Web2C) adds 10–15 minutes to every CI build and balloons the desktop executable to $> 65\text{ MB}$. The sidecar binary is downloaded pre-built and invoked on demand.
2. **Offline Package Bundle**: Stock Tectonic streams missing packages on demand over HTTP, failing immediately in offline environments. Bundling a pre-packaged zip archive ($12.23\text{ MB}$ compressed / $46.96\text{ MB}$ uncompressed) covering standard academic needs (AMS math, booktabs, geometry, natbib, TikZ, fonts) and unpacking it into `<AppData>/NoteBarn/latex-cache` enables 100% offline compilation with `--only-cached`.
3. **BibTeX vs Biber**: Tectonic embeds a pure Rust/C implementation of BibTeX (`tectonic_bibtex`), resolving multi-chapter citations cleanly in multi-pass builds. In contrast, Biber requires an external Perl interpreter and triggers version mismatch errors against TeX Live packages. NoteBarn templates mandate `natbib` or `backend=bibtex`.
4. **Compile Latency**: Plain articles compile warm in **$954\text{ ms}$**; an 11-page multi-chapter thesis template with TOC, LOT, LOF, and 6 citations compiles in **$1,442\text{ ms}$** ($< 1.5\text{ s}$).
