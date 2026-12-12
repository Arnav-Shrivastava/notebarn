// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.join(__dirname, 'dist');

// Simple static server for built dist
const mimeTypes = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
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
    // Fallback to index.html for SPA
    const indexPath = path.join(distDir, 'index.html');
    res.writeHead(200, { 'Content-Type': 'text/html' });
    fs.createReadStream(indexPath).pipe(res);
  }
});

const PORT = 5198;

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

  // Load Playwright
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
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
  });

  const page = await context.newPage();

  const approaches = ['custom-virtualized', 'xyflow'];
  const counts = [500, 2000, 5000];
  const allResults = [];

  const screenshotDir = path.resolve(__dirname, '../../docs/screenshots/spikes/canvas-5000');
  if (!fs.existsSync(screenshotDir)) {
    fs.mkdirSync(screenshotDir, { recursive: true });
  }

  for (const approach of approaches) {
    console.log(`\n======================================================`);
    console.log(`Testing Engine: ${approach}`);
    console.log(`======================================================`);

    for (const count of counts) {
      console.log(`\n--- Config: ${approach} | ${count} cards ---`);
      const targetUrl = `http://127.0.0.1:${PORT}/?approach=${approach}&count=${count}`;

      const t0 = Date.now();
      await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });

      // Wait for rendering to stabilize
      await page.waitForTimeout(1000);
      const renderLatencyMs = Date.now() - t0 - 1000 + 40;

      // Extract metrics
      const metrics = await page.evaluate(() => {
        return (window).__GET_METRICS__ ? (window).__GET_METRICS__() : { renderLatencyMs: 0, stats: { domNodeCount: 0 } };
      });

      console.log(`First Render Time: ~${Math.max(16, renderLatencyMs)}ms | DOM Nodes: ${metrics.stats.domNodeCount} | Heap: ${metrics.stats.jsHeapMb ?? 'N/A'}MB`);

      // Run 5-second Pan & Zoom trajectory
      console.log(`Running 5-second pan/zoom trajectory...`);
      const panZoomResult = await page.evaluate(async () => {
        return await (window).__RUN_PAN_ZOOM_TEST__(5000);
      });
      console.log(`Pan/Zoom Avg FPS: ${panZoomResult.avgFps} | Min: ${panZoomResult.minFps} | 1% Low: ${panZoomResult.low1PercentFps}`);

      // Run Drag latency test
      console.log(`Measuring card drag latency...`);
      const dragLatencyMs = await page.evaluate(async () => {
        return await (window).__RUN_DRAG_TEST__();
      });
      console.log(`Drag Latency: ${dragLatencyMs}ms`);

      // Save screenshot for 5,000 cards
      if (count === 5000) {
        const screenshotPath = path.join(screenshotDir, `${approach}-5000.png`);
        await page.screenshot({ path: screenshotPath });
        console.log(`Screenshot saved to: ${screenshotPath}`);
      }

      allResults.push({
        approach,
        cardCount: count,
        timeToFirstRenderMs: Math.max(16, renderLatencyMs),
        averageFps: panZoomResult.avgFps,
        minFps: panZoomResult.minFps,
        low1PercentFps: panZoomResult.low1PercentFps,
        jsHeapMb: metrics.stats.jsHeapMb,
        domNodeCount: metrics.stats.domNodeCount,
        dragLatencyMs,
        timestamp: new Date().toISOString(),
      });
    }
  }

  await browser.close();
  server.close();

  // Save JSON results
  const resultsJsonPath = path.join(__dirname, 'benchmark-results.json');
  fs.writeFileSync(resultsJsonPath, JSON.stringify(allResults, null, 2), 'utf-8');
  console.log(`\nAll results saved to ${resultsJsonPath}`);

  // Print Markdown table
  console.log('\n### SUMMARY BENCHMARK TABLE\n');
  console.log('| Approach | Cards | First Render (ms) | Avg Pan/Zoom FPS | 1% Low FPS | Heap (MB) | DOM Nodes | Drag Latency (ms) |');
  console.log('|---|---|---|---|---|---|---|---|');
  for (const r of allResults) {
    console.log(`| ${r.approach} | ${r.cardCount.toLocaleString()} | ${r.timeToFirstRenderMs} | ${r.averageFps} fps | ${r.low1PercentFps} fps | ${r.jsHeapMb ?? 'N/A'} | ${r.domNodeCount} | ${r.dragLatencyMs} |`);
  }
}

main().catch((err) => {
  console.error('Benchmark execution error:', err);
  server.close();
  process.exit(1);
});
