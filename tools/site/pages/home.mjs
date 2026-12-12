// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The home page, and the "not found" page.

import { APP_VERSION, RELEASES_LATEST_URL, REPO_URL, SUPPORT_URL } from '../config.mjs';
import { editLine } from '../lib/chrome.mjs';
import { figure } from '../lib/figure.mjs';
import { esc } from '../lib/html.mjs';
import { page } from '../lib/layout.mjs';

export function homePage(pictures) {
  const support = SUPPORT_URL
    ? `<p class="muted">Notebarn is made by volunteers. <a href="${esc(SUPPORT_URL)}" rel="noopener">Support the project</a> if it helps you. Nothing in the app depends on it.</p>`
    : '';
  const body = `<main id="main">
<section class="hero page-container">
  <h1>Read, note, write and cite in one place.</h1>
  <p class="lede">Notebarn is a free desktop app for students and researchers: a reference manager, a PDF reader, notes and databases, and a visual canvas. It works offline, it is open source and it needs no account.</p>
  <div class="btn-row">
    <a class="btn btn-primary" href="/download">Download for Windows or macOS</a>
    <a class="btn" href="${REPO_URL}" rel="noopener">View the source on GitHub</a>
  </div>
  <p class="fine">Pre-release, version ${esc(APP_VERSION)}. Release builds are not code-signed, so <a href="/download#not-code-signed">read what to expect</a> before you install. Prefer to build it yourself? <a href="/download#build-from-source">Here is how</a>.</p>
  <div class="hero-shot">${figure(pictures, 'library-overview', { eager: true, caption: false })}</div>
  <ul class="facts">
    <li><strong>Free</strong><span>Nothing to pay, now or later. No ads, no trial.</span></li>
    <li><strong>Offline</strong><span>Your library is files on your computer. It works with the network off.</span></li>
    <li><strong>Open source</strong><span>GPL-3.0-or-later. Read it, change it, fork it.</span></li>
    <li><strong>No account</strong><span>No registration, no sync, no tracking, no server of ours.</span></li>
  </ul>
</section>

<section class="band"><div class="page-container">
  <h2>Bring your library with you</h2>
  <p class="lead">Moving from Zotero should not mean starting again. Import a Zotero folder, BibTeX, RIS, CSL-JSON, EndNote XML or a list of DOIs, check the summary of what was found, and only then add it.</p>
  <div class="split">
    <div>
      <ul>
        <li>The import shows what it found before it changes anything.</li>
        <li>Collections, tags, authors and notes come with your references.</li>
        <li>Duplicates are skipped, and a merge can be undone.</li>
      </ul>
      <p class="mt"><a href="/guide/example-zotero">Follow the worked example, with a sample file</a></p>
    </div>
    ${figure(pictures, 'zotero-wizard-summary', { caption: false })}
  </div>
</div></section>

<section class="band"><div class="page-container">
  <h2>Write with citations that keep up</h2>
  <p class="lead">Type a slash, pick a paper from your library, and the citation and the bibliography are made for you, in APA, MLA, Chicago, IEEE and the other styles you would use. Switch the style and everything changes together. Export to Word, PDF or Markdown.</p>
  <div class="split reverse">
    <div>
      <ul>
        <li>Many citation styles are built in, so it works offline.</li>
        <li>A manuscript panel tracks sections, word goals and the sources you cited.</li>
        <li>The reference checker flags details that differ, a missing record, or a retraction notice for you to look at. It never claims a reference is right or wrong.</li>
      </ul>
      <p class="mt"><a href="/guide/example-review">Write a short literature review, step by step</a></p>
    </div>
    ${figure(pictures, 'citations-insert', { caption: false })}
  </div>
</div></section>

<section class="band"><div class="page-container">
  <h2>Read, highlight and think in space</h2>
  <p class="lead">Read PDFs in the app, highlight and add notes, and pull the passages onto a canvas next to your own ideas.</p>
  <div class="split">
    ${figure(pictures, 'reader-highlight', { caption: false })}
    ${figure(pictures, 'canvas-connect', { caption: false })}
  </div>
  <p class="mt"><a href="/guide/reading">Reading and highlighting</a> · <a href="/guide/canvas">The canvas</a> · <a href="/guide/writing">Notes and databases</a></p>
</div></section>

<section class="band"><div class="page-container">
  <h2>AI is optional and uses your own key</h2>
  <p class="lead">With no key, AI is off and nothing else changes. If you add your own OpenAI key, Notebarn talks to OpenAI directly from your computer. The key stays in your system’s password store. Before any text of yours is sent, you see exactly what will be sent, and you can switch AI off for a whole workspace or for one document.</p>
  <div class="split reverse">
    <p><a href="/guide/ai">How AI works in Notebarn</a><br><a href="/privacy#ai">What the privacy page says about AI</a></p>
    ${figure(pictures, 'ai-settings', { caption: false })}
  </div>
</div></section>

<section class="band"><div class="page-container">
  <h2>Your data stays yours</h2>
  <p class="lead">Notebarn makes a backup every day, you can export the whole library, and the privacy page lists every internet request the app can make, generated from the source code. Questions? <a href="/guide/faq">Read the short FAQ</a>.</p>
  <div class="btn-row mt">
    <a class="btn btn-primary" href="/download">Download and install</a>
    <a class="btn" href="/guide/">Read the guide</a>
    <a class="btn" href="/privacy">Read the privacy page</a>
    <a class="btn" href="${RELEASES_LATEST_URL}" rel="noopener">Latest release on GitHub</a>
  </div>
  ${support}
  ${editLine('tools/site/pages/home.mjs')}
</div></section>
</main>`;
  return {
    path: '/',
    file: 'index.html',
    html: page({
      path: '/',
      title: 'Notebarn: a free, offline, open source workspace for reading, notes and citations',
      description:
        'Notebarn is a free, open source desktop app for students and researchers: reference manager, PDF reader, notes, databases and canvas. Works offline, no account, AI optional with your own key.',
      body,
    }),
  };
}

export function notFoundPage() {
  const body = `<main id="main" class="page-container"><div class="doc prose-measure">
<h1>That page is not here</h1>
<p class="lead">The address may have changed. Try the <a href="/">home page</a>, the <a href="/guide/">guide</a> or the <a href="/download">download page</a>.</p></div></main>`;
  return {
    path: '/404',
    file: '404.html',
    html: page({ path: '/404', title: 'Page not found', description: 'Page not found.', body, noindex: true }),
  };
}
