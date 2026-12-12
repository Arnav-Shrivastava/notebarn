// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { JSONContent } from '@tiptap/core';
import type { Node as ProseNode } from '@tiptap/pm/model';

/**
 * Turning editor words into the text writing help sends, and a suggestion back into editor
 * content.
 *
 * Every citation (and every other inline object: math, a footnote mark, a link to a page) in the
 * selection becomes a marker such as `⟦c1⟧` before anything is sent. When a suggestion is
 * accepted, a marker becomes the original object again, taken from what was captured here. A
 * marker the model made up has no original, so it becomes nothing: no code path in this file
 * builds a citation from the model's words.
 */

const MARKER = /⟦([a-z0-9]{1,12})⟧/g;
const OPEN_PRIVATE = String.fromCharCode(0xe000);
const CLOSE_PRIVATE = String.fromCharCode(0xe001);

/** Block types whose words writing help can replace without losing something that is not text. */
const TEXT_BLOCKS = new Set([
  'doc',
  'paragraph',
  'heading',
  'blockquote',
  'bulletList',
  'orderedList',
  'listItem',
  'taskList',
  'taskItem',
]);

export interface Extracted {
  /** The words, with a marker in place of each object. */
  text: string;
  /** The marker ids in `text`, each once. */
  placeholders: string[];
  /** What each marker stands for. */
  nodes: Map<string, JSONContent>;
}

export type Extraction =
  | { ok: true; value: Extracted }
  | { ok: false; reason: 'not_text' | 'empty' };

/**
 * The words between two positions. With `wholePage` anything that is not text is left out (the
 * words are only read, for an outline). Otherwise a selection that holds a block that is not
 * text, such as an image or a database, is not offered, because replacing it would delete it.
 */
export function extract(doc: ProseNode, from: number, to: number, wholePage = false): Extraction {
  if (!wholePage) {
    let blocked = false;
    doc.nodesBetween(from, to, (node) => {
      if (node.isBlock && !node.isTextblock && !TEXT_BLOCKS.has(node.type.name)) blocked = true;
      if (node.isTextblock && !TEXT_BLOCKS.has(node.type.name)) blocked = true;
      return !blocked;
    });
    if (blocked) return { ok: false, reason: 'not_text' };
  }
  const nodes = new Map<string, JSONContent>();
  let citations = 0;
  let others = 0;
  // The objects are first written as private characters, so that the person's own words (which may
  // contain a bracket of the kind markers use) can be made harmless before the markers go in.
  const text = doc
    .textBetween(from, to, '\n\n', (node) => {
      if (node.type.name === 'hardBreak') return '\n';
      if (!node.isInline) return '';
      const id = node.type.name === 'citation' ? `c${++citations}` : `n${++others}`;
      nodes.set(id, node.toJSON() as JSONContent);
      return `${OPEN_PRIVATE}${id}${CLOSE_PRIVATE}`;
    })
    .replaceAll('⟦', '(')
    .replaceAll('⟧', ')')
    .replaceAll(OPEN_PRIVATE, '⟦')
    .replaceAll(CLOSE_PRIVATE, '⟧')
    .trim();
  if (!text) return { ok: false, reason: 'empty' };
  return { ok: true, value: { text, placeholders: [...nodes.keys()], nodes } };
}

export type Shape = 'inline' | 'blocks' | 'outline';

/** An object is put back once: a marker the model repeats does not repeat the citation. */
function inlineContent(
  line: string,
  nodes: Map<string, JSONContent>,
  used: Set<string>,
): JSONContent[] {
  const out: JSONContent[] = [];
  let last = 0;
  const re = new RegExp(MARKER.source, 'g');
  const push = (words: string) => {
    if (words) out.push({ type: 'text', text: words });
  };
  for (let found = re.exec(line); found; found = re.exec(line)) {
    push(line.slice(last, found.index));
    const id = found[1] as string;
    const original = nodes.get(id);
    if (original && !used.has(id)) {
      used.add(id);
      out.push(original);
    }
    last = found.index + found[0].length;
  }
  push(line.slice(last));
  return out;
}

function lineContent(
  lines: string[],
  nodes: Map<string, JSONContent>,
  used: Set<string>,
): JSONContent[] {
  const out: JSONContent[] = [];
  lines.forEach((line, index) => {
    if (index > 0) out.push({ type: 'hardBreak' });
    out.push(...inlineContent(line, nodes, used));
  });
  return out;
}

const BULLET = /^\s*(?:[-*•]|\d{1,2}[.)])\s+/;

/**
 * Editor content for an accepted suggestion. `inline` is words to put inside the paragraph that
 * holds the selection, `blocks` is one paragraph for each blank-line-separated piece, and `outline`
 * is a bulleted list.
 */
export function toContent(
  text: string,
  nodes: Map<string, JSONContent>,
  shape: Shape,
): JSONContent[] {
  const clean = text.trim();
  const used = new Set<string>();
  if (shape === 'inline') return lineContent(clean.split('\n'), nodes, used);
  if (shape === 'blocks') {
    return clean
      .split(/\n{2,}/)
      .filter((piece) => piece.trim())
      .map((piece) => ({
        type: 'paragraph',
        content: lineContent(piece.trim().split('\n'), nodes, used),
      }));
  }
  const out: JSONContent[] = [];
  let items: JSONContent[] = [];
  const flush = () => {
    if (items.length > 0) out.push({ type: 'bulletList', content: items });
    items = [];
  };
  for (const raw of clean.split('\n')) {
    if (!raw.trim()) continue;
    if (BULLET.test(raw)) {
      items.push({
        type: 'listItem',
        content: [
          {
            type: 'paragraph',
            content: inlineContent(raw.replace(BULLET, '').trim(), nodes, used),
          },
        ],
      });
    } else {
      flush();
      out.push({ type: 'paragraph', content: inlineContent(raw.trim(), nodes, used) });
    }
  }
  flush();
  return out;
}

/** The suggestion as words to read, with each marker shown as the object it stands for. */
export function readable(text: string, nodes: Map<string, JSONContent>, label: string): string {
  let count = 0;
  return text.replace(MARKER, (_all, id: string) => {
    const known = nodes.get(id);
    if (!known) return '';
    count += 1;
    return known.type === 'citation' ? `[${label} ${count}]` : '[•]';
  });
}
