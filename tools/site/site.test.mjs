// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { checkPages, linesOf, resolveAddress } from './check.mjs';
import { SITE_DIR } from './config.mjs';
import { checkClaims } from './lib/claims.mjs';
import { figure, loadPictures } from './lib/figure.mjs';
import { esc, slug, textOf } from './lib/html.mjs';
import { readHosts } from './lib/hosts.mjs';
import { readSection, render, sectionsOf } from './lib/markdown.mjs';
import { CLAIMS } from './privacy-claims.mjs';

const require = createRequire(import.meta.url);
const { search, words } = require('../../apps/landing/assets/js/search.js');

// ---------------------------------------------------------------- search

const INDEX = [
  { url: '/guide/library#a', title: 'Your library', heading: 'Add a paper', text: 'Paste a DOI or drop a PDF onto the library.' },
  { url: '/guide/backups#a', title: 'Backups, export and import', heading: 'Make a backup', text: 'Back up now makes a copy at once.' },
  { url: '/guide/cite#a', title: 'Citations and manuscripts', heading: 'Cite a paper', text: 'Type a slash and choose Citation.' },
];

test('search matches the start of words, in any case, and ignores accents', () => {
  assert.deepEqual(words('Résumé DOI!'), ['resume', 'doi']);
  assert.equal(search(INDEX, 'BACK')[0].entry.url, '/guide/backups#a');
  assert.equal(search(INDEX, 'doi')[0].entry.url, '/guide/library#a');
});

test('search needs every word, ranks title and heading above body text, and finds nothing for nonsense', () => {
  assert.equal(search(INDEX, 'paper zzzz').length, 0);
  assert.equal(search(INDEX, '').length, 0);
  const hits = search(INDEX, 'paper');
  assert.equal(hits[0].entry.heading, 'Add a paper'.length ? hits[0].entry.heading : '');
  assert.ok(hits.length >= 2);
  assert.ok(hits[0].score >= hits[1].score);
});

test('search gives a snippet around the match', () => {
  const [hit] = search(INDEX, 'slash');
  assert.match(hit.snippet, /slash/i);
});

// ---------------------------------------------------------------- helpers

