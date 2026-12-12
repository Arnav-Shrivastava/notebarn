// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The user guide: one page per article of packages/guide-content, with the screenshots of
// images.json placed in the section each one belongs to. The words are the same files the Help
// window of the app reads, so the website and the app cannot say different things.

import { REPO_URL } from '../config.mjs';
import { editLine } from '../lib/chrome.mjs';
import { figure } from '../lib/figure.mjs';
import { esc, textOf } from '../lib/html.mjs';
import { page } from '../lib/layout.mjs';

const SOURCE = 'packages/guide-content/src/articleMessages.ts';

const GROUPS = [
  ['start', 'Start here'],
  ['use', 'Using Notebarn'],
  ['examples', 'Worked examples'],
  ['reference', 'Reference'],
];

/** Sample files that go with a worked example. */
const SAMPLES = {
  example_zotero: [
    {
      file: '/samples/sample-library.bib',
      name: 'sample-library.bib',
      what: 'A BibTeX file of eight invented papers. None of them is a real paper.',
    },
  ],
  example_review: [
    {
      file: '/samples/sample-library.bib',
      name: 'sample-library.bib',
      what: 'The same eight invented papers. Import it first, as in the Zotero example.',
    },
  ],
  example_recover: [
    {
      file: '/guide/start',
      name: 'The tour’s sample workspace',
      what: 'Notebarn makes it for you when you take the tour. Nothing in it is real work.',
    },
  ],
};

export const guideUrl = (id) => `/guide/${id.replace(/_/g, '-')}`;

function sectionHtml(article, section, text, pictures, byPlace, isFirstPicture) {
  const steps = article.id.startsWith('example_') && /^Step \d+/.test(text(section.headingKey));
  const heading = text(section.headingKey);
  let headingHtml;
  if (steps) {
    const match = /^Step (\d+): (.*)$/.exec(heading);
    headingHtml = match
      ? `<span class="step-number" aria-hidden="true">${match[1]}</span><span>${esc(heading)}</span>`
      : esc(heading);
  } else {
    headingHtml = esc(heading);
  }
  const id = `${article.id}-${section.id}`.replace(/_/g, '-');
  const paragraphs = section.paragraphKeys.map((k) => `<p>${esc(text(k))}</p>`).join('');
  const steps2 = section.stepKeys?.length
    ? `<ol>${section.stepKeys.map((k) => `<li>${esc(text(k))}</li>`).join('')}</ol>`
    : '';
  const names = byPlace.get(`${article.id}/${section.id}`) ?? [];
  const figures = names
    .map((name) => figure(pictures, name, { eager: isFirstPicture.take() }))
    .join('');
  return {
    html:
      `<section aria-labelledby="${id}"><h2 id="${id}" class="${steps ? 'step-heading' : ''}">${headingHtml}` +
      `<a class="anchor" href="#${id}" aria-label="Link to this section">#</a></h2>` +
      `${paragraphs}${steps2}${figures}</section>`,
    heading,
    id,
    body: textOf(paragraphs + steps2),
  };
}

function toc(articles, text, current) {
  const groups = GROUPS.map(([key, label]) => {
    const items = articles
      .filter((a) => a.group === key)
      .map((a) => {
        const here = a.id === current ? ' aria-current="page"' : '';
        return `<li><a href="${guideUrl(a.id)}"${here}>${esc(text(a.titleKey))}</a></li>`;
      })
      .join('');
    return `<div class="toc-group"><h2>${label}</h2><ul>${items}</ul></div>`;
  }).join('');
  return (
    `<nav class="toc" aria-label="Guide contents"><details class="toc-toggle" open>` +
    `<summary>Guide contents</summary><div class="toc-body">` +
    `<div class="search-box"><label class="hidden" for="site-search">Search the guide</label>` +
    `<input id="site-search" type="search" placeholder="Search the guide" autocomplete="off" ` +
    `aria-controls="site-search-results"><p class="search-status" id="site-search-status" role="status"></p>` +
    `<ul class="search-results" id="site-search-results"></ul></div>` +
    `${groups}</div></details></nav>`
  );
}

function sampleBlock(id) {
  const samples = SAMPLES[id];
  if (!samples) return '';
  const items = samples
    .map(
      (s) =>
        `<li><a href="${s.file}"${s.file.endsWith('.bib') ? ' download' : ''}>${esc(s.name)}</a>: ${esc(s.what)}</li>`,
    )
    .join('');
  return `<aside class="example-files" aria-label="Files for this example"><p><strong>Files for this example</strong></p><ul>${items}</ul></aside>`;
}

