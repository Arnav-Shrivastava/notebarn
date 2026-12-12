// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The frame every page of the website shares: head, header, footer. Plain HTML and one small
// stylesheet, no framework, and nothing loaded from another site.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  APP_VERSION,
  CONTACT_EMAIL,
  REPO_URL,
  SECURITY_EMAIL,
  SITE_DIR,
  SITE_URL,
  SUPPORT_URL,
} from '../config.mjs';
import { esc } from './html.mjs';

const versions = new Map();

/** An address under /assets with a version in it, so a changed file is never served stale. */
export function asset(href) {
  if (!versions.has(href)) {
    const file = path.join(SITE_DIR, href);
    const hash = crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex').slice(0, 8);
    versions.set(href, hash);
  }
  return `${href}?v=${versions.get(href)}`;
}

const THEME_ICONS = `
<svg class="theme-icon-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>
<svg class="theme-icon-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>
<svg class="theme-icon-system" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="20" height="14" x="2" y="3" rx="2"/><line x1="8" x2="16" y1="21" y2="21"/><line x1="12" x2="12" y1="17" y2="21"/></svg>`;

const LOGO = `<svg class="logo-mark" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20.5V10.5L7.5 6L12 3.5L16 6L20 10.5V20.5H4Z"/><path d="M16 6V10.5H20"/><path d="M9.5 20.5V15C9.5 13.6 10.6 12.5 12 12.5C13.4 12.5 14.5 13.6 14.5 15V20.5"/></svg>`;

const NAV = [
  ['/guide/', 'Guide'],
  ['/download', 'Download'],
  ['/privacy', 'Privacy'],
];

function header(current) {
  const links = NAV.map(
    ([href, label]) =>
      `<a href="${href}"${current.startsWith(href) && href !== '/' ? ' aria-current="page"' : ''}>${label}</a>`,
  ).join('');
  return `<header class="site-header">
  <div class="page-container header-inner">
    <a class="brand" href="/" aria-label="Notebarn home">${LOGO}<span>Notebarn</span></a>
    <nav class="header-nav" aria-label="Main">${links}<a href="${REPO_URL}" rel="noopener">GitHub</a></nav>
    <button id="theme-toggle" type="button" class="icon-button" aria-label="Theme: system">${THEME_ICONS}</button>
    <details class="nav-menu">
      <summary class="icon-button" aria-label="Menu"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></summary>
      <nav class="nav-menu-list" aria-label="Mobile">${links}<a href="${REPO_URL}" rel="noopener">GitHub</a></nav>
    </details>
  </div>
</header>`;
}

function footer() {
  const support = SUPPORT_URL
    ? `<li><a href="${esc(SUPPORT_URL)}" rel="noopener">Support the project</a></li>`
    : '';
  return `<footer class="site-footer">
  <div class="page-container footer-grid">
    <div>
      <p class="footer-title">Notebarn</p>
      <p>Free, offline and open source. No account.</p>
      <p class="muted">Version ${esc(APP_VERSION)} (pre-release)</p>
    </div>
    <nav aria-label="Product"><p class="footer-title">Product</p><ul>
      <li><a href="/download">Download and install</a></li>
      <li><a href="/guide/">User guide</a></li>
      <li><a href="/guide/faq">Questions and answers</a></li>
      <li><a href="${REPO_URL}/releases" rel="noopener">Releases</a></li>
    </ul></nav>
    <nav aria-label="Project"><p class="footer-title">Project</p><ul>
      <li><a href="${REPO_URL}" rel="noopener">Source code</a></li>
      <li><a href="${REPO_URL}/blob/main/CONTRIBUTING.md" rel="noopener">Contributor guide</a></li>
      <li><a href="${REPO_URL}/blob/main/GOVERNANCE.md" rel="noopener">Governance</a></li>
      ${support}
    </ul></nav>
    <nav aria-label="Legal and contact"><p class="footer-title">Legal and contact</p><ul>
      <li><a href="/privacy">Privacy</a></li>
      <li><a href="/notice">Software notice</a></li>
      <li><a href="/security">Report a security problem</a></li>
      <li><a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a></li>
    </ul></nav>
  </div>
  <div class="page-container footer-base"><p>&copy; 2026 The Notebarn contributors. Notebarn is free software under the GNU GPL, version 3 or later, with no warranty.</p></div>
</footer>`;
}

/**
 * A whole page. `path` is the address (`/guide/library`), `source` the file in the repository
 * that a person edits to change it (the "Edit this page" link of a guide page).
 */
export function page({
  path: address,
  title,
  description,
  body,
  scripts = [],
  styles = [],
  noindex = false,
  ogImage = '/assets/img/og.png',
}) {
  const canonical = `${SITE_URL}${address === '/' ? '/' : address.replace(/\/$/, address.endsWith('/') && address !== '/' ? '/' : '')}`;
  const fullTitle = address === '/' ? title : `${title} · Notebarn`;
  return `<!DOCTYPE html>
<!-- SPDX-FileCopyrightText: 2026 The Notebarn contributors -->
<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Generated by pnpm build:site. Edit the source named on the page, not this file. -->
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(fullTitle)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${canonical}">
${noindex ? '<meta name="robots" content="noindex">\n' : ''}<meta name="theme-color" media="(prefers-color-scheme: light)" content="#ffffff">
<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#191918">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Notebarn">
<meta property="og:title" content="${esc(fullTitle)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${canonical}">
<meta property="og:image" content="${SITE_URL}${ogImage}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<link rel="alternate icon" href="/favicon.ico" sizes="32x32">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
<link rel="preload" href="/assets/fonts/inter-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
<script src="${asset('/assets/js/theme-init.js')}"></script>
<link rel="stylesheet" href="${asset('/assets/css/tokens.css')}">
<link rel="stylesheet" href="${asset('/assets/css/site.css')}">
${styles.map((href) => `<link rel="stylesheet" href="${asset(href)}">`).join('\n')}
<script defer src="${asset('/assets/js/theme.js')}"></script>
${scripts.map((src) => `<script defer src="${asset(src)}"></script>`).join('\n')}
</head>
<body>
<a href="#main" class="skip-link">Skip to main content</a>
${header(address)}
${body}
${footer()}
</body>
</html>
`;
}

export { SECURITY_EMAIL };
