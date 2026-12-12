// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Reads a page document (ProseMirror JSON) into what the checklist looks at: citation chips, typed
 * citations, web links and bibliography blocks, each with the sentence it is in and a location the
 * editor can find again.
 */

import { findTypedCitations, type TypedCitationKind } from './typedCitations';

export interface CheckDocNode {
  type?: string;
  attrs?: Record<string, unknown>;
  content?: CheckDocNode[];
  text?: string;
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
}

/**
 * Where something is. `blockText` is the text of its block with one `OBJECT` character for each
 * inline object, which is what ProseMirror's `textBetween` gives with that as the leaf text, so a
 * position inside the string is a position inside the block.
 */
export interface BlockLocation {
  pageId: string;
  blockText: string;
  /** Which block with that same text, counted from 0. */
  blockOccurrence: number;
  offset: number;
  length: number;
}

export const OBJECT = '\uFFFC';

/** A place that cites a work: a citation, or a quotation that names its source. */
export interface ChipFound {
  referenceId: string;
  fallbackLabel: string;
  sentence: string;
  pageId: string;
  /** `null` for a quotation block, which has no text to jump to. */
  location: BlockLocation | null;
}

export interface TypedFound {
  kind: TypedCitationKind;
  match: string;
  sentence: string;
  location: BlockLocation;
}

export interface LinkFound {
  url: string;
  sentence: string;
  location: BlockLocation | null;
}

export interface PageContent {
  chips: ChipFound[];
  typed: TypedFound[];
  links: LinkFound[];
  /** The style each bibliography block was fixed to; `null` means the current style. */
  bibliographyStyles: Array<string | null>;
}

const INLINE = new Set([
  'text',
  'citation',
  'wikilink',
  'footnoteRef',
  'crossRef',
  'mathInline',
  'hardBreak',
]);
const SENTENCE_LIMIT = 240;
const ABBREVIATIONS = new Set([
  'al',
  'e.g',
  'i.e',
  'cf',
  'vs',
  'fig',
  'eq',
  'dr',
  'prof',
  'p',
  'pp',
  'approx',
  'no',
]);

const str = (value: unknown): string => (typeof value === 'string' ? value : '');

/** How an inline object reads inside a shown sentence. */
function spoken(node: CheckDocNode): string {
  switch (node.type) {
    case 'citation':
      return `(${str(node.attrs?.fallbackLabel) || 'citation'})`;
    case 'wikilink':
      return str(node.attrs?.label);
    case 'mathInline':
      return str(node.attrs?.latex);
    case 'hardBreak':
      return ' ';
    default:
      return '';
  }
}

