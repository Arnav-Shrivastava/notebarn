// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The privacy page. The host table is read from the app's source (lib/hosts.mjs) and the claims
// come from privacy-claims.mjs, where each one names the code that makes it true.

import { CONTACT_EMAIL, REPO_URL, SECURITY_EMAIL } from '../config.mjs';
import { editLine } from '../lib/chrome.mjs';
import { esc } from '../lib/html.mjs';
import { readHosts } from '../lib/hosts.mjs';
import { page } from '../lib/layout.mjs';
import { CLAIMS } from '../privacy-claims.mjs';

const claim = (id) => {
  const c = CLAIMS.find((x) => x.id === id);
  if (!c) throw new Error(`no privacy claim ${id}`);
  return (
    `<p data-claim="${id}">${c.html} ` +
    `<a class="muted" href="${REPO_URL}/blob/main/docs/legal/privacy-claims.md#claims" ` +
    `rel="noopener" title="Where this is true in the code">${id}</a></p>`
  );
};

function when(host) {
  if (host.automatic) return `When you press a button, or by the automatic check “${esc(host.automatic)}”, which is off until you turn it on.`;
  if (host.switchKind === 'AiSettings') return 'When you start an AI action, after you turn AI on and approve what will be sent.';
  return 'Only when you press a button that needs it.';
}

export function privacyPage() {
  const hosts = readHosts();
  const rows = hosts
    .map(
      (h) =>
        `<tr><td><strong>${esc(h.name)}</strong><br><code>${esc(h.host)}</code></td>` +
        `<td>${esc(h.used)}</td><td>${esc(h.sent)}</td><td>${when(h)}</td></tr>`,
    )
    .join('');
  const body = `<main id="main" class="page-container"><article class="doc">
<div class="prose-measure">
<h1>Privacy</h1>
<p class="doc-meta">This page describes the app version in the repository it was built from. Every statement is backed by code: <a href="${REPO_URL}/blob/main/docs/legal/privacy-claims.md" rel="noopener">see the list of claims and the files behind them</a>.</p>
<p class="lead">Notebarn keeps your work on your computer. It collects nothing, has no account and runs no server. This page lists the few internet requests it can make, what each sends, and who receives it.</p>

<h2 id="summary">In short</h2>
${claim('P-01')}
${claim('P-12')}
${claim('P-04')}

<h2 id="hosts">Every internet host Notebarn can contact</h2>
${claim('P-02')}
${claim('P-03')}
</div>
<div class="table-wrap" role="region" aria-label="Hosts Notebarn can contact" tabindex="0"><table>
<thead><tr><th scope="col">Service</th><th scope="col">What it is for</th><th scope="col">What is sent</th><th scope="col">When</th></tr></thead>
<tbody>${rows}</tbody></table></div>
<div class="prose-measure">
<p class="muted">Each service sees your network address, as every web server does. Notebarn adds no cookies and no identifier of its own to any request.</p>

<h2 id="lookups">Scholarly services</h2>
${claim('P-05')}
${claim('P-06')}
${claim('P-07')}
${claim('P-15')}

<h2 id="updates">Update checks</h2>
${claim('P-08')}

<h2 id="ai">AI, with your own key</h2>
${claim('P-09')}
${claim('P-10')}
${claim('P-11')}
<p>The AI provider handles what you send under its own terms and privacy policy. Notebarn cannot change those. Read them before you turn AI on.</p>

<h2 id="local">What stays on your computer</h2>
<p>Your library, notes, pages, canvases, highlights, PDFs, backups and settings are files on your computer. Your OpenAI key is in your password store. Notebarn does not copy any of them anywhere. Because there is no sync, a lost or broken disk loses them unless you kept a copy elsewhere: <a href="/guide/backups">copy your backups to another disk</a> from time to time.</p>
${claim('P-13')}
${claim('P-14')}

<h2 id="website">This website</h2>
${claim('P-16')}
${claim('P-17')}
<p>Mail to <a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a> and <a href="mailto:${SECURITY_EMAIL}">${SECURITY_EMAIL}</a> is forwarded to the maintainer’s own mailbox. Write only what you are happy for the maintainer to read, and never include a key or a password.</p>

<h2 id="rights">Your rights over your data</h2>
<p>The project holds no data about you, so there is nothing for it to export, correct or delete. Your data is in your own files, which you can export or delete at any time.</p>

<h2 id="changes">Changes to this page</h2>
<p>The page is part of the source code, so every change is in the public history of the repository. A change to what the app sends is a change to the code, and the tests listed above fail until this page is updated too.</p>
${editLine('tools/site/privacy-claims.mjs')}
</div></article></main>`;
  return {
    path: '/privacy',
    html: page({
      path: '/privacy',
      title: 'Privacy',
      description:
        'Notebarn collects nothing and has no server. Every internet host it can contact, what each receives, and where each statement is true in the code.',
      body,
    }),
  };
}