/** Every guide page, plus the index of the guide. */
export function guidePages({ articles, text, images, pictures }) {
  const byPlace = new Map();
  for (const image of images) {
    const places = [{ article: image.article, section: image.section }, ...(image.also ?? [])];
    for (const p of places) {
      const key = `${p.article}/${p.section}`;
      byPlace.set(key, [...(byPlace.get(key) ?? []), image.name]);
    }
  }
  const out = [];
  const entries = [];

  articles.forEach((article, index) => {
    let firstTaken = false;
    const isFirstPicture = { take: () => (firstTaken ? false : ((firstTaken = true), true)) };
    const title = text(article.titleKey);
    const sections = article.sections.map((s) =>
      sectionHtml(article, s, text, pictures, byPlace, isFirstPicture),
    );
    const prev = articles[index - 1];
    const next = articles[index + 1];
    const nav =
      `<nav class="article-nav" aria-label="Next and previous pages">` +
      (prev
        ? `<a class="prev" href="${guideUrl(prev.id)}"><small>Previous</small>${esc(text(prev.titleKey))}</a>`
        : '<span></span>') +
      (next
        ? `<a class="next" href="${guideUrl(next.id)}"><small>Next</small>${esc(text(next.titleKey))}</a>`
        : '') +
      `</nav>`;
    const firstParagraph = text(article.sections[0].paragraphKeys[0]);
    const faq = article.id === 'faq';
    const bodyHtml = faq
      ? sections
          .map((s, i) => {
            const q = esc(text(article.sections[i].headingKey));
            const inner = s.html.replace(/^<section[^>]*><h2[\s\S]*?<\/h2>/, '').replace(/<\/section>$/, '');
            return `<details class="faq-item" id="${s.id}"><summary class="faq-summary">${q}</summary><div class="faq-content">${inner}</div></details>`;
          })
          .join('')
      : sections.map((s) => s.html).join('');
    const body = `<main id="main" class="page-container"><div class="guide">${toc(articles, text, article.id)}
<article class="article"><p class="doc-meta"><a href="/guide/">Guide</a></p><h1>${esc(title)}</h1>
${sampleBlock(article.id)}${bodyHtml}${nav}${editLine(SOURCE)}</article></div></main>`;
    out.push({
      path: guideUrl(article.id),
      html: page({
        path: guideUrl(article.id),
        title,
        description: firstParagraph.slice(0, 200),
        body,
        scripts: ['/assets/js/search.js', '/assets/js/zoom.js'],
      }),
    });
    sections.forEach((s, i) => {
      entries.push({
        url: `${guideUrl(article.id)}#${s.id}`,
        title,
        heading: s.heading,
        text: s.body,
      });
      void i;
    });
  });

  const cards = GROUPS.map(([key, label]) => {
    const list = articles
      .filter((a) => a.group === key)
      .map(
        (a) =>
          `<li><a href="${guideUrl(a.id)}"><strong>${esc(text(a.titleKey))}</strong>` +
          `<span>${esc(text(a.sections[0].paragraphKeys[0]).slice(0, 110))}…</span></a></li>`,
      )
      .join('');
    return `<h2>${label}</h2><ul class="guide-cards">${list}</ul>`;
  }).join('');
  const indexBody = `<main id="main" class="page-container"><div class="guide">${toc(articles, text, '')}
<article class="article"><h1>How to use Notebarn</h1>
<p class="summary">A step-by-step guide to the whole app. It works with the network off, like Notebarn itself, and every picture is a real screenshot.</p>
${cards}
<h2>Help build it</h2><p>The guide is part of the source code. <a href="${REPO_URL}/blob/main/CONTRIBUTING.md" rel="noopener">The contributor guide</a> explains how to fix a page, add a picture or translate it.</p>
${editLine('packages/guide-content/src/articles.ts')}</article></div></main>`;
  out.push({
    path: '/guide/',
    file: 'guide/index.html',
    html: page({
      path: '/guide/',
      title: 'How to use Notebarn',
      description:
        'A step-by-step guide to Notebarn: your library, reading, notes, the canvas, citations, checking references, backups and your own AI key.',
      body: indexBody,
      scripts: ['/assets/js/search.js', '/assets/js/zoom.js'],
    }),
  });
  return { pages: out, entries };
}
