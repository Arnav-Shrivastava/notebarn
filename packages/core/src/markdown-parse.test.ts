// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import type { DocNode } from './links';
import { type MarkdownOptions, markdownToDoc } from './markdown-parse';

const INLINE = new Set(['text', 'hardBreak', 'wikilink', 'mathInline', 'citation']);

/** Rules the editor's schema enforces, so a converted document can always be opened. */
function problems(node: DocNode, path = 'doc'): string[] {
  const out: string[] = [];
  const kids = node.content ?? [];
  if (node.type === 'text' && (node.text ?? '') === '') out.push(`${path}: empty text node`);
  if (node.type === 'paragraph') {
    for (const k of kids)
      if (!INLINE.has(k.type ?? '')) out.push(`${path}: ${k.type} inside a paragraph`);
  }
  if (node.type === 'heading') {
    for (const k of kids)
      if (!INLINE.has(k.type ?? '')) out.push(`${path}: ${k.type} inside a heading`);
  }
  if (node.type === 'listItem' || node.type === 'taskItem') {
    if (kids[0]?.type !== 'paragraph')
      out.push(`${path}: list item does not start with a paragraph`);
  }
  if (node.type === 'bulletList' || node.type === 'orderedList') {
    for (const k of kids)
      if (k.type !== 'listItem') out.push(`${path}: ${k.type} directly in a list`);
  }
  if (node.type === 'taskList') {
    for (const k of kids)
      if (k.type !== 'taskItem') out.push(`${path}: ${k.type} directly in a task list`);
  }
  if (node.type === 'tableRow') {
    for (const k of kids) {
      if (k.type !== 'tableCell' && k.type !== 'tableHeader')
        out.push(`${path}: ${k.type} in a table row`);
    }
  }
  if ((node.type === 'tableCell' || node.type === 'tableHeader') && kids.length === 0) {
    out.push(`${path}: empty table cell`);
  }
  if ((node.type === 'blockquote' || node.type === 'callout') && kids.length === 0) {
    out.push(`${path}: empty ${node.type}`);
  }
  kids.forEach((k, i) => {
    out.push(...problems(k, `${path}>${k.type}[${i}]`));
  });
  return out;
}

const first = (md: string, options?: MarkdownOptions) =>
  markdownToDoc(md, options).content?.[0] as DocNode;
const textOf = (node: DocNode): string => node.text ?? (node.content ?? []).map(textOf).join('');

