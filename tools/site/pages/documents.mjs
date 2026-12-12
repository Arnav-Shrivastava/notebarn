// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Pages whose words come from files of the repository: the download page (README.md and
// INSTALL.md), the security page (SECURITY.md) and the software notice (TRADEMARK.md, LICENSE and
// the third-party notices). Each reads the file when the site is built, so the page and the file
// say the same thing.

import { CONTACT_EMAIL, RELEASES_LATEST_URL, REPO_URL, SECURITY_EMAIL } from '../config.mjs';
import { editLine } from '../lib/chrome.mjs';
import { figure } from '../lib/figure.mjs';
import { page } from '../lib/layout.mjs';
import { readBody, readSection, readWithoutTitle, render } from '../lib/markdown.mjs';

const md = (text, offset = 0) => render(text, { repoUrl: REPO_URL, headingOffset: offset });

export function downloadPage(pictures) {
  const intro = md(readBody('INSTALL.md', 'Install Notebarn'));
  const unsigned = md(readSection('README.md', 'Unsigned releases: what to expect'));
  const windows = md(readSection('INSTALL.md', 'Windows', { withHeading: true }));
  const macos = md(readSection('INSTALL.md', 'macOS', { withHeading: true }));
  const check = md(readSection('INSTALL.md', 'Check your download', { withHeading: true }));
  const source = md(readSection('INSTALL.md', 'Build from source', { withHeading: true }));
  const update = md(readSection('INSTALL.md', 'Update', { withHeading: true }));
  const uninstall = md(readSection('INSTALL.md', 'Uninstall', { withHeading: true }));
  const body = `<main id="main" class="page-container"><article class="doc"><div class="prose-measure">
<h1>Download and install</h1>
<p class="lead">Notebarn is free. There is no account and nothing to pay.</p>
<div class="os-grid">
  <div class="os-card"><h2>Windows</h2><p>Windows 10 (1809 or newer) or Windows 11, 64-bit. An installer, or a portable zip.</p>
    <a class="btn btn-primary" href="${RELEASES_LATEST_URL}" rel="noopener">Latest release for Windows</a></div>
  <div class="os-card"><h2>macOS</h2><p>macOS 10.15 or newer. The install steps for macOS are not written yet, because no one has tried a downloaded build on a Mac.</p>
    <a class="btn" href="${RELEASES_LATEST_URL}" rel="noopener">Latest release for macOS</a></div>
  <div class="os-card"><h2>Build from source</h2><p>The safest option. A program you build yourself opens without a warning.</p>
    <a class="btn" href="#build-from-source">Steps to build it</a></div>
</div>
<p class="muted">The buttons open the newest release on GitHub. Notebarn is a pre-release: until the first release is published, that page has no downloads, and the way to run Notebarn is to build it from source.</p>

<div class="callout" role="note" id="not-code-signed">
<h2 class="flush">Not code-signed</h2>
${unsigned}
</div>

${intro}
${figure(pictures, 'settings-about', { eager: true })}
${windows}
${macos}
${check}
${source}
${update}
${uninstall}
<p>The same steps are in <a href="${REPO_URL}/blob/main/INSTALL.md" rel="noopener">INSTALL.md</a> in the repository. This page is built from that file, so the two cannot disagree.</p>
${editLine('INSTALL.md')}
</div></article></main>`;
  return {
    path: '/download',
    html: page({
      path: '/download',
      title: 'Download and install',
      description:
        'Download Notebarn for Windows or macOS, or build it from source. Release builds are not code-signed: here is what to expect and how to check your download.',
      body,
    }),
  };
}

export function securityPage() {
  const text = readWithoutTitle('SECURITY.md');
  const body = `<main id="main" class="page-container"><article class="doc"><div class="prose-measure">
<h1>Report a security problem</h1>
<p class="lead">Write to <a href="mailto:${SECURITY_EMAIL}">${SECURITY_EMAIL}</a>. It forwards to the maintainer, and nobody can send mail from it.</p>
${md(text, 0)}
${editLine('SECURITY.md')}
</div></article></main>`;
  return {
    path: '/security',
    html: page({
      path: '/security',
      title: 'Report a security problem',
      description: 'How to report a security problem in Notebarn privately, what happens next and what is in scope.',
      body,
    }),
  };
}

export function noticePage() {
  const trademark = md(readWithoutTitle('TRADEMARK.md').replace(/^The code of Notebarn[^\n]*\n+/, ''), 0);
  const body = `<main id="main" class="page-container"><article class="doc"><div class="prose-measure">
<h1>Software notice</h1>
<p class="doc-meta">Written in plain language.</p>

<h2 id="license">License</h2>
<p>Notebarn is free software. You may use, study, change and share it under the terms of the <a href="${REPO_URL}/blob/main/LICENSE" rel="noopener">GNU General Public License, version 3 or (at your option) any later version</a>. The source code is at <a href="${REPO_URL}" rel="noopener">${REPO_URL.replace('https://', '')}</a>. If you share a changed version, the GPL says you must share its source under the same license.</p>
<p>The words on this website are part of the same repository and carry the same license unless a file says otherwise.</p>

<h2 id="warranty">As is, with no warranty</h2>
<p>Notebarn comes <strong>“as is”, with no warranty of any kind</strong>, to the extent the law allows. That means no promise that it works, that it is free of mistakes or that it suits your purpose. The authors are not liable for loss of data, lost work or any other damage that comes from using it. This is the GPL’s own wording (sections 15 and 16 of the license), in short.</p>
<p>Notebarn is a pre-release. Keep copies of anything you care about; <a href="/guide/backups">the guide explains backups</a>.</p>
<p>The reference checks, retraction notices and the pre-submission checklist flag things for you to look at. They are not a certificate that a reference is right or wrong, and AI answers can be wrong. You are responsible for what you publish.</p>

<h2 id="third-party">Third-party software</h2>
<p>Notebarn includes software from other people, each under its own license. The complete list, with every license text, is in <a href="${REPO_URL}/blob/main/THIRD_PARTY_LICENSES" rel="noopener">THIRD_PARTY_LICENSES</a>. It also ships in the installers and is shown in the app under Settings, About. <a href="${REPO_URL}/blob/main/THIRD_PARTY_NOTICES.md" rel="noopener">THIRD_PARTY_NOTICES.md</a> adds background on the parts that need it, such as the search model and the text recognition software.</p>
<p>Thank you to arXiv for use of its open access interoperability. Retraction data is made available by Crossref (the Retraction Watch database); see the app for its terms.</p>

<h2 id="trademark">Name and logo (trademark policy)</h2>
${trademark}

<h2 id="contact">Contact</h2>
<p>Questions about this notice: <a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>. Security problems: <a href="/security">report them privately</a>.</p>
${editLine('tools/site/pages/documents.mjs')}
</div></article></main>`;
  return {
    path: '/notice',
    html: page({
      path: '/notice',
      title: 'Software notice',
      description:
        'The Notebarn license (GPL-3.0-or-later), no warranty, third-party notices and the name and logo policy, in plain language.',
      body,
    }),
  };
}
