// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.join(__dirname, 'dist');

const mimeTypes = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.mjs': 'application/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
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
    const indexPath = path.join(distDir, 'index.html');
    res.writeHead(200, { 'Content-Type': 'text/html' });
    fs.createReadStream(indexPath).pipe(res);
  }
});

const PORT = 5188;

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

  const screenshotDir = path.resolve(__dirname, '../../docs/screenshots/spikes/zotero-import');
  if (!fs.existsSync(screenshotDir)) {
    fs.mkdirSync(screenshotDir, { recursive: true });
  }

  console.log('Rendering Dashboard...');
  await page.goto(`http://127.0.0.1:${PORT}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);

  // 1. Capture Fidelity Audit Matrix
  console.log('Capturing 01-fidelity-audit-matrix.png...');
  await page.click('button:has-text("Fidelity Audit Matrix")');
  await page.waitForTimeout(600);
  const ss1 = path.join(screenshotDir, '01-fidelity-audit-matrix.png');
  await page.screenshot({ path: ss1 });
  console.log(`Screenshot saved: ${ss1}`);

  // 2. Capture Imported Reference Browser
  console.log('Capturing 02-imported-references.png...');
  await page.click('button:has-text("Imported Reference Browser")');
  await page.waitForTimeout(600);
  const ss2 = path.join(screenshotDir, '02-imported-references.png');
  await page.screenshot({ path: ss2 });
  console.log(`Screenshot saved: ${ss2}`);

  // 3. Capture Nested Collections Tree
  console.log('Capturing 03-nested-collections-tree.png...');
  await page.click('button:has-text("Nested Collections Tree")');
  await page.waitForTimeout(600);
  const ss3 = path.join(screenshotDir, '03-nested-collections-tree.png');
  await page.screenshot({ path: ss3 });
  console.log(`Screenshot saved: ${ss3}`);

  // 4. Capture PDF Highlights & Anchors
  console.log('Capturing 04-pdf-highlights-anchors.png...');
  await page.click('button:has-text("PDF Highlights")');
  await page.waitForTimeout(600);
  const ss4 = path.join(screenshotDir, '04-pdf-highlights-anchors.png');
  await page.screenshot({ path: ss4 });
  console.log(`Screenshot saved: ${ss4}`);

  // 5. Capture FTS5 Search Verification
  console.log('Capturing 05-fts5-search-verification.png...');
  await page.click('button:has-text("FTS5 Search Verification")');
  await page.waitForTimeout(600);
  const ss5 = path.join(screenshotDir, '05-fts5-search-verification.png');
  await page.screenshot({ path: ss5 });
  console.log(`Screenshot saved: ${ss5}`);

  await browser.close();
  server.close();
  console.log('\nAll 5 visual dashboard screenshots successfully captured!');
}

main().catch((err) => {
  console.error('Benchmark runner failed:', err);
  process.exit(1);
});

