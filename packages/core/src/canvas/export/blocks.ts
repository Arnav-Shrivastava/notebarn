// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { DocNode } from '../../links';
import type { CardBlock } from './scene';

/**
 * Turns the document of a card (what the editor saves) into simple blocks for drawing:
 * paragraphs, headings, list items and quotes. Marks are dropped, links keep their text, maths
 * becomes its LaTeX source between dollar signs, and nodes this does not know contribute their
 * text. Pure.
 */
export function blocksFromDoc(doc: DocNode | null | undefined): CardBlock[] {
  const out: CardBlock[] = [];
  if (!doc) return out;
  let math = false;

  const inline = (node: DocNode): string => {
    switch (node.type) {
      case 'text':
        return node.text ?? '';
      case 'hardBreak':
        return '\n';
      case 'mathInline':
        math = true;
        return `$${String(node.attrs?.latex ?? '')}$`;
      case 'citation':
        return `(${String(node.attrs?.fallbackLabel ?? '')})`;
      case 'wikilink':
        return String(node.attrs?.label ?? '');
      default:
        return (node.content ?? []).map(inline).join('');
    }
  };

  const push = (kind: CardBlock['kind'], text: string, level?: number): void => {
    const clean = text.replace(/[ \t]+\n/g, '\n').trim();
    if (clean === '') return;
    const block: CardBlock = { kind, text: clean };
    if (level) block.level = level;
    if (math) block.math = true;
    math = false;
    out.push(block);
  };

  const walk = (node: DocNode, listPrefix = ''): void => {
    switch (node.type) {
      case 'paragraph':
        push(listPrefix ? 'li' : 'p', inline(node));
        return;
      case 'heading':
        push('h', inline(node), Number(node.attrs?.level ?? 1));
        return;
      case 'blockquote':
        for (const child of node.content ?? []) {
          const before = out.length;
          walk(child);
          for (let i = before; i < out.length; i++) (out[i] as CardBlock).kind = 'quote';
        }
        return;
      case 'bulletList':
      case 'orderedList':
      case 'taskList':
        for (const child of node.content ?? []) walk(child, '•');
        return;
      case 'listItem':
      case 'taskItem':
        for (const child of node.content ?? []) walk(child, listPrefix || '•');
        return;
      case 'codeBlock':
        push('p', inline(node));
        return;
      default:
        if (node.content?.length) for (const child of node.content) walk(child, listPrefix);
        else if (node.text) push('p', node.text);
    }
  };
  walk(doc);
  return out;
}
