// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { docToMarkdown } from '../../doc-export';
import type { CanvasConnector, CanvasItem } from '../../generated/types';
import type { DocNode } from '../../links';
import { type CanvasSourceStatus, parseSnapshot, parseStyle } from '../model';
import { readingOrder } from '../navigation';
import { displayRect, hiddenByCollapse } from '../sections';
import { type Rect, rectsIntersect } from '../viewport';

/**
 * The Markdown outline of a canvas (prompt 4.7, R6). Sections become headings in reading order
 * (top to bottom, then left to right); cards become list items under their section, or under
 * "Unsorted"; sources get a citation line and a Notebarn link; connectors are listed under
 * "Connections". The same canvas always gives the same text, and nothing in a card can turn into
 * live HTML: every `<` that could start a tag is escaped.
 */

export interface MarkdownInput {
  canvasName: string;
  items: readonly CanvasItem[];
  connectors: readonly CanvasConnector[];
  only?: ReadonlySet<string>;
  view?: Rect;
  /** The card's document, or `null` to use its stored preview text. */
  docFor?: (item: CanvasItem) => DocNode | null;
  statusOf?: (item: CanvasItem) => CanvasSourceStatus | undefined;
  /** "Fowler, 2012" for a paper or a highlight on it. */
  citationOf?: (item: CanvasItem) => string | null;
  /** A `notebarn://` link for items that have a source. */
  linkFor?: (item: CanvasItem) => string | null;
  /** Words for the headings and labels (they go through the message catalog in the app). */
  labels?: Partial<MarkdownLabels>;
}

export interface MarkdownLabels {
  unsorted: string;
  connections: string;
  untitledSection: string;
  collapsed: (count: number) => string;
  sourceMissing: string;
  inTrash: string;
  source: string;
  open: string;
  page: (n: number) => string;
  image: string;
  shape: string;
  database: string;
  canvas: string;
}

const DEFAULT_LABELS: MarkdownLabels = {
  unsorted: 'Unsorted',
  connections: 'Connections',
  untitledSection: 'Untitled section',
  collapsed: (count) => `collapsed, ${count} ${count === 1 ? 'card' : 'cards'}`,
  sourceMissing: 'source missing',
  inTrash: 'in Trash',
  source: 'Source',
  open: 'Open in Notebarn',
  page: (n) => `p. ${n}`,
  image: 'Image',
  shape: 'Shape',
  database: 'Database',
  canvas: 'Canvas',
};