/** The start and end of the sentence around `offset` in the block's raw text. */
function sentenceBounds(raw: string, offset: number, length: number): [number, number] {
  const breaks: number[] = [0];
  for (const hit of raw.matchAll(/[.!?]["'”’)\]]*\s+(?=[\p{Lu}\p{N}"'“‘([\uFFFC])/gu)) {
    const word = /([\p{L}.]+)$/u.exec(raw.slice(0, hit.index))?.[1]?.toLowerCase() ?? '';
    if (ABBREVIATIONS.has(word) || /^\p{L}$/u.test(word)) continue;
    breaks.push(hit.index + hit[0].length);
  }
  breaks.push(raw.length);
  let from = 0;
  while (from + 1 < breaks.length - 1 && (breaks[from + 1] ?? 0) <= offset) from += 1;
  let to = from + 1;
  while (to < breaks.length - 1 && (breaks[to] ?? 0) < offset + length) to += 1;
  // A citation typed after the full stop belongs to the sentence before it.
  const alone = raw.slice(breaks[from], breaks[to]).trim().length <= length + 1;
  if (alone && from > 0) from -= 1;
  return [breaks[from] ?? 0, breaks[to] ?? raw.length];
}

interface Block {
  raw: string;
  /** The inline object at each `OBJECT` position. */
  objects: Map<number, CheckDocNode>;
}

function shown(block: Block, from: number, to: number): string {
  let out = '';
  for (let i = from; i < to; i += 1) {
    const object = block.objects.get(i);
    out += object ? spoken(object) : block.raw[i];
  }
  return out.replace(/\s+/g, ' ').trim();
}

function sentenceAt(block: Block, offset: number, length: number): string {
  const [from, to] = sentenceBounds(block.raw, offset, length);
  const whole = shown(block, from, to);
  if (whole.length <= SENTENCE_LIMIT) return whole;
  const start = Math.max(from, offset - SENTENCE_LIMIT / 2);
  const end = Math.min(to, offset + length + SENTENCE_LIMIT / 2);
  return `${start > from ? '…' : ''}${shown(block, start, end)}${end < to ? '…' : ''}`;
}

export function readPageContent(pageId: string, doc: CheckDocNode): PageContent {
  const content: PageContent = { chips: [], typed: [], links: [], bibliographyStyles: [] };
  const seenBlocks = new Map<string, number>();

  const readBlock = (node: CheckDocNode) => {
    const block: Block = { raw: '', objects: new Map() };
    // The same characters with code and objects blanked, so patterns never match inside them.
    let searchable = '';
    const links: Array<{ url: string; offset: number; length: number }> = [];
    for (const child of node.content ?? []) {
      const offset = block.raw.length;
      if (child.type === 'text') {
        const text = child.text ?? '';
        block.raw += text;
        const code = child.marks?.some((m) => m.type === 'code');
        searchable += code ? ' '.repeat(text.length) : text;
        const href = str(child.marks?.find((m) => m.type === 'link')?.attrs?.href);
        if (href) {
          const previous = links.at(-1);
          if (previous && previous.url === href && previous.offset + previous.length === offset) {
            previous.length += text.length;
          } else {
            links.push({ url: href, offset, length: text.length });
          }
        }
      } else {
        block.raw += OBJECT;
        searchable += OBJECT;
        block.objects.set(offset, child);
      }
    }

    const occurrence = seenBlocks.get(block.raw) ?? 0;
    seenBlocks.set(block.raw, occurrence + 1);
    // A code block counts towards occurrences, but nothing in it is a citation or a link.
    if (node.type === 'codeBlock') return;

    const at = (offset: number, length: number): BlockLocation => ({
      pageId,
      blockText: block.raw,
      blockOccurrence: occurrence,
      offset,
      length,
    });

    for (const [offset, object] of block.objects) {
      if (object.type === 'citation') {
        const referenceId = str(object.attrs?.referenceId);
        if (!referenceId) continue;
        content.chips.push({
          referenceId,
          fallbackLabel: str(object.attrs?.fallbackLabel),
          sentence: sentenceAt(block, offset, 1),
          pageId,
          location: at(offset, 1),
        });
      }
      if (object.type === 'footnoteRef') {
        const note = str(object.attrs?.text);
        for (const typed of findTypedCitations(note)) {
          content.typed.push({
            kind: typed.kind,
            match: typed.match,
            sentence: note.replace(/\s+/g, ' ').trim().slice(0, SENTENCE_LIMIT),
            location: at(offset, 1),
          });
        }
      }
    }

    for (const typed of findTypedCitations(searchable)) {
      content.typed.push({
        kind: typed.kind,
        match: typed.match,
        sentence: sentenceAt(block, typed.start, typed.length),
        location: at(typed.start, typed.length),
      });
    }

    for (const link of links) {
      content.links.push({
        url: link.url,
        sentence: sentenceAt(block, link.offset, link.length),
        location: at(link.offset, link.length),
      });
    }
  };

  const visit = (node: CheckDocNode) => {
    if (node.type === 'bibliographyBlock') {
      content.bibliographyStyles.push(str(node.attrs?.style) || null);
      return;
    }
    if (node.type === 'quoteBlock') {
      // A quotation cites its source, so the source is in the bibliography.
      const referenceId = str(node.attrs?.referenceId);
      if (referenceId) {
        const quote = str(node.attrs?.quote).replace(/\s+/g, ' ').trim();
        content.chips.push({
          referenceId,
          fallbackLabel: '',
          sentence: quote.slice(0, SENTENCE_LIMIT),
          pageId,
          location: null,
        });
      }
      return;
    }
    if (node.type === 'bookmarkBlock' || node.type === 'embedBlock') {
      const url = str(node.attrs?.url) || str(node.attrs?.src);
      if (url) content.links.push({ url, sentence: str(node.attrs?.title) || url, location: null });
      return;
    }
    const children = node.content ?? [];
    if (children.length > 0 && children.every((c) => INLINE.has(c.type ?? ''))) {
      readBlock(node);
      return;
    }
    for (const child of children) visit(child);
  };

  visit(doc);
  // Footnote matches are found before the block's own text: put everything back in reading order.
  content.typed.sort((a, b) =>
    a.location.blockText === b.location.blockText &&
    a.location.blockOccurrence === b.location.blockOccurrence
      ? a.location.offset - b.location.offset
      : 0,
  );
  return content;
}
