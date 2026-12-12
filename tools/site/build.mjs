#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Builds the website into apps/landing, which Cloudflare Pages publishes as it is (the Pages
// project has no build command). The output is committed, and `pnpm check:site` rebuilds it in a
// scratch folder and fails if the committed files differ, so they cannot go stale.
//
//   pnpm build:site          write the pages
//   pnpm build:site-images   (first) make the small pictures from the screenshots
//
// What it reads: packages/guide-content (the guide text), images.json and the pictures made by
// build:site-images, README.md, INSTALL.md, SECURITY.md, TRADEMARK.md, the app's host list, and
// tools/site/privacy-claims.mjs. Nothing is fetched from the network.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GUIDE_ARTICLES, guideMessages } from '../../packages/guide-content/src/index.ts';
import { ROOT, SITE_DIR, SITE_URL } from './config.mjs';
import { checkClaims, claimsMarkdown } from './lib/claims.mjs';
import { loadPictures } from './lib/figure.mjs';
import { textOf } from './lib/html.mjs';
import { downloadPage, noticePage, securityPage } from './pages/documents.mjs';
import { guidePages } from './pages/guide.mjs';
import { homePage, notFoundPage } from './pages/home.mjs';
import { privacyPage } from './pages/privacy.mjs';

const text = (key) => {
  const value = guideMessages[key];
  if (value === undefined) throw new Error(`guide text missing: ${key}`);
  return value;
};

/** Files the build writes, relative to the output folder. Anything else it made before is removed. */
const GENERATED_DIRS = ['guide'];
const GENERATED_FILES = [
  'index.html',
  '404.html',
  'privacy.html',
  'download.html',
  'notice.html',
  'security.html',
  'sitemap.xml',
  'robots.txt',
  'search-index.json',
];

export function buildSite({ out = SITE_DIR } = {}) {
  const claimProblems = checkClaims();
  if (claimProblems.length) {
    throw new Error(`A privacy claim has lost its evidence:\n- ${claimProblems.join('\n- ')}`);
  }
  const imageList = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'packages', 'guide-content', 'src', 'images.json'), 'utf8'),
  ).images;
  const pictures = loadPictures();

  const guide = guidePages({ articles: GUIDE_ARTICLES, text, images: imageList, pictures });
  const pages = [
    homePage(pictures),
    ...guide.pages,
    downloadPage(pictures),
    privacyPage(),
    noticePage(),
    securityPage(),
    notFoundPage(),
  ];

  const files = new Map();
  for (const p of pages) {
    const file = p.file ?? `${p.path.replace(/^\//, '')}.html`;
    files.set(file, p.html);
  }

  const searchable = [
    ...guide.entries,
    ...pages
      .filter((p) => ['/privacy', '/download', '/notice', '/security'].includes(p.path))
      .map((p) => ({
        url: p.path,
        title: /<title>([^<]*?)(?: · Notebarn)?<\/title>/.exec(p.html)[1],
        heading: '',
        text: textOf(/<main[\s\S]*<\/main>/.exec(p.html)[0]).slice(0, 6000),
      })),
  ];
  files.set('search-index.json', `${JSON.stringify(searchable)}\n`);

  const urls = pages
    .filter((p) => p.path !== '/404')
    .map((p) => (p.path === '/guide/' ? '/guide/' : p.path))
    .sort();
  files.set(
    'sitemap.xml',
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
      .map((u) => `  <url><loc>${SITE_URL}${u}</loc></url>`)
      .join('\n')}\n</urlset>\n`,
  );
  files.set('robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`);

  // Remove what an earlier build wrote and this one does not, then write.
  for (const dir of GENERATED_DIRS) fs.rmSync(path.join(out, dir), { recursive: true, force: true });
  for (const file of GENERATED_FILES) {
    if (!files.has(file)) fs.rmSync(path.join(out, file), { force: true });
  }
  for (const [file, content] of files) {
    const target = path.join(out, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  return { files, claimsDoc: claimsMarkdown() };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const { files, claimsDoc } = buildSite();
    const doc = path.join(ROOT, 'docs', 'legal', 'privacy-claims.md');
    fs.mkdirSync(path.dirname(doc), { recursive: true });
    fs.writeFileSync(doc, claimsDoc);
    console.log(`build:site wrote ${files.size} files to apps/landing and docs/legal/privacy-claims.md.`);
  } catch (error) {
    console.error(`build:site stopped: ${error.message}`);
    process.exit(1);
  }
}