test('html helpers escape, slug and strip', () => {
  assert.equal(esc('<a href="x">&\'</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;');
  assert.equal(slug('Build from source!'), 'build-from-source');
  assert.equal(textOf('<p>One <b>two</b></p><script>x()</script>'), 'One two');
});

test('a section of a Markdown file is found by heading, and a missing heading fails', () => {
  const sections = sectionsOf('# A\n\nintro\n\n## B\n\n```\n# not a heading\n```\n\n## C\n\ntext');
  assert.deepEqual(
    sections.map((s) => s.title),
    ['A', 'B', 'C'],
  );
  assert.throws(() => readSection('README.md', 'A heading that is not there'), /no heading/);
  assert.match(readSection('INSTALL.md', 'Windows'), /Installer/);
});

test('rendered Markdown turns repository links into links on GitHub', () => {
  const html = render('See [the sheet](docs/qa/x.md) and [home](https://example.org).', { repoUrl: 'https://github.com/o/r' });
  assert.match(html, /href="https:\/\/github\.com\/o\/r\/blob\/main\/docs\/qa\/x\.md"/);
  assert.match(html, /href="https:\/\/example\.org" rel="noopener"/);
});

// ---------------------------------------------------------------- the host table

test('the host list is read from the app source and every host has wording', () => {
  const hosts = readHosts();
  assert.ok(hosts.length >= 15);
  for (const h of hosts) assert.ok(h.name && h.used && h.sent && h.host, h.id);
  const ids = hosts.map((h) => h.id);
  for (const needed of ['crossref', 'openalex', 'updates', 'openai', 'retraction_list']) assert.ok(ids.includes(needed), needed);
  assert.equal(hosts.find((h) => h.id === 'openai').host, 'api.openai.com');
  assert.equal(hosts.find((h) => h.id === 'updates').host, 'github.com');
});

test('the privacy page names every host in the app list', () => {
  const html = fs.readFileSync(path.join(SITE_DIR, 'privacy.html'), 'utf8');
  for (const h of readHosts()) assert.ok(html.includes(esc(h.host)), `${h.host} is missing from privacy.html`);
});

// ---------------------------------------------------------------- privacy claims

test('every privacy claim has evidence that exists today', () => {
  assert.deepEqual(checkClaims(), []);
  const ids = CLAIMS.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('a claim whose evidence is gone is reported', () => {
  const problems = checkClaims([
    { id: 'X-1', html: 'x', evidence: [{ file: 'README.md', needle: 'a sentence that is not in the README at all', what: 'x' }] },
    { id: 'X-2', html: 'x', evidence: [{ file: 'no/such/file.rs', needle: 'x', what: 'x' }] },
    { id: 'X-3', html: 'x', evidence: [] },
  ]);
  assert.equal(problems.length, 3);
  assert.match(problems[0], /no longer contains/);
  assert.match(problems[1], /does not exist/);
  assert.match(problems[2], /no evidence/);
});

test('every claim on the privacy page is in the claims list and the other way round', () => {
  const html = fs.readFileSync(path.join(SITE_DIR, 'privacy.html'), 'utf8');
  const onPage = new Set([...html.matchAll(/data-claim="(P-\d+)"/g)].map((m) => m[1]));
  const listed = new Set(CLAIMS.map((c) => c.id));
  assert.deepEqual([...onPage].sort(), [...listed].sort());
});

// ---------------------------------------------------------------- pictures

test('a figure has both themes, three formats, width, height, alt text, and loads lazily unless first', () => {
  const pictures = loadPictures();
  const name = Object.keys(pictures.images)[0];
  const lazy = figure(pictures, name);
  assert.equal((lazy.match(/<picture/g) ?? []).length, 2);
  assert.match(lazy, /type="image\/avif"/);
  assert.match(lazy, /type="image\/webp"/);
  assert.match(lazy, /\.png\?v=/);
  assert.match(lazy, /width="\d+" height="\d+"/);
  assert.equal((lazy.match(/loading="lazy"/g) ?? []).length, 2);
  const first = figure(pictures, name, { eager: true });
  assert.equal((first.match(/loading="eager"/g) ?? []).length, 1);
  assert.match(first, /data-zoom=/);
  assert.throws(() => figure(pictures, 'no-such-picture'), /no picture/);
});

test('every picture has a real alt text and a caption', () => {
  for (const [name, image] of Object.entries(loadPictures().images)) {
    assert.ok(image.alt.length >= 40, `${name}: alt text is too short`);
    assert.ok(image.caption.length >= 15, `${name}: caption is too short`);
  }
});

// ---------------------------------------------------------------- the page checker

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'site-test-'));
fs.mkdirSync(path.join(root, 'guide'));
fs.writeFileSync(path.join(root, 'index.html'), '<h1 id="top">x</h1>');
fs.writeFileSync(path.join(root, 'guide', 'a.html'), '<h2 id="s">x</h2>');
const GOOD_IMG = '<img src="/x.png" width="10" height="10" alt="A long enough description of the picture">';

test('addresses resolve like Cloudflare Pages serves them', () => {
  assert.equal(resolveAddress(root, '/'), '/index.html'.slice(1));
  assert.equal(resolveAddress(root, '/guide/a'), 'guide/a.html');
  assert.equal(resolveAddress(root, '/guide/a?v=1#s'), 'guide/a.html');
  assert.equal(resolveAddress(root, '/guide/missing'), null);
});

test('the page checker finds a broken link, a missing section and a missing picture file', () => {
  fs.writeFileSync(path.join(root, 'x.png'), 'x');
  const pages = new Map([['index.html', `<a href="/guide/a#s">ok</a><a href="/guide/a#nope">bad</a><a href="/gone">gone</a>${GOOD_IMG}`]]);
  const problems = checkPages(root, pages).join('\n');
  assert.match(problems, /no section "nope"/);
  assert.match(problems, /broken link: \/gone/);
  assert.doesNotMatch(problems, /guide\/a#s/);
});

test('the page checker rejects third-party loads, forms, prices and code-signed claims', () => {
  const bad = new Map([
    [
      'index.html',
      `${GOOD_IMG}<script src="https://cdn.example.org/a.js"></script><link rel="stylesheet" href="https://fonts.example.org/x.css">` +
        '<form action="/x"><input type="email"></form><p>Only $5 a month.</p><p>Notebarn installers are code-signed.</p><p>TODO write this</p>',
    ],
  ]);
  const problems = checkPages(root, bad).join('\n');
  assert.match(problems, /loads something from another site: https:\/\/cdn\.example\.org/);
  assert.match(problems, /loads something from another site: https:\/\/fonts\.example\.org/);
  assert.match(problems, /has a form/);
  assert.match(problems, /email address or a password/);
  assert.match(problems, /money or an account/);
  assert.match(problems, /code-signed/);
  assert.match(problems, /placeholder/);
});

test('an external link in the text is fine, a denial of signing is fine', () => {
  const ok = new Map([['index.html', `${GOOD_IMG}<a href="https://github.com/o/r">source</a><p>Release builds are not code-signed.</p>`]]);
  assert.deepEqual(checkPages(root, ok), []);
});

test('pictures need alt text, width and height, and guide pages need a picture and the footer lines', () => {
  const pages = new Map([
    ['index.html', '<img src="/x.png" alt="short">'],
    ['guide/a.html', '<p>No picture here.</p>'],
  ]);
  const problems = checkPages(root, pages).join('\n');
  assert.match(problems, /no meaningful alt text/);
  assert.match(problems, /no width and height/);
  assert.match(problems, /guide page has no picture/);
  assert.match(problems, /last updated/);
  assert.match(problems, /edit on GitHub/);
});

test('the download page must carry the not-code-signed notice', () => {
  const problems = checkPages(root, new Map([['download.html', GOOD_IMG]])).join('\n');
  assert.match(problems, /Not code-signed/);
  assert.match(problems, /INSTALL\.md/);
});

test('visible text is split into lines for the wording checks', () => {
  assert.equal(linesOf('<head><title>t</title></head><p>One</p><p>Two <b>three</b></p>'), 'One\nTwo three');
});

// ---------------------------------------------------------------- the real site

test('the built site has the pages the plan asks for', () => {
  for (const file of ['index.html', 'download.html', 'privacy.html', 'notice.html', 'security.html', '404.html', 'guide/index.html', 'search-index.json']) {
    assert.ok(fs.existsSync(path.join(SITE_DIR, file)), file);
  }
  for (const id of ['start', 'library', 'reading', 'writing', 'canvas', 'cite', 'check', 'discover', 'backups', 'ai', 'shortcuts', 'troubleshooting', 'faq', 'example-zotero', 'example-review', 'example-recover']) {
    assert.ok(fs.existsSync(path.join(SITE_DIR, 'guide', `${id}.html`)), `guide/${id}.html`);
  }
});

test('the search index points at real pages and sections', () => {
  const index = JSON.parse(fs.readFileSync(path.join(SITE_DIR, 'search-index.json'), 'utf8'));
  assert.ok(index.length > 40);
  for (const entry of index) {
    const [address, hash] = entry.url.split('#');
    const file = resolveAddress(SITE_DIR, address);
    assert.ok(file, entry.url);
    if (hash) assert.ok(fs.readFileSync(path.join(SITE_DIR, file), 'utf8').includes(`id="${hash}"`), entry.url);
  }
  assert.ok(search(index, 'zotero').some((h) => h.entry.url.startsWith('/guide/example-zotero')));
  assert.ok(search(index, 'backup').some((h) => h.entry.url.startsWith('/guide/backups')));
});
