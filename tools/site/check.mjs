#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Checks the built website (apps/landing). It fails on:
//   - committed pages that differ from what `pnpm build:site` would write now
//   - a link or a picture that points at a file or a section that does not exist
//   - a page that loads something from another site (the site makes no third-party request)
//   - a form, a price or a request for an email address (the site is free and has no account)
//   - a picture without alt text, width or height; a guide page with no picture
//   - a page that says release builds are code-signed; the download page without its notice
//   - leftover placeholder text
//   - a guide page whose pictures weigh more than the phone budget in tools/site/config.mjs
//
//   pnpm check:site

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { claims as signedClaims } from '../check-release-claims.mjs';
import { scan as scanPaid } from '../check-no-paid.mjs';
import { IMAGE_BUDGET_DESKTOP_KB, IMAGE_BUDGET_PHONE_KB, ROOT, SITE_DIR } from './config.mjs';

const walk = (dir, base = dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full, base) : [path.relative(base, full).split(path.sep).join('/')];
  });

/** The file a site address is served from, or null. */
export function resolveAddress(root, address) {
  const clean = decodeURIComponent(address.split('#')[0].split('?')[0]);
  const candidates = clean.endsWith('/')
    ? [`${clean}index.html`]
    : [clean, `${clean}.html`, `${clean}/index.html`];
  for (const candidate of candidates) {
    const file = path.join(root, candidate);
    if (fs.existsSync(file) && fs.statSync(file).isFile()) return candidate.replace(/^\//, '');
  }
  return null;
}

const attrs = (html, tag, name) =>
  [...html.matchAll(new RegExp(`<${tag}\\b[^>]*?\\s${name}="([^"]*)"`, 'g'))].map((m) => m[1]);

/** The visible text of a page, one line per paragraph, list item, heading or table cell. */
export const linesOf = (html) =>
  html
    .replace(/<head>[\s\S]*?<\/head>/, '')
    .replace(/<(script|style)[\s\S]*?<\/\1>/g, '')
    .replace(/<\/(p|li|h[1-6]|td|th|div|section|figcaption|summary|tr|ul|ol)>|<br\s*\/?>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');

const idsOf = (html) => new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));

/** Problems in the pages of `root`. `pages` is a map of file name to HTML. */
export function checkPages(root, pages) {
  const problems = [];
  const idCache = new Map();
  const ids = (file) => {
    if (!idCache.has(file)) idCache.set(file, idsOf(pages.get(file) ?? fs.readFileSync(path.join(root, file), 'utf8')));
    return idCache.get(file);
  };
  for (const [file, html] of pages) {
    const where = (msg) => problems.push(`${file}: ${msg}`);

    // Links and files
    const targets = [
      ...attrs(html, 'a', 'href'),
      ...attrs(html, 'link', 'href'),
      ...attrs(html, 'script', 'src'),
      ...attrs(html, 'img', 'src'),
      ...attrs(html, 'source', 'srcset').flatMap((s) => s.split(',').map((p) => p.trim().split(' ')[0])),
    ];
    for (const target of targets) {
      if (/^(mailto:|tel:|data:)/.test(target)) continue;
      if (/^(https?:)?\/\//.test(target)) continue;
      if (target.startsWith('#')) {
        if (target.length > 1 && !ids(file).has(target.slice(1))) where(`the link ${target} has no section`);
        continue;
      }
      if (!target.startsWith('/')) {
        where(`the link "${target}" is not an absolute address`);
        continue;
      }
      const hit = resolveAddress(root, target);
      if (!hit) {
        where(`broken link: ${target}`);
        continue;
      }
      const hash = target.split('#')[1];
      if (hash && hit.endsWith('.html') && !ids(hit).has(hash)) where(`broken link: ${target} (no section "${hash}")`);
    }

    // Third-party requests
    const loaded = [
      ...attrs(html, 'script', 'src'),
      ...attrs(html, 'img', 'src'),
      ...attrs(html, 'source', 'srcset'),
      ...[...html.matchAll(/<link\b[^>]*>/g)]
        .map((m) => m[0])
        .filter((tag) => !/rel="(canonical|alternate)"/.test(tag))
        .flatMap((tag) => attrs(tag, 'link', 'href')),
    ];
    for (const address of loaded) {
      if (/(^|,\s*)(https?:)?\/\//.test(address)) where(`loads something from another site: ${address}`);
    }

    // The content security policy (_headers) allows no inline script and no inline style
    if (/<script(?![^>]*\ssrc=)[^>]*>/.test(html)) where('has an inline script, which the content security policy blocks');
    if (/\sstyle="/.test(html)) where('has an inline style, which the content security policy blocks');

    // No forms, no money
    if (/<form\b/i.test(html)) where('has a form');
    if (/type="(email|password|tel)"/i.test(html)) where('asks for an email address or a password');
    const bodyText = linesOf(html);
    for (const hit of scanPaid(bodyText)) {
      where(`wording about money or an account: [${hit.name}] ${hit.text}`);
    }
    for (const [, line] of signedClaims(bodyText)) {
      where(`says builds are code-signed: ${line.slice(0, 100)}`);
    }
    if (/\b(TODO|TBD|FIXME|lorem ipsum|placeholder)\b/i.test(bodyText)) where('has placeholder text');

    // Pictures
    const imgs = [...html.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]);
    for (const img of imgs) {
      const alt = /\salt="([^"]*)"/.exec(img)?.[1];
      if (!alt || alt.length < 20) where(`a picture has no meaningful alt text: ${img.slice(0, 80)}`);
      if (!/\swidth="\d+"/.test(img) || !/\sheight="\d+"/.test(img)) where('a picture has no width and height');
    }

    // Guide pages
    if (file.startsWith('guide/') && file !== 'guide/index.html') {
      if (imgs.length === 0) where('a guide page has no picture');
      if (!/Last updated for Notebarn \d/.test(html)) where('has no "last updated for version" line');
      if (!/Edit this page on GitHub/.test(html)) where('has no "edit on GitHub" link');
    }
    if (file === 'index.html' && imgs.length === 0) where('the home page has no picture');
    if (file === 'download.html') {
      if (!/Not code-signed/.test(html)) where('the download page has no "Not code-signed" notice');
      if (imgs.length === 0) where('the download page has no picture');
      if (!/INSTALL\.md/.test(html)) where('the download page does not link INSTALL.md');
    }
  }
  return problems;
}