describe('markdownToDoc: blocks', () => {
  it('turns an empty input into one empty paragraph', () => {
    expect(markdownToDoc('')).toEqual({ type: 'doc', content: [{ type: 'paragraph' }] });
  });

  it('reads headings, capping the level at 3', () => {
    const doc = markdownToDoc('# One\n\n#### Four');
    expect(doc.content?.map((n) => n.attrs?.level)).toEqual([1, 3]);
    expect(textOf(doc.content?.[1] as DocNode)).toBe('Four');
  });

  it('reads bullet, numbered and task lists, with nesting', () => {
    const md = [
      '- a',
      '  - a1',
      '  - a2',
      '- b',
      '',
      '1. one',
      '2. two',
      '',
      '- [ ] todo',
      '- [x] done',
    ].join('\n');
    const doc = markdownToDoc(md);
    expect(doc.content?.map((n) => n.type)).toEqual(['bulletList', 'orderedList', 'taskList']);
    const bullets = doc.content?.[0] as DocNode;
    expect(bullets.content).toHaveLength(2);
    expect(bullets.content?.[0]?.content?.map((n) => n.type)).toEqual(['paragraph', 'bulletList']);
    const tasks = doc.content?.[2] as DocNode;
    expect(tasks.content?.map((t) => t.attrs?.checked)).toEqual([false, true]);
    expect(problems(doc)).toEqual([]);
  });

  it('reads a table with a header row and pads short rows', () => {
    const doc = markdownToDoc('| A | B |\n|---|---|\n| 1 | 2 |\n| 3 |');
    const table = doc.content?.[0] as DocNode;
    expect(table.type).toBe('table');
    expect(table.content?.map((r) => r.content?.length)).toEqual([2, 2, 2]);
    expect(table.content?.[0]?.content?.[0]?.type).toBe('tableHeader');
    expect(problems(doc)).toEqual([]);
  });

  it('reads code fences and turns mermaid into a diagram block', () => {
    const doc = markdownToDoc(
      '```python\nprint(1)\n```\n\n```mermaid\nflowchart LR\n  A --> B\n```',
    );
    expect(doc.content?.[0]).toEqual({
      type: 'codeBlock',
      attrs: { language: 'python' },
      content: [{ type: 'text', text: 'print(1)' }],
    });
    expect(doc.content?.[1]?.type).toBe('mermaidBlock');
    expect(doc.content?.[1]?.attrs?.source).toContain('A --> B');
  });

  it('reads display math on one line or several', () => {
    const doc = markdownToDoc('$$E = mc^2$$\n\n$$\n\\int_0^1 x\\,dx\n$$');
    expect(doc.content?.map((n) => n.type)).toEqual(['mathBlock', 'mathBlock']);
    expect(doc.content?.[0]?.attrs?.latex).toBe('E = mc^2');
    expect(doc.content?.[1]?.attrs?.latex).toBe('\\int_0^1 x\\,dx');
  });

  it('reads quotes, rules and Obsidian callouts', () => {
    const doc = markdownToDoc('> a quote\n\n---\n\n> [!warning] Careful\n> Do not do this');
    expect(doc.content?.map((n) => n.type)).toEqual(['blockquote', 'horizontalRule', 'callout']);
    const callout = doc.content?.[2] as DocNode;
    expect(callout.attrs?.icon).toBe('⚠️');
    expect(textOf(callout)).toContain('Careful');
    expect(textOf(callout)).toContain('Do not do this');
    expect(problems(doc)).toEqual([]);
  });

  it('keeps line breaks inside a paragraph', () => {
    const para = first('line one\nline two');
    expect(para.content?.map((n) => n.type)).toEqual(['text', 'hardBreak', 'text']);
  });
});

describe('markdownToDoc: inline', () => {
  it('reads bold, italic, strike, code and combinations', () => {
    const para = first('**b** *i* ~~s~~ `c` ***both***');
    const marks = (para.content ?? [])
      .filter((n) => n.marks)
      .map((n) => n.marks?.map((m) => m.type).sort());
    expect(marks).toEqual([['bold'], ['italic'], ['strike'], ['code'], ['bold', 'italic']]);
  });

  it('does not read snake_case or a price as formatting or math', () => {
    expect(textOf(first('use my_variable_name here'))).toBe('use my_variable_name here');
    const para = first('it costs $5 and then $6');
    expect(para.content?.some((n) => n.type === 'mathInline')).toBe(false);
  });

  it('reads inline math', () => {
    const para = first('Energy is $E = mc^2$ here');
    expect(para.content?.find((n) => n.type === 'mathInline')?.attrs?.latex).toBe('E = mc^2');
  });

  it('honours backslash escapes', () => {
    expect(textOf(first('a \\*not bold\\* b'))).toBe('a *not bold* b');
  });

  it('keeps web links as links and leaves unresolved relative links as text, reporting them', () => {
    const seen: string[] = [];
    const para = first('[site](https://example.org) and [gone](missing/page.md)', {
      onUnresolved: (kind, target) => seen.push(`${kind}:${target}`),
    });
    const link = para.content?.find((n) => n.marks?.some((m) => m.type === 'link'));
    expect(link?.marks?.[0]?.attrs?.href).toBe('https://example.org');
    expect(textOf(para)).toContain('gone');
    expect(seen).toEqual(['link:missing/page.md']);
  });

  it('never makes a link from a dangerous address', () => {
    const para = first('[x](javascript:alert(1))');
    expect(JSON.stringify(para)).not.toContain('javascript');
  });

  it('turns resolved links and wikilinks into page links', () => {
    const resolvePage: MarkdownOptions['resolvePage'] = (target) =>
      target === 'Other note' || target === 'sub/Other%20note.md'
        ? { id: 'page-9', label: 'Other note' }
        : null;
    const wiki = first('see [[Other note]] and [[Other note|that one]]', { resolvePage });
    const links = (wiki.content ?? []).filter((n) => n.type === 'wikilink');
    expect(links.map((l) => [l.attrs?.targetId, l.attrs?.label])).toEqual([
      ['page-9', 'Other note'],
      ['page-9', 'that one'],
    ]);
    const md = first('go to [Other note](sub/Other%20note.md)', { resolvePage });
    expect(md.content?.some((n) => n.type === 'wikilink')).toBe(true);
  });

  it('keeps an unresolved wikilink as its text and reports it', () => {
    const seen: string[] = [];
    const para = first('see [[Nowhere#Heading|label]]', {
      onUnresolved: (k, t) => seen.push(`${k}:${t}`),
    });
    expect(textOf(para)).toBe('see label');
    expect(seen).toEqual(['wikilink:Nowhere']);
  });
});

