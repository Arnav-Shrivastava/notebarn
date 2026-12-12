// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { ExtractedLink } from './generated/types';

/** Minimal shape of a ProseMirror JSON node, enough to walk a page document. */
export interface DocMark {
  type: string;
  attrs?: Record<string, unknown>;
}

export interface DocNode {
  type?: string;
  attrs?: Record<string, unknown>;
  content?: DocNode[];
  text?: string;
  marks?: DocMark[];
}

export const CONTEXT_RADIUS = 50;

function str(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null;
}

function inlineText(node: DocNode): string {
  switch (node.type) {
    case 'text':
      return node.text ?? '';
    case 'wikilink':
      return str(node.attrs?.label) ?? '';
    case 'citation':
      return str(node.attrs?.fallbackLabel) ?? '';
    case 'mathInline':
      return str(node.attrs?.latex) ?? '';
    case 'hardBreak':
      return ' ';
    default:
      return (node.content ?? []).map(inlineText).join('');
  }
}

/** About `CONTEXT_RADIUS` characters either side of the link, with whitespace collapsed. */
function contextAround(full: string, start: number, length: number): string {
  const from = Math.max(0, start - CONTEXT_RADIUS);
  const to = Math.min(full.length, start + length + CONTEXT_RADIUS);
  const text = full.slice(from, to).replace(/\s+/g, ' ').trim();
  return `${from > 0 ? '…' : ''}${text}${to < full.length ? '…' : ''}`;
}

/**
 * Finds every link a page document contains: wikilinks and mentions, citations of references, and
 * quotes of highlight cards. Repeated links to the same target are reported once with the context
 * of their first occurrence.
 */
export function extractLinks(doc: DocNode): ExtractedLink[] {
  const found = new Map<string, ExtractedLink>();

  const add = (link: ExtractedLink) => {
    const key = `${link.linkType}|${link.targetType}|${link.targetId}`;
    if (!found.has(key)) found.set(key, link);
  };

  const visitTextblock = (block: DocNode) => {
    // Build the block's text once so every link in it can take a context window from it.
    let full = '';
    const marks: Array<{ start: number; length: number; link: ExtractedLink }> = [];

    const walk = (node: DocNode) => {
      if (node.type === 'wikilink') {
        const targetId = str(node.attrs?.targetId);
        const label = str(node.attrs?.label) ?? '';
        if (targetId) {
          const start = full.length;
          full += label;
          marks.push({
            start,
            length: label.length,
            link: {
              targetId,
              targetType: str(node.attrs?.targetType) ?? 'page',
              linkType: node.attrs?.variant === 'mention' ? 'mention' : 'wikilink',
              label: label || null,
              context: null,
            },
          });
        } else {
          full += label;
        }
        return;
      }
      if (node.type === 'citation') {
        const referenceId = str(node.attrs?.referenceId);
        const label = str(node.attrs?.fallbackLabel) ?? '';
        const start = full.length;
        full += `(${label})`;
        if (referenceId) {
          marks.push({
            start,
            length: label.length + 2,
            link: {
              targetId: referenceId,
              targetType: 'reference',
              linkType: 'citation',
              label: label || null,
              context: null,
            },
          });
        }
        return;
      }
      if (node.type === 'text' || node.type === 'hardBreak' || node.type === 'mathInline') {
        full += inlineText(node);
        return;
      }
      for (const child of node.content ?? []) walk(child);
    };

    walk(block);
    for (const mark of marks) {
      add({ ...mark.link, context: contextAround(full, mark.start, mark.length) });
    }
  };

  const visit = (node: DocNode) => {
    if (node.type === 'quoteBlock') {
      const cardId = str(node.attrs?.cardId);
      const quote = str(node.attrs?.quote) ?? '';
      if (cardId) {
        add({
          targetId: cardId,
          targetType: 'highlight_card',
          linkType: 'quote',
          label: quote.slice(0, 80) || null,
          context:
            quote.length > CONTEXT_RADIUS * 2 ? `${quote.slice(0, CONTEXT_RADIUS * 2)}…` : quote,
        });
      }
      return;
    }
    const children = node.content ?? [];
    const hasInline = children.some(
      (c) => c.type === 'text' || c.type === 'wikilink' || c.type === 'citation',
    );
    if (hasInline) {
      visitTextblock(node);
      return;
    }
    for (const child of children) visit(child);
  };

  visit(doc);
  return [...found.values()];
}

/** A stable signature so callers can skip IPC when the set of links has not changed. */
export function linkSignature(links: ExtractedLink[]): string {
  return links
    .map((l) => `${l.linkType}|${l.targetType}|${l.targetId}|${l.label ?? ''}|${l.context ?? ''}`)
    .sort()
    .join('\n');
}

interface TextMatchResult {
  doc: DocNode;
  replaced: boolean;
}

/**
 * Replaces the first case-insensitive occurrence of `needle` in plain text (outside of existing
 * links and code) with `makeNode()`. Used to turn an unlinked mention into a wikilink.
 */
export function replaceFirstTextMatch(
  doc: DocNode,
  needle: string,
  makeNode: (matchedText: string) => DocNode,
): TextMatchResult {
  const lowerNeedle = needle.toLowerCase();
  if (!lowerNeedle) return { doc, replaced: false };
  let replaced = false;

  const walk = (node: DocNode): DocNode => {
    if (replaced || node.type === 'codeBlock' || node.type === 'wikilink') return node;
    if (node.type === 'text') return node;
    if (!node.content) return node;

    const next: DocNode[] = [];
    for (const child of node.content) {
      if (!replaced && child.type === 'text' && child.text) {
        const at = child.text.toLowerCase().indexOf(lowerNeedle);
        const marks = (child as DocNode & { marks?: unknown[] }).marks;
        const isCode =
          Array.isArray(marks) && marks.some((m) => (m as { type?: string }).type === 'code');
        if (at !== -1 && !isCode) {
          const before = child.text.slice(0, at);
          const matched = child.text.slice(at, at + needle.length);
          const after = child.text.slice(at + needle.length);
          const withMarks = (text: string): DocNode => ({ ...child, text }) as DocNode;
          if (before) next.push(withMarks(before));
          next.push(makeNode(matched));
          if (after) next.push(withMarks(after));
          replaced = true;
          continue;
        }
      }
      next.push(replaced ? child : walk(child));
    }
    return { ...node, content: next };
  };

  const result = walk(doc);
  return { doc: result, replaced };
}

/** Plain text of a document the way the editor reports it for search indexing. */
export function docPlainText(doc: DocNode): string {
  const blocks: string[] = [];
  const inline = (node: DocNode): string => {
    if (node.type === 'text') return node.text ?? '';
    if (node.type === 'wikilink') return `[[${str(node.attrs?.label) ?? ''}]]`;
    if (node.type === 'citation') return `(${str(node.attrs?.fallbackLabel) ?? ''})`;
    return (node.content ?? []).map(inline).join('');
  };
  const walk = (node: DocNode) => {
    const children = node.content ?? [];
    const hasInline = children.some(
      (c) => c.type === 'text' || c.type === 'wikilink' || c.type === 'citation',
    );
    if (hasInline) {
      blocks.push(children.map(inline).join(''));
      return;
    }
    for (const child of children) walk(child);
  };
  walk(doc);
  return blocks.join('\n');
}
