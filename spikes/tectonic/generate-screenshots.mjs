// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const playwrightPath = path.resolve(__dirname, '../../apps/desktop/node_modules/@playwright/test/index.js');
const pwModule = await import(pathToFileURL(playwrightPath).href);
const chromium = pwModule.default?.chromium || pwModule.chromium;

const viewerPath = path.resolve(__dirname, 'viewer.html');
const viewerUrl = pathToFileURL(viewerPath).href;

const screenshotsDir = path.resolve(__dirname, '../../docs/screenshots/spikes/tectonic');
fs.mkdirSync(screenshotsDir, { recursive: true });

async function capture(pdfName, title, pageIndices, outputImageName) {
  const pdfPath = path.resolve(__dirname, 'output', pdfName);
  const pdfBytes = fs.readFileSync(pdfPath);
  const base64 = pdfBytes.toString('base64');

  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 1600 } });

  await page.goto(viewerUrl);
  await page.evaluate(
    ({ b64, t, pages }) => {
      window.loadAndRender(b64, t, pages);
    },
    { b64: base64, t: title, pages: pageIndices }
  );

  await page.waitForFunction(() => window.__PDF_RENDERED__ === true, { timeout: 15000 });
  await page.waitForTimeout(500); // Allow render settle

  const outputPath = path.join(screenshotsDir, outputImageName);
  await page.screenshot({ path: outputPath, fullPage: true });
  await browser.close();

  const stat = fs.statSync(outputPath);
  console.log(`Saved screenshot: ${outputImageName} (${stat.size} bytes)`);
}

async function run() {
  console.log('Rendering screenshots via Playwright Edge WebView2...');
  
  await capture('article.pdf', 'Workload (a): Plain Academic Article', [1], 'plain-article.png');
  await capture('thesis.pdf', 'Workload (b): Thesis Table of Contents (Multi-pass)', [4], 'thesis-toc.png');
  await capture('thesis.pdf', 'Workload (b): Thesis Bibliography (Embedded BibTeX)', [11], 'thesis-bibliography.png');
  await capture('tikz_plots.pdf', 'Workload (c): TikZ Vector Finite State Diagram', [1], 'tikz-state-machine.png');
  await capture('tikz_plots.pdf', 'Workload (c): PGFPlots Convergence Curves', [2], 'pgfplots-curve.png');

  console.log('All screenshots rendered successfully!');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});

