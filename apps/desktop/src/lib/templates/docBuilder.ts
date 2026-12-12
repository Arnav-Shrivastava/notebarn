// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { DocMark, DocNode } from '@notebarn/core';

/** Small helpers that write page documents in the editor's own node format. */

type Inline = string | DocNode;

const asNode = (item: Inline): DocNode =>
  typeof item === 'string' ? { type: 'text', text: item } : item;

export const text = (value: string, marks?: DocMark[]): DocNode => ({
  type: 'text',
  text: value,
  ...(marks ? { marks } : {}),
});

export const italic = (value: string): DocNode => text(value, [{ type: 'italic' }]);
export const bold = (value: string): DocNode => text(value, [{ type: 'bold' }]);

/** A paragraph. Empty strings are dropped: the editor does not allow empty text nodes. */
export const paragraph = (...content: Inline[]): DocNode => {
  const parts = content.filter((item) => item !== '');
  return parts.length === 0
    ? { type: 'paragraph' }
    : { type: 'paragraph', content: parts.map(asNode) };
};

/** A line of guidance a person replaces with their own words. Shown in italics. */
export const prompt = (value: string): DocNode => paragraph(italic(value));

export const heading = (level: 1 | 2 | 3, value: string): DocNode => ({
  type: 'heading',
  attrs: { level },
  content: [text(value)],
});

export const bullets = (items: Inline[][]): DocNode => ({
  type: 'bulletList',
  content: items.map((item) => ({ type: 'listItem', content: [paragraph(...item)] })),
});

export const numbered = (items: Inline[][]): DocNode => ({
  type: 'orderedList',
  content: items.map((item) => ({ type: 'listItem', content: [paragraph(...item)] })),
});

export const todos = (items: Inline[][]): DocNode => ({
  type: 'taskList',
  content: items.map((item) => ({
    type: 'taskItem',
    attrs: { checked: false },
    content: [paragraph(...item)],
  })),
});

export const table = (headers: string[], rows: string[][]): DocNode => ({
  type: 'table',
  content: [
    {
      type: 'tableRow',
      content: headers.map((h) => ({
        type: 'tableHeader',
        content: [paragraph(h)],
      })),
    },
    ...rows.map((row) => ({
      type: 'tableRow',
      content: row.map((cell) => ({
        type: 'tableCell',
        content: [cell ? paragraph(cell) : paragraph()],
      })),
    })),
  ],
});

export const callout = (icon: string, ...children: DocNode[]): DocNode => ({
  type: 'callout',
  attrs: { icon, color: 'blue' },
  content: children,
});

export const citation = (referenceId: string, locator: string | null = null): DocNode => ({
  type: 'citation',
  attrs: { referenceId, locator, annotationId: null, attachmentId: null },
});

export const wikilink = (targetId: string, label: string): DocNode => ({
  type: 'wikilink',
  attrs: { targetId, targetType: 'page', label, variant: 'link' },
});

export const inlineDatabase = (databaseId: string): DocNode => ({
  type: 'databaseBlock',
  attrs: { databaseId, viewId: null, mode: 'inline' },
});

export const linkedDatabase = (databaseId: string, viewId: string): DocNode => ({
  type: 'databaseBlock',
  attrs: { databaseId, viewId, mode: 'linked' },
});

export const doc = (...content: DocNode[]): DocNode => ({ type: 'doc', content });

/** A link to a paper that opens its PDF at a page. */
export const paperLink = (referenceId: string, label: string, page: number | null): DocNode => ({
  type: 'wikilink',
  attrs: { targetId: referenceId, targetType: 'reference', label, variant: 'link', page },
});