/** Escapes text so Markdown shows it as written. Line breaks become spaces. */
export function escapeMarkdown(text: string): string {
  return text
    .replace(/\s*\n\s*/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/([`*_{}[\]<>#|~!])/g, '\\$1')
    .trim();
}

/** Keeps converted card text from starting an HTML tag in a viewer that allows raw HTML. */
export function neutraliseHtml(markdown: string): string {
  return markdown.replace(/<(?=[A-Za-z!/?])/g, '\\<');
}

function plainTitle(item: CanvasItem): string {
  const snap = parseSnapshot(item.sourceSnapshot);
  const own = (item.textPreview ?? item.content ?? '').trim();
  const raw =
    item.itemType === 'highlight'
      ? (snap.quote ?? own)
      : item.itemType === 'section'
        ? (item.content ?? '')
        : (snap.title ?? own);
  const line = raw.split('\n').find((l) => l.trim() !== '') ?? '';
  const trimmed = line.trim();
  return trimmed.length > 120 ? `${trimmed.slice(0, 119)}…` : trimmed;
}

export function canvasToMarkdown(input: MarkdownInput): string {
  const L: MarkdownLabels = { ...DEFAULT_LABELS, ...input.labels };
  const all = new Map(input.items.map((i) => [i.id, i]));
  const hidden = hiddenByCollapse(all);
  const included = input.items.filter((i) => {
    if (hidden.has(i.id)) return false;
    if (input.only && !input.only.has(i.id)) return false;
    if (input.view && !rectsIntersect(displayRect(i), input.view)) return false;
    return true;
  });
  const ids = new Set(included.map((i) => i.id));
  const order = readingOrder(included.map((i) => ({ ...displayRect(i), id: i.id, item: i }))).map(
    (r) => r.item,
  );

  const lines: string[] = [`# ${escapeMarkdown(input.canvasName) || 'Canvas'}`, ''];

  const describe = (item: CanvasItem): string[] => {
    const snap = parseSnapshot(item.sourceSnapshot);
    const status = input.statusOf?.(item);
    const flag =
      status === 'missing'
        ? ` (${L.sourceMissing})`
        : status === 'in_trash'
          ? ` (${L.inTrash})`
          : '';
    let first: string[];
    switch (item.itemType) {
      case 'reference':
        first = [`**${escapeMarkdown(plainTitle(item)) || '—'}**`];
        break;
      case 'highlight':
        first = [`“${escapeMarkdown(plainTitle(item))}”`];
        break;
      case 'note':
        first = [escapeMarkdown(plainTitle(item)) || '—'];
        break;
      case 'image':
        first = [`${L.image}: ${escapeMarkdown(plainTitle(item)) || '—'}`];
        break;
      case 'database_view':
        first = [`${L.database}: ${escapeMarkdown(plainTitle(item)) || '—'}`];
        break;
      case 'canvas':
        first = [`${L.canvas}: ${escapeMarkdown(plainTitle(item)) || '—'}`];
        break;
      case 'shape':
        first = [escapeMarkdown((item.textPreview ?? '').trim()) || L.shape];
        break;
      default: {
        const doc = input.docFor?.(item) ?? null;
        const converted = doc ? docToMarkdown(doc).trim() : '';
        const fallback = (item.textPreview ?? '').trim();
        const body =
          converted || (fallback ? fallback.split('\n').map(escapeMarkdown).join('\n') : '');
        first = (neutraliseHtml(body) || '—').split('\n');
      }
    }
    first[first.length - 1] = `${first[first.length - 1]}${flag}`;
    const out = first.map((l, n) => (n === 0 ? `- ${l}` : `  ${l}`));
    const cite = input.citationOf?.(item);
    const link = input.linkFor?.(item);
    if (cite || link) {
      const page =
        item.itemType === 'highlight' && snap.pageNumber ? `, ${L.page(snap.pageNumber)}` : '';
      const text = cite ? `${L.source}: ${escapeMarkdown(cite)}${page}` : L.source;
      out.push(`  - ${text}${link ? ` — [${L.open}](${link})` : ''}`);
    }
    return out;
  };

  const sections = order.filter((i) => i.itemType === 'section');
  const parentOf = (i: CanvasItem) =>
    i.parentItemId && ids.has(i.parentItemId) ? i.parentItemId : null;
  for (const section of sections) {
    const title = escapeMarkdown(plainTitle(section)) || L.untitledSection;
    lines.push(`## ${title}`, '');
    if (parseStyle(section.style).collapsed) {
      const count = input.items.filter((m) => m.parentItemId === section.id).length;
      lines.push(`*(${L.collapsed(count)})*`, '');
    }
    for (const member of order.filter(
      (i) => i.itemType !== 'section' && parentOf(i) === section.id,
    )) {
      lines.push(...describe(member));
    }
    lines.push('');
  }
  const loose = order.filter((i) => i.itemType !== 'section' && parentOf(i) === null);
  if (loose.length > 0) {
    lines.push(`## ${L.unsorted}`, '');
    for (const item of loose) lines.push(...describe(item));
    lines.push('');
  }

  const rank = new Map(order.map((i, n) => [i.id, n]));
  const links = input.connectors
    .filter((c) => ids.has(c.fromItemId) && ids.has(c.toItemId))
    .sort(
      (a, b) =>
        (rank.get(a.fromItemId) ?? 0) - (rank.get(b.fromItemId) ?? 0) ||
        (rank.get(a.toItemId) ?? 0) - (rank.get(b.toItemId) ?? 0) ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
  if (links.length > 0) {
    lines.push(`## ${L.connections}`, '');
    for (const c of links) {
      const from = all.get(c.fromItemId) as CanvasItem;
      const to = all.get(c.toItemId) as CanvasItem;
      const label = c.label ? ` (${escapeMarkdown(c.label)})` : '';
      lines.push(
        `- ${escapeMarkdown(plainTitle(from)) || '—'} -> ${escapeMarkdown(plainTitle(to)) || '—'}${label}`,
      );
    }
    lines.push('');
  }
  return `${lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd()}\n`;
}