/**
 * Bytes a phone downloads for the pictures of one page, as the light AVIF. A phone is 390 CSS pixels
 * wide at twice the pixel density, so it picks the 1200-wide file; the 640-wide file is for slower
 * and smaller screens. The measured figure is in `pnpm check:site-weight`.
 */
export function phonePictureKb(root, html, manifest) {
  let bytes = 0;
  const seen = new Set();
  for (const name of attrs(html, 'figure', 'data-shot')) {
    if (seen.has(name)) continue;
    seen.add(name);
    bytes += manifest.images[name].themes.light.files.avif[1200].bytes;
  }
  return bytes / 1024;
}

export function desktopPictureKb(html, manifest) {
  let bytes = 0;
  const seen = new Set();
  for (const name of attrs(html, 'figure', 'data-shot')) {
    if (seen.has(name)) continue;
    seen.add(name);
    bytes += manifest.images[name].themes.light.files.avif[1200].bytes;
  }
  return bytes / 1024;
}

export async function main() {
  const { buildSite } = await import('./build.mjs');
  const { claimsMarkdown } = await import('./lib/claims.mjs');
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'notebarn-site-'));
  const problems = [];
  try {
    fs.cpSync(SITE_DIR, scratch, { recursive: true });
    const { files } = buildSite({ out: scratch });

    // 1. Stale output
    for (const [file, content] of files) {
      const committed = path.join(SITE_DIR, file);
      if (!fs.existsSync(committed) || fs.readFileSync(committed, 'utf8') !== content) {
        problems.push(`${file} is out of date. Run: pnpm build:site`);
      }
    }
    const doc = path.join(ROOT, 'docs', 'legal', 'privacy-claims.md');
    if (!fs.existsSync(doc) || fs.readFileSync(doc, 'utf8') !== claimsMarkdown()) {
      problems.push('docs/legal/privacy-claims.md is out of date. Run: pnpm build:site');
    }
    const left = walk(SITE_DIR)
      .filter((f) => f.endsWith('.html'))
      .filter((f) => !files.has(f));
    for (const f of left) problems.push(`${f} is a page that the build no longer makes. Delete it.`);

    // 2. The pages
    const pages = new Map([...files].filter(([f]) => f.endsWith('.html')));
    problems.push(...checkPages(SITE_DIR, pages));

    // 3. Pictures: every one in images.json is used; budgets
    const manifest = JSON.parse(fs.readFileSync(path.join(SITE_DIR, 'assets', 'guide', 'manifest.json'), 'utf8'));
    const used = new Set();
    for (const html of pages.values()) for (const n of attrs(html, 'figure', 'data-shot')) used.add(n);
    for (const name of Object.keys(manifest.images)) {
      if (!used.has(name)) problems.push(`the picture ${name} is in images.json but on no page`);
    }
    for (const [file, html] of pages) {
      const phone = phonePictureKb(SITE_DIR, html, manifest);
      const desktop = desktopPictureKb(html, manifest);
      if (phone > IMAGE_BUDGET_PHONE_KB) problems.push(`${file}: pictures weigh ${phone.toFixed(0)} KB on a phone, over the ${IMAGE_BUDGET_PHONE_KB} KB budget`);
      if (desktop > IMAGE_BUDGET_DESKTOP_KB) problems.push(`${file}: pictures weigh ${desktop.toFixed(0)} KB on a wide screen, over the ${IMAGE_BUDGET_DESKTOP_KB} KB budget`);
    }
    // Image files named in the manifest exist
    for (const [name, image] of Object.entries(manifest.images)) {
      for (const theme of Object.values(image.themes)) {
        const list = [theme.files.png, ...Object.values(theme.files.avif), ...Object.values(theme.files.webp)];
        for (const f of list) {
          if (!fs.existsSync(path.join(SITE_DIR, 'assets', 'guide', f.file))) problems.push(`${name}: ${f.file} is missing`);
        }
      }
    }
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
  if (problems.length) {
    console.error(`check:site found ${problems.length} problem(s):\n- ${problems.join('\n- ')}`);
    process.exit(1);
  }
  console.log('check:site: the site is up to date, links and pictures resolve, and nothing is loaded from another site.');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
