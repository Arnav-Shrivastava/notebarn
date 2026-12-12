#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Opens the pages of the website in a browser at the size of a phone (390 by 844 CSS pixels, twice
// the pixel density), scrolls to the end so that lazy pictures load, and adds up what was
// transferred. It fails if the pictures of a page weigh more than the phone budget, or if the whole
// page is over the phone budget plus an allowance for the page, style, script and font.
//
//   pnpm check:site-weight           measure every guide page, the home and the download page
//   pnpm check:site-weight --shots <folder>   also save a picture of each page, to look at it
//
// It serves apps/landing from this computer and loads nothing from the network.

import fs from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { IMAGE_BUDGET_PHONE_KB, ROOT, SITE_DIR } from './config.mjs';

/** What a page may weigh on top of its pictures: HTML, style, scripts and the font. */
const PAGE_ALLOWANCE_KB = 160;

const TYPES = {
  '.avif': 'image/avif', '.css': 'text/css', '.html': 'text/html; charset=utf-8', '.ico': 'image/x-icon',
  '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.webp': 'image/webp', '.woff2': 'font/woff2', '.xml': 'application/xml', '.txt': 'text/plain',
};

function serve() {
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url, 'http://localhost');
    const candidates = pathname.endsWith('/') ? [`${pathname}index.html`] : [pathname, `${pathname}.html`];
    for (const candidate of candidates) {
      const file = path.join(SITE_DIR, decodeURIComponent(candidate));
      if (file.startsWith(SITE_DIR) && fs.existsSync(file) && fs.statSync(file).isFile()) {
        response.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
        response.end(fs.readFileSync(file));
        return;
      }
    }
    response.writeHead(404);
    response.end();
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

function pageList() {
  const files = ['index.html', 'download.html', 'privacy.html', 'guide/index.html'];
  for (const f of fs.readdirSync(path.join(SITE_DIR, 'guide'))) {
    if (f !== 'index.html' && f.endsWith('.html')) files.push(`guide/${f}`);
  }
  return files.map((f) => (f === 'index.html' ? '/' : `/${f.replace(/\.html$/, '').replace(/\/index$/, '/')}`));
}

async function main() {
  const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
  const desktop = path.join(ROOT, 'apps', 'desktop');
  const playwright = createRequire(path.join(desktop, 'package.json'))('@playwright/test');
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await playwright.chromium.launch();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true });
  const problems = [];
  const rows = [];
  try {
    for (const address of pageList()) {
      const page = await context.newPage();
      let pictures = 0;
      let total = 0;
      let outside = 0;
      page.on('response', async (response) => {
        const url = response.url();
        const length = await response.body().then((b) => b.length, () => 0);
        if (!url.startsWith(base)) outside += 1;
        total += length;
        if (/\.(avif|webp|png)(\?|$)/.test(url) && url.includes('/assets/guide/')) pictures += length;
      });
      await page.goto(base + address, { waitUntil: 'load' });
      await page.evaluate(async () => {
        for (let y = 0; y < document.body.scrollHeight; y += 600) {
          window.scrollTo(0, y);
          await new Promise((r) => setTimeout(r, 60));
        }
      });
      await page.waitForLoadState('networkidle');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (shots) {
        fs.mkdirSync(shots, { recursive: true });
        await page.screenshot({ path: path.join(shots, `${address.replace(/\W+/g, '_') || 'home'}.png`), fullPage: true });
      }
      await page.close();
      const pictureKb = pictures / 1024;
      const totalKb = total / 1024;
      rows.push({ address, pictureKb, totalKb });
      if (pictureKb > IMAGE_BUDGET_PHONE_KB) problems.push(`${address}: pictures ${pictureKb.toFixed(0)} KB, over ${IMAGE_BUDGET_PHONE_KB} KB`);
      if (totalKb > IMAGE_BUDGET_PHONE_KB + PAGE_ALLOWANCE_KB) problems.push(`${address}: page ${totalKb.toFixed(0)} KB in all, over ${IMAGE_BUDGET_PHONE_KB + PAGE_ALLOWANCE_KB} KB`);
      if (outside > 0) problems.push(`${address}: ${outside} request(s) left this site`);
      if (overflow > 1) problems.push(`${address}: scrolls sideways on a phone (${overflow}px too wide)`);
    }
  } finally {
    await browser.close();
    server.close();
  }
  console.log('page'.padEnd(34), 'pictures KB'.padStart(12), 'all KB'.padStart(8));
  for (const r of rows) console.log(r.address.padEnd(34), r.pictureKb.toFixed(0).padStart(12), r.totalKb.toFixed(0).padStart(8));
  if (problems.length) {
    console.error(`\ncheck:site-weight found ${problems.length} problem(s):\n- ${problems.join('\n- ')}`);
    process.exit(1);
  }
  console.log(`\ncheck:site-weight: every page is within ${IMAGE_BUDGET_PHONE_KB} KB of pictures and ${IMAGE_BUDGET_PHONE_KB + PAGE_ALLOWANCE_KB} KB in all on a 390 px phone, and nothing scrolls sideways.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