describe('markdownToDoc: images and files', () => {
  const resolveImage = (src: string) =>
    src.endsWith('.png') ? `data:image/png;base64,${src}` : null;

  it('makes a standalone image an image block', () => {
    const doc = markdownToDoc('![diagram](figs/a.png)', { resolveImage });
    expect(doc.content?.[0]?.type).toBe('imageBlock');
    expect(doc.content?.[0]?.attrs?.alt).toBe('diagram');
  });

  it('splits an image out of a paragraph so the document stays valid', () => {
    const doc = markdownToDoc('before ![d](a.png) after', { resolveImage });
    expect(doc.content?.map((n) => n.type)).toEqual(['paragraph', 'imageBlock', 'paragraph']);
    expect(problems(doc)).toEqual([]);
  });

  it('handles an image alone in a list item and in a table cell', () => {
    const doc = markdownToDoc('- ![d](a.png)\n\n| A |\n|---|\n| ![d](a.png) |', { resolveImage });
    expect(problems(doc)).toEqual([]);
  });

  it('reports an image it cannot find and keeps its text', () => {
    const seen: string[] = [];
    const doc = markdownToDoc('![the chart](missing.jpg)', {
      resolveImage,
      onUnresolved: (k, t) => seen.push(`${k}:${t}`),
    });
    expect(seen).toEqual(['image:missing.jpg']);
    expect(textOf(doc.content?.[0] as DocNode)).toBe('the chart');
  });

  it('embeds an Obsidian image and reports a note embed', () => {
    const seen: string[] = [];
    const doc = markdownToDoc('![[photo.png]]\n\n![[Some note]]', {
      resolveImage,
      onUnresolved: (k, t) => seen.push(`${k}:${t}`),
    });
    expect(doc.content?.[0]?.type).toBe('imageBlock');
    expect(seen).toEqual(['embed:Some note']);
  });
});

describe('markdownToDoc: robustness', () => {
  it('always produces a valid document, whatever the input', () => {
    const samples = [
      '',
      '#',
      '- ',
      '|||',
      '> ',
      '```',
      '$$',
      '* * *',
      '[](',
      '![]()',
      '1. a\n   - b\n      - c\n         - d',
      '- a\n\n\n  indented\n- b',
      '**unclosed bold',
      '[[',
      '> [!note]',
      '| a | b |\n|--|--|\n',
      '\t\t- tabbed list',
      '😀 **émoji** and ünïcode — dashes',
    ];
    for (const sample of samples) {
      const doc = markdownToDoc(sample);
      expect(problems(doc), JSON.stringify(sample)).toEqual([]);
    }
  });

  it('handles a large document quickly', () => {
    const body = Array.from(
      { length: 2000 },
      (_, i) =>
        `## Section ${i}\n\nSome *text* with a [link](https://x.org) and $m$.\n\n- item\n- item`,
    ).join('\n\n');
    const started = performance.now();
    const doc = markdownToDoc(body);
    const ms = performance.now() - started;
    expect(doc.content?.length).toBe(6000);
    expect(ms).toBeLessThan(3000);
  });
});
