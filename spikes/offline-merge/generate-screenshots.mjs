// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Screenshot Capture Script for Spike S5: Offline Merge
 *
 * Serves the built Vite UI bundle and captures high-resolution screenshots
 * via Microsoft Edge Chromium (WebView2 engine) for documentation.
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Locate Playwright from desktop dependencies
const playwrightPath = path.resolve(
  __dirname,
  '../../node_modules/.pnpm/@playwright+test@1.65.0/node_modules/@playwright/test/index.js'
);
const pwModule = await import(pathToFileURL(playwrightPath).href);
const chromium = pwModule.default?.chromium || pwModule.chromium;

const distDir = path.resolve(__dirname, 'dist');
const screenshotsDir = path.resolve(
  __dirname,
  '../../docs/screenshots/spikes/offline-merge'
);
fs.mkdirSync(screenshotsDir, { recursive: true });

// Minimal static file server for dist/
function startServer(port = 5183) {
  const mimeTypes = {
    '.html': 'text/html',
    '.js': 'application/javascript',
    '.css': 'text/css',
    '.json': 'application/json',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
  };

  const server = http.createServer((req, res) => {
    let filePath = path.join(distDir, req.url === '/' ? 'index.html' : req.url.split('?')[0]);
    if (!fs.existsSync(filePath)) {
      filePath = path.join(distDir, 'index.html');
    }

    const ext = path.extname(filePath);
    const contentType = mimeTypes[ext] || 'application/octet-stream';

    try {
      const content = fs.readFileSync(filePath);
      res.writeHead(200, { 'Content-Type': contentType });
      res.end(content);
    } catch (err) {
      res.writeHead(500);
      res.end('Server Error');
    }
  });

  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      resolve(server);
    });
  });
}

async function main() {
  console.log('Serving built artifact from dist/ at http://127.0.0.1:5183 ...');
  const server = await startServer(5183);

  console.log('Launching Playwright Chromium/Edge WebView2...');
  const browser = await chromium.launch({
    channel: 'msedge',
    headless: true,
  });

  const page = await browser.newPage({
    viewport: { width: 1440, height: 960 },
    deviceScaleFactor: 2,
  });

  await page.goto('http://127.0.0.1:5183', { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);

  // 1. Screenshot: Scenario 1 - Yjs CRDT Text Edits
  console.log('Capturing: 01-scenario-crdt-text-merge.png ...');
  await page.screenshot({
    path: path.join(screenshotsDir, '01-scenario-crdt-text-merge.png'),
    fullPage: false,
  });

  // 2. Click Scenario 2 (Reference Field Edits LWW)
  console.log('Capturing: 02-scenario-lww-field-conflict.png ...');
  await page.click('button:has-text("Concurrent Reference Field Edits")');
  await page.waitForTimeout(300);
  await page.screenshot({
    path: path.join(screenshotsDir, '02-scenario-lww-field-conflict.png'),
    fullPage: false,
  });

  // 3. Click Scenario 3 (Delete vs Concurrent Edit Conflict)
  console.log('Capturing: 03-scenario-delete-vs-edit-tombstone.png ...');
  await page.click('button:has-text("Delete vs Concurrent Edit")');
  await page.waitForTimeout(300);
  await page.screenshot({
    path: path.join(screenshotsDir, '03-scenario-delete-vs-edit-tombstone.png'),
    fullPage: false,
  });

  // 4. Click Property Stress Matrix Tab
  console.log('Capturing: 04-property-stress-matrix.png ...');
  await page.click('button:has-text("Property Stress Matrix")');
  await page.waitForTimeout(300);
  await page.screenshot({
    path: path.join(screenshotsDir, '04-property-stress-matrix.png'),
    fullPage: false,
  });

  // 5. Click Conflict Decision Matrix Tab
  console.log('Capturing: 05-conflict-decision-rules-matrix.png ...');
  await page.click('button:has-text("Conflict Decision Matrix")');
  await page.waitForTimeout(300);
  await page.screenshot({
    path: path.join(screenshotsDir, '05-conflict-decision-rules-matrix.png'),
    fullPage: false,
  });

  console.log('All 5 high-resolution screenshots captured successfully!');

  await browser.close();
  server.close();
}

main().catch((err) => {
  console.error('Screenshot generation failed:', err);
  process.exit(1);
});

