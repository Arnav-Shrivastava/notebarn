# Spike S4: Tectonic Embedded Offline LaTeX Engine

Prototype and benchmark test suite for evaluating Tectonic as an offline embedded LaTeX engine for NoteBarn.

> **Note**: This directory contains throwaway research code and experimental fixtures. None of this code is shipped to production.

## Directory Structure

- `bin/`: Platform-specific Tectonic standalone binary (downloaded via `pnpm setup`).
- `fixtures/`:
  - `plain-article/`: Workload (a) standard academic paper (`article.tex`).
  - `thesis-template/`: Workload (b) multi-chapter academic thesis (`thesis.tex`, `thesis.bib`, `chapters/*.tex`).
  - `tikz-pgfplots/`: Workload (c) vector state diagrams and parametric plots (`tikz_plots.tex`).
  - `errors/`: Error quality test cases (missing packages, syntax errors, missing citations).
- `output/`: Compiled PDF outputs and benchmark intermediate artifacts.
- `run-benchmark.mjs`: Automated timing, convergence, and cache profiler.
- `generate-screenshots.mjs`: Headless Playwright script that renders compiled PDFs via PDF.js to capture high-resolution visual evidence in `docs/screenshots/spikes/tectonic/`.
- `setup-bin.mjs`: Multiplatform binary fetcher for Windows and macOS.

## Reproduction Steps

```bash
# 1. Install dependencies in root
pnpm install

# 2. Run Tectonic setup and full benchmark suite
cd spikes/tectonic
node setup-bin.mjs
node run-benchmark.mjs

# 3. Generate visual screenshots
node generate-screenshots.mjs
```
