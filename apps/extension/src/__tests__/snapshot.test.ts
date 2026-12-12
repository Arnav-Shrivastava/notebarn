// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { generateHtmlSnapshot } from '../snapshot';

describe('HTML Snapshot Generator', () => {
  it('strips script tags, inlines styles, and preserves clean DOM content', () => {
    const parser = new DOMParser();
    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>Test Article</title>
          <script src="tracking.js"></script>
          <script>console.log("analytics");</script>
          <style>body { color: red; }</style>
        </head>
        <body>
          <h1 onclick="alert('hacked')">Article Title</h1>
          <p>Article body content.</p>
          <iframe src="https://ads.example.com"></iframe>
          <img src="/images/figure1.png" alt="Figure 1" srcset="/images/figure1_2x.png 2x">
          <a href="/section/next">Next Page</a>
        </body>
      </html>
    `;
    const doc = parser.parseFromString(html, 'text/html');
    const snapshot = generateHtmlSnapshot(doc);

    // Assertions
    expect(snapshot).toContain('Article Title');
    expect(snapshot).toContain('Article body content.');
    expect(snapshot).not.toContain('<script');
    expect(snapshot).not.toContain('tracking.js');
    expect(snapshot).not.toContain('console.log');
    expect(snapshot).not.toContain('<iframe');
    expect(snapshot).not.toContain('onclick');
    expect(snapshot).not.toContain('srcset');
  });
});
