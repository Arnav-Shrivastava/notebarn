// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.join(__dirname, 'dist');

// Simple static HTTP server for built dist
const mimeTypes = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.mjs': 'application/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.pdf': 'application/pdf',
};

const server = http.createServer((req, res) => {
  let reqPath = req.url.split('?')[0];
  if (reqPath === '/' || !reqPath) reqPath = '/index.html';
  const filePath = path.join(distDir, reqPath);

  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': mimeTypes[ext] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  } else {
    // Fallback to index.html
    const indexPath = path.join(distDir, 'index.html');
    res.writeHead(200, { 'Content-Type': 'text/html' });
    fs.createReadStream(indexPath).pipe(res);
  }
});

const PORT = 5199;

async function startServer() {
  return new Promise((resolve) => {
    server.listen(PORT, '127.0.0.1', () => {
      console.log(`Static server running at http://127.0.0.1:${PORT}`);
      resolve();
    });
  });
}

async function main() {
  await startServer();

  // Load Playwright from apps/desktop
  const playwrightPath = path.resolve(__dirname, '../../apps/desktop/node_modules/@playwright/test/index.js');
  const pwModule = await import(pathToFileURL(playwrightPath).href);
  const chromium = pwModule.default?.chromium || pwModule.chromium;

  console.log('Launching Microsoft Edge (Chromium WebView2 engine)...');
  const browser = await chromium.launch({
    channel: 'msedge',
    headless: true,
  });

  const version = browser.version();
  console.log(`Browser launched: Microsoft Edge v${version}`);

  const context = await browser.newContext({
    viewport: { width: 1440, height: 950 },
    deviceScaleFactor: 1,
  });

  const page = await context.newPage();

  const screenshotDir = path.resolve(__dirname, '../../docs/screenshots/spikes/pdf-highlights');
  if (!fs.existsSync(screenshotDir)) {
    fs.mkdirSync(screenshotDir, { recursive: true });
  }

  // 1. Visit 300-page document view & capture screenshot
  console.log('Rendering 300-page Monograph view...');
  await page.goto(`http://127.0.0.1:${PORT}/?doc=doc-300-pages&page=1`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);
  const ss1 = path.join(screenshotDir, 'monograph-300-pages.png');
  await page.screenshot({ path: ss1 });
  console.log(`Screenshot saved: ${ss1}`);

  // 2. Visit Scanned document view & capture screenshot
  console.log('Rendering Scanned archival PDF view...');
  await page.goto(`http://127.0.0.1:${PORT}/?doc=doc-scanned&page=2`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);
  const ss2 = path.join(screenshotDir, 'scanned-ocr-highlights.png');
  await page.screenshot({ path: ss2 });
  console.log(`Screenshot saved: ${ss2}`);

  // 3. Visit Rotated & Multi-Column document view & capture screenshot
  console.log('Rendering Rotated 90° & Multi-Column view...');
  await page.goto(`http://127.0.0.1:${PORT}/?doc=doc-rotated-multicolumn&page=1`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);
  const ss3 = path.join(screenshotDir, 'rotated-multicolumn-highlights.png');
  await page.screenshot({ path: ss3 });
  console.log(`Screenshot saved: ${ss3}`);

  // 4. Run full 50-selection benchmark suite
  console.log('\nExecuting 50-selection benchmark suite and performance measurements...');
  const report = await page.evaluate(async () => {
    return await (window).__RUN_BENCHMARK__();
  });

  console.log('Benchmark finished! Capturing report modal screenshot...');
  // Click "Report" button if modal not already open
  await page.waitForTimeout(500);
  const ss4 = path.join(screenshotDir, 'benchmark-report-modal.png');
  await page.screenshot({ path: ss4 });
  console.log(`Screenshot saved: ${ss4}`);

  await browser.close();
  server.close();

  // Save report to JSON file
  const resultsJsonPath = path.join(__dirname, 'benchmark-results.json');
  fs.writeFileSync(resultsJsonPath, JSON.stringify(report, null, 2), 'utf-8');
  console.log(`\nBenchmark report saved to ${resultsJsonPath}`);

  // Log summary tables
  console.log('\n======================================================');
  console.log(`DECISION: ${report.decision}`);
  console.log('======================================================');
  for (const note of report.decisionNotes) {
    console.log(` - ${note}`);
  }

  console.log('\n### 1. DOCUMENT PERFORMANCE METRICS\n');
  console.log('| Document Title | Pages | Size (KB) | Open Time (ms) | 1st Page Render (ms) | Heap Initial | Heap Rendered |');
  console.log('|---|---|---|---|---|---|---|');
  for (const p of report.performance) {
    console.log(`| ${p.title} | ${p.pageCount} | ${(p.fileSizeBytes / 1024).toFixed(1)} KB | ${p.openTimeMs} ms | ${p.firstPageRenderMs} ms | ${p.jsHeapInitialMb ? p.jsHeapInitialMb + ' MB' : 'N/A'} | ${p.jsHeapRenderedMb ? p.jsHeapRenderedMb + ' MB' : 'N/A'} |`);
  }

  console.log('\n### 2. HIGHLIGHT ACCURACY & RE-ANCHORING SUMMARY\n');
  console.log(`- Total Selections Evaluated: ${report.accuracy.totalEvaluated}`);
  console.log(`- Passed Selections: ${report.accuracy.passedCount}`);
  console.log(`- Mismatches: ${report.accuracy.mismatchCount}`);
  console.log(`- Accuracy Percentage: ${report.accuracy.accuracyPercent}% (Target: >= 98.0%)`);
  console.log(`- Zoom Invariance (0.75x, 1.0x, 1.5x): ${report.accuracy.zoomInvariancePercent}%`);
  console.log(`- TextLayer Rebuild Invariance: ${report.accuracy.rebuildInvariancePercent}%`);
}

main().catch((err) => {
  console.error('Benchmark execution error:', err);
  server.close();
  process.exit(1);
});

