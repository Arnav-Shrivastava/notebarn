// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** What a manuscript's text holds: its citations, headings and words. */
import type { DocNode } from '@notebarn/core';

const words = new Intl.Segmenter(undefined, { granularity: 'word' });

function walk(node: DocNode, visit: (node: DocNode) => void): void {
  visit(node);
  for (const child of node.content ?? []) walk(child, visit);
}

/** The reference of every citation and sourced quotation, in reading order. */
export function citedIds(doc: DocNode): string[] {
  const ids: string[] = [];
  walk(doc, (node) => {
    if (node.type !== 'citation' && node.type !== 'quoteBlock') return;
    const id = node.attrs?.referenceId;
    if (typeof id === 'string' && id) ids.push(id);
  });
  return ids;
}

export interface Heading {
  level: number;
  text: string;
}

function textOf(node: DocNode): string {
  let out = '';
  walk(node, (child) => {
    if (child.text) out += child.text;
  });
  return out;
}

export function headings(doc: DocNode): Heading[] {
  const out: Heading[] = [];
  walk(doc, (node) => {
    if (node.type !== 'heading') return;
    out.push({ level: Number(node.attrs?.level ?? 1), text: textOf(node) });
  });
  return out;
}

/** The words a person wrote. Citations, code and equations are not counted. */
export function countWords(doc: DocNode): number {
  let count = 0;
  const visit = (node: DocNode) => {
    if (node.type === 'codeBlock' || node.type === 'mathBlock') return;
    // Marks split one word into several text nodes, so a block's text is read as one.
    const content = node.content ?? [];
    if (content.some((child) => child.type === 'text')) {
      const line = content.map((child) => child.text ?? ' ').join('');
      for (const part of words.segment(line)) if (part.isWordLike) count += 1;
    }
    if (node.type === 'quoteBlock') {
      const quote = node.attrs?.quote;
      if (typeof quote === 'string') {
        for (const part of words.segment(quote)) if (part.isWordLike) count += 1;
      }
    }
    for (const child of content) if (child.type !== 'text') visit(child);
  };
  visit(doc);
  return count;
}
