// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { execSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const isWindows = process.platform === 'win32';
const tectonicBin = path.resolve(__dirname, 'bin', isWindows ? 'tectonic.exe' : 'tectonic');
const fixturesDir = path.resolve(__dirname, 'fixtures');
const outputDir = path.resolve(__dirname, 'output');
const cacheDir = path.resolve(__dirname, 'cache_cumulative');

if (!fs.existsSync(tectonicBin)) {
  console.error(`Tectonic binary not found at ${tectonicBin}`);
  process.exit(1);
}

fs.mkdirSync(outputDir, { recursive: true });

function formatBytes(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
}

function runCompile(texFile, onlyCached = true) {
  const start = performance.now();
  const args = ['-o', outputDir];
  if (onlyCached) {
    args.push('--only-cached');
  }
  args.push(texFile);

  const res = spawnSync(tectonicBin, args, {
    env: { ...process.env, TECTONIC_CACHE_DIR: cacheDir },
    encoding: 'utf-8'
  });

  const duration = performance.now() - start;
  return {
    success: res.status === 0,
    durationMs: Math.round(duration),
    stdout: res.stdout,
    stderr: res.stderr,
    status: res.status
  };
}

async function main() {
  console.log('=====================================================');
  console.log('       NoteBarn Spike S4: Tectonic Benchmark');
  console.log('=====================================================');
  console.log(`OS: ${process.platform} (${process.arch})`);
  console.log(`Binary: ${tectonicBin} (${formatBytes(fs.statSync(tectonicBin).size)})`);
  console.log(`Cache: ${cacheDir}`);

  const workloads = [
    {
      id: 'article',
      name: '(a) Plain Article (amsmath, booktabs, hyperref)',
      file: path.join(fixturesDir, 'plain-article', 'article.tex'),
      outputPdf: path.join(outputDir, 'article.pdf')
    },
    {
      id: 'thesis',
      name: '(b) Multi-Chapter Thesis (4 chaps, TOC, BibTeX natbib)',
      file: path.join(fixturesDir, 'thesis-template', 'thesis.tex'),
      outputPdf: path.join(outputDir, 'thesis.pdf')
    },
    {
      id: 'tikz',
      name: '(c) TikZ & PGFPlots (State machine + math curves)',
      file: path.join(fixturesDir, 'tikz-pgfplots', 'tikz_plots.tex'),
      outputPdf: path.join(outputDir, 'tikz_plots.pdf')
    }
  ];

  const results = [];

  for (const w of workloads) {
    console.log(`\nEvaluating: ${w.name}`);
    const runs = [];
    for (let i = 1; i <= 3; i++) {
      const res = runCompile(w.file, true);
      if (!res.success) {
        console.error(`Run ${i} failed:`, res.stderr);
      }
      runs.push(res.durationMs);
      process.stdout.write(`  Run ${i}: ${res.durationMs} ms `);
    }
    const avg = Math.round(runs.reduce((a, b) => a + b, 0) / runs.length);
    const pdfSize = fs.existsSync(w.outputPdf) ? fs.statSync(w.outputPdf).size : 0;
    console.log(`\n  -> Avg Warm Offline: ${avg} ms | PDF Size: ${formatBytes(pdfSize)}`);

    results.push({
      workload: w.name,
      runs,
      avg,
      pdfSize: formatBytes(pdfSize)
    });
  }

  // Measure Bundle Size
  let cacheBytes = 0;
  function getDirSize(dir) {
    const files = fs.readdirSync(dir, { withFileTypes: true });
    for (const f of files) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) getDirSize(p);
      else if (f.isFile()) cacheBytes += fs.statSync(p).size;
    }
  }
  getDirSize(cacheDir);

  const zipPath = path.join(outputDir, 'bundle_prepopulated.zip');
  const zipBytes = fs.existsSync(zipPath) ? fs.statSync(zipPath).size : 0;

  console.log('\n=====================================================');
  console.log('              SUMMARY OF RESULTS');
  console.log('=====================================================');
  console.log(`Uncompressed Package Cache: ${formatBytes(cacheBytes)}`);
  console.log(`Compressed Package Archive: ${formatBytes(zipBytes)}`);
  console.log('\n| Workload | Run 1 (ms) | Run 2 (ms) | Run 3 (ms) | Average (ms) | PDF Size |');
  console.log('|---|---|---|---|---|---|');
  for (const r of results) {
    console.log(`| ${r.workload} | ${r.runs[0]} ms | ${r.runs[1]} ms | ${r.runs[2]} ms | **${r.avg} ms** | ${r.pdfSize} |`);
  }
  console.log('=====================================================');
}

main().catch(console.error);

