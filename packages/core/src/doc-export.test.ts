// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { docToHtml, docToMarkdown } from './doc-export';
import type { DocNode } from './links';
import { markdownToDoc } from './markdown-parse';

const p = (...content: DocNode[]): DocNode => ({ type: 'paragraph', content });
const t = (text: string, marks?: { type: string; attrs?: Record<string, unknown> }[]): DocNode => ({
  type: 'text',
  text,
  ...(marks ? { marks } : {}),
});
const doc = (...content: DocNode[]): DocNode => ({ type: 'doc', content });

describe('docToMarkdown', () => {
  it('writes headings, formatting, links and a title', () => {
    const md = docToMarkdown(
      doc(
        { type: 'heading', attrs: { level: 2 }, content: [t('Methods')] },
        p(
          t('bold', [{ type: 'bold' }]),
          t(' and '),
          t('site', [{ type: 'link', attrs: { href: 'https://example.org' } }]),
        ),
      ),
      { title: 'My page' },
    );
    expect(md).toBe('# My page\n\n## Methods\n\n**bold** and [site](https://example.org)\n');
  });

  it('nests lists and task lists', () => {
    const md = docToMarkdown(
      doc(
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [
                p(t('a')),
                { type: 'bulletList', content: [{ type: 'listItem', content: [p(t('a1'))] }] },
              ],
            },
            { type: 'listItem', content: [p(t('b'))] },
          ],
        },
        {
          type: 'taskList',
          content: [{ type: 'taskItem', attrs: { checked: true }, content: [p(t('done'))] }],
        },
      ),
    );
    expect(md).toContain('- a\n  - a1\n- b');
    expect(md).toContain('- [x] done');
  });

  it('turns page links into relative links when the page is in the export, and text when not', () => {
    const d = doc(
      p({ type: 'wikilink', attrs: { targetId: 'p1', label: 'Other page' } }, t(' and '), {
        type: 'wikilink',
        attrs: { targetId: 'gone', label: 'Missing' },
      }),
    );
    const md = docToMarkdown(d, {
      pageHref: (id) => (id === 'p1' ? '../Notes/Other page.md' : null),
    });
    expect(md).toContain('[Other page](../Notes/Other%20page.md)');
    expect(md).toContain('and Missing');
  });

  it('writes embedded images out as files and links them', () => {
    const d = doc({
      type: 'imageBlock',
      attrs: { src: 'data:image/png;base64,AAAA', alt: 'chart', caption: 'Figure one' },
    });
    const md = docToMarkdown(d, {
      assetHref: (src, name) => (src.startsWith('data:') ? `assets/${name}.png` : src),
    });
    expect(md).toContain('![chart](assets/chart.png)');
    expect(md).toContain('*Figure one*');
  });

  it('keeps research content: math, citations and footnotes', () => {
    const d = doc(
      p(
        t('Cited '),
        { type: 'citation', attrs: { fallbackLabel: 'Fowler, 2012' } },
        t(' with '),
        { type: 'mathInline', attrs: { latex: 'x^2' } },
        { type: 'footnoteRef', attrs: { text: 'A note' } },
      ),
    );
    const md = docToMarkdown(d);
    expect(md).toContain('(Fowler, 2012)');
    expect(md).toContain('$x^2$');
    expect(md).toContain('[^1]');
    expect(md).toContain('[^1]: A note');
  });

  it('round-trips: Markdown converted to a document and back keeps its structure', () => {
    const source =
      '## Title\n\nSome *emphasis* and a [link](https://x.org).\n\n- one\n- two\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n```js\nconst a = 1;\n```\n';
    const back = docToMarkdown(markdownToDoc(source));
    expect(back).toContain('## Title');
    expect(back).toContain('*emphasis*');
    expect(back).toContain('[link](https://x.org)');
    expect(back).toContain('- one\n- two');
    expect(back).toContain('| A | B |');
    expect(back).toContain('```js\nconst a = 1;\n```');
  });
});

describe('docToHtml', () => {
  it('writes a complete page with escaped text', () => {
    const html = docToHtml(doc(p(t('<script>alert(1)</script> & more'))), {
      title: 'A <b>title</b>',
    });
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; more');
    expect(html).toContain('<title>A &lt;b&gt;title&lt;/b&gt;</title>');
    expect(html).not.toContain('<script>');
  });

  it('never writes a script address as a link', () => {
    const html = docToHtml(
      doc(p(t('x', [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }]))),
    );
    expect(html).not.toContain('javascript:');
  });

  it('writes lists, tables and page links', () => {
    const html = docToHtml(
      doc(
        { type: 'orderedList', content: [{ type: 'listItem', content: [p(t('one'))] }] },
        {
          type: 'table',
          content: [
            { type: 'tableRow', content: [{ type: 'tableHeader', content: [p(t('H'))] }] },
            { type: 'tableRow', content: [{ type: 'tableCell', content: [p(t('c'))] }] },
          ],
        },
        p({ type: 'wikilink', attrs: { targetId: 'p1', label: 'Other' } }),
      ),
      { pageHref: () => 'other.html' },
    );
    expect(html).toContain('<ol>');
    expect(html).toContain('<th>H</th>');
    expect(html).toContain('<td>c</td>');
    expect(html).toContain('<a href="other.html">Other</a>');
  });
});
