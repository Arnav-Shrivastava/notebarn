// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { CanvasConnector, CanvasItem } from '../../generated/types';
import { arrowHead, connectorGeometry, samplePath } from '../connector-geometry';
import { type CanvasSourceStatus, parseSnapshot, parseStyle } from '../model';
import { compareLayers, connectorEndRect, displayRect, hiddenByCollapse } from '../sections';
import { type Point, type Rect, rectsIntersect, unionRects } from '../viewport';

/**
 * The export scene (prompt 4.7, R2). One pure function turns the items and connectors of a canvas
 * into a list of draw operations in world units. PNG, PDF and SVG all draw that same list, so the
 * three look alike, and the list is the same every time for the same canvas: there is no clock, no
 * randomness and no measuring of the real font (text is wrapped with `textWidth` below).
 */

export type DrawOp =
  | {
      op: 'rect';
      x: number;
      y: number;
      w: number;
      h: number;
      r: number;
      fill: string | null;
      stroke: string | null;
      sw: number;
      dash?: number[];
    }
  | {
      op: 'ellipse';
      cx: number;
      cy: number;
      rx: number;
      ry: number;
      fill: string | null;
      stroke: string | null;
      sw: number;
    }
  | {
      op: 'polygon';
      points: Point[];
      fill: string | null;
      stroke: string | null;
      sw: number;
    }
  | { op: 'line'; points: Point[]; stroke: string; sw: number; dash?: number[] }
  | {
      op: 'text';
      x: number;
      y: number;
      text: string;
      size: number;
      weight: number;
      italic: boolean;
      color: string;
      anchor: 'start' | 'middle';
    }
  | { op: 'image'; x: number; y: number; w: number; h: number; src: string };

/** Things that cannot be drawn exactly, so the dialog can say so before the file is made. */
export type ExportNoteCode = 'maths_as_latex' | 'image_unavailable' | 'text_shortened';

export interface Scene {
  /** The box round everything drawn, with a margin. Operations are in world units. */
  bounds: Rect;
  ops: DrawOp[];
  notes: ExportNoteCode[];
  /** How many items were drawn. */
  itemCount: number;
}

/** A simple block of card text. */
export interface CardBlock {
  kind: 'p' | 'h' | 'li' | 'quote';
  text: string;
  /** Heading level 1 to 3. */
  level?: number;
  /** The text holds maths, shown as its LaTeX source. */
  math?: boolean;
}

export interface SceneInput {
  items: readonly CanvasItem[];
  connectors: readonly CanvasConnector[];
  /** Only these items (a selection), or only the ones meeting this world rectangle (the view). */
  only?: ReadonlySet<string>;
  view?: Rect;
  /** The text of a card as simple blocks, or `null` to use its stored preview text. */
  blocksFor?: (item: CanvasItem) => CardBlock[] | null;
  /** An image item as a `data:` URI, or `null` when it cannot be read. */
  imageFor?: (item: CanvasItem) => string | null;
  statusOf?: (item: CanvasItem) => CanvasSourceStatus | undefined;
  /** "Fowler, 2012" for a paper or a highlight on it. */
  citationOf?: (item: CanvasItem) => string | null;
  /** The word for an item type ("Page", "Paper"), for labels. */
  typeLabel?: (itemType: string) => string;
  sourceMissingLabel?: string;
  inTrashLabel?: string;
  /** How many cards a collapsed section hides, in words. */
  collapsedLabel?: (count: number) => string;
}

/** The nine colour names with the background and text colours of the light theme (`tokens.css`). */
export const EXPORT_COLORS: Record<string, { bg: string; text: string }> = {
  gray: { bg: '#efeeeb', text: '#5f5e5a' },
  brown: { bg: '#f1e9e3', text: '#7a5a43' },
  orange: { bg: '#fbebdb', text: '#a8570f' },
  yellow: { bg: '#fbf1c7', text: '#8a6a05' },
  green: { bg: '#e3f2e8', text: '#2f6b47' },
  blue: { bg: '#e1edf8', text: '#2b5f94' },
  purple: { bg: '#ebe5f6', text: '#5f4a8f' },
  pink: { bg: '#f8e3ec', text: '#9b3a66' },
  red: { bg: '#f9e2df', text: '#a33a33' },
};

export const PAGE_COLOR = '#ffffff';
const INK = '#2b2a27';
const INK_SOFT = '#6b6a65';
const BORDER = '#e0dfdb';
const WARN_BG = '#fdf0d5';
const WARN_TEXT = '#7a4a05';
const MARGIN = 48;

/** The font stack every format names. Inter is self-hosted; the rest is for viewers without it. */
export const EXPORT_FONT = "Inter, system-ui, 'Segoe UI', Helvetica, Arial, sans-serif";

/** Advance width of one character in em, roughly Inter's: narrow, regular and wide classes. */
function advance(ch: string): number {
  if ("iljt.,:;'!|`".includes(ch)) return 0.3;
  if (' fr()[]{}-/\\"*'.includes(ch)) return 0.38;
  if ('mwMW@%'.includes(ch)) return 0.88;
  if (ch >= 'A' && ch <= 'Z') return 0.68;
  if (ch >= '0' && ch <= '9') return 0.6;
  const code = ch.charCodeAt(0);
  // Wide characters (CJK and friends) take a full em.
  if (code >= 0x2e80) return 1;
  return 0.55;
}

/** Width of `text` in world units at `size`, bold a little wider. Deterministic. */
export function textWidth(text: string, size: number, weight = 400): number {
  let em = 0;
  for (const ch of text) em += advance(ch);
  return em * size * (weight >= 600 ? 1.06 : 1);
}

/**
 * Breaks `text` into lines no wider than `maxWidth`, at spaces, and breaks a word that is wider
 * than a line. At most `maxLines`; a text cut short ends in an ellipsis on its last line.
 */
export function wrapText(
  text: string,
  maxWidth: number,
  size: number,
  weight: number,
  maxLines: number,
): { lines: string[]; cut: boolean } {
  const lines: string[] = [];
  let cut = false;
  const paragraphs = text.replace(/\r\n/g, '\n').split('\n');
  outer: for (const paragraph of paragraphs) {
    const words = paragraph.split(/\s+/).filter((w) => w !== '');
    if (words.length === 0) {
      if (lines.length > 0) lines.push('');
      continue;
    }
    let line = '';
    for (const word of words) {
      let rest = word;
      while (textWidth(rest, size, weight) > maxWidth) {
        // A word wider than a line is broken where it no longer fits.
        let n = 1;
        while (n < rest.length && textWidth(rest.slice(0, n + 1), size, weight) <= maxWidth) n++;
        if (line !== '') {
          lines.push(line);
          line = '';
          if (lines.length >= maxLines) {
            cut = true;
            break outer;
          }
        }
        lines.push(rest.slice(0, n));
        rest = rest.slice(n);
        if (lines.length >= maxLines) {
          cut = rest !== '';
          break outer;
        }
      }
      const next = line === '' ? rest : `${line} ${rest}`;
      if (textWidth(next, size, weight) <= maxWidth) {
        line = next;
      } else {
        lines.push(line);
        line = rest;
        if (lines.length >= maxLines) {
          cut = true;
          break outer;
        }
      }
    }
    if (line !== '') {
      lines.push(line);
      if (lines.length >= maxLines) {
        cut = cut || paragraph !== paragraphs[paragraphs.length - 1];
        break;
      }
    }
  }
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  if (cut && lines.length > 0) {
    let last = lines[lines.length - 1] as string;
    while (last.length > 0 && textWidth(`${last}…`, size, weight) > maxWidth)
      last = last.slice(0, -1);
    lines[lines.length - 1] = `${last}…`;
  }
  return { lines: lines.slice(0, maxLines), cut };
}

const round = (n: number): number => Math.round(n * 100) / 100;

function ensureBlocks(item: CanvasItem, input: SceneInput): CardBlock[] {
  const blocks = input.blocksFor?.(item);
  if (blocks && blocks.length > 0) return blocks;
  const text = (item.textPreview ?? '').trim();
  if (!text) return [];
  return text.split(/\n{2,}/).map((t) => ({ kind: 'p' as const, text: t }));
}

/** Draws blocks of text inside `box` and returns how many lines were cut off. */
function drawBlocks(
  ops: DrawOp[],
  blocks: CardBlock[],
  box: Rect,
  color: string,
  notes: Set<ExportNoteCode>,
  size = 13,
): void {
  let y = box.y + size;
  const bottom = box.y + box.height;
  for (const block of blocks) {
    const heading = block.kind === 'h';
    const fs = heading ? size + (4 - Math.min(3, block.level ?? 1)) * 2 : size;
    const weight = heading ? 700 : 400;
    const indent = block.kind === 'li' || block.kind === 'quote' ? 14 : 0;
    const lineH = fs * 1.4;
    const room = Math.floor((bottom - y + fs * 0.4) / lineH);
    if (room < 1) {
      notes.add('text_shortened');
      return;
    }
    const { lines, cut } = wrapText(block.text, box.width - indent, fs, weight, room);
    if (cut) notes.add('text_shortened');
    if (block.kind === 'quote') {
      ops.push({
        op: 'rect',
        x: box.x,
        y: y - fs,
        w: 3,
        h: lines.length * lineH,
        r: 0,
        fill: BORDER,
        stroke: null,
        sw: 0,
      });
    }
    for (const [n, line] of lines.entries()) {
      if (n === 0 && block.kind === 'li') {
        ops.push(text(box.x + 2, y, '•', fs, 400, color, false));
      }
      ops.push(text(box.x + indent, y, line, fs, weight, color, block.kind === 'quote'));
      y += lineH;
    }
    y += fs * 0.35;
    if (y > bottom) {
      notes.add('text_shortened');
      return;
    }
  }
}

function text(
  x: number,
  y: number,
  value: string,
  size: number,
  weight: number,
  color: string,
  italic: boolean,
  anchor: 'start' | 'middle' = 'start',
): DrawOp {
  return { op: 'text', x: round(x), y: round(y), text: value, size, weight, italic, color, anchor };
}

function chip(ops: DrawOp[], x: number, y: number, label: string, fg: string, bg: string): number {
  const size = 11;
  const w = round(textWidth(label, size, 600) + 12);
  ops.push({ op: 'rect', x, y, w, h: 18, r: 4, fill: bg, stroke: null, sw: 0 });
  ops.push(text(x + 6, y + 13, label, size, 600, fg, false));
  return w;
}

/** The first of the given keys that is a string in the snapshot, trimmed. */
function snap(item: CanvasItem, key: 'title' | 'quote' | 'authors' | 'year'): string {
  const v = parseSnapshot(item.sourceSnapshot)[key];
  return typeof v === 'string' ? v.trim() : '';
}

/** Builds the scene. See the file comment. */
export function buildScene(input: SceneInput): Scene {
  const all = new Map(input.items.map((i) => [i.id, i]));
  const hidden = hiddenByCollapse(all);
  const notes = new Set<ExportNoteCode>();
  const ops: DrawOp[] = [];

  const chosen = input.items.filter((i) => {
    if (hidden.has(i.id)) return false;
    if (input.only && !input.only.has(i.id)) return false;
    if (input.view && !rectsIntersect(displayRect(i), input.view)) return false;
    return true;
  });
  const drawn = new Set(chosen.map((i) => i.id));
  const rectBounds: Rect[] = chosen.map(displayRect);

  // Sections go down first, then connectors over them, then the cards over the connectors. A
  // connector to a hidden card runs to its section's edge.
  const ordered = [...chosen].sort(compareLayers);
  for (const item of ordered) if (item.itemType === 'section') drawItem(ops, item, input, notes);
  const connectors = [...input.connectors].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const c of connectors) {
    const from = all.get(c.fromItemId);
    const to = all.get(c.toItemId);
    if (!from || !to) continue;
    const fromHost = hidden.get(from.id) ?? from.id;
    const toHost = hidden.get(to.id) ?? to.id;
    if (hidden.has(from.id) && fromHost === toHost) continue;
    if (!drawn.has(fromHost) || !drawn.has(toHost)) continue;
    const g = connectorGeometry(
      connectorEndRect(from, all, hidden),
      connectorEndRect(to, all, hidden),
      c.route,
      c.fromSide,
      c.toSide,
    );
    const color = c.color ? (EXPORT_COLORS[c.color]?.text ?? INK_SOFT) : INK_SOFT;
    const points = samplePath(g.path, 20).map((p) => ({ x: round(p.x), y: round(p.y) }));
    ops.push({
      op: 'line',
      points,
      stroke: color,
      sw: 1.5,
      dash: c.lineStyle === 'dashed' ? [6, 4] : undefined,
    });
    if (c.arrowEnd === 'arrow') {
      ops.push({
        op: 'polygon',
        points: arrowHead(g.end, g.endDir, 9).map((p) => ({ x: round(p.x), y: round(p.y) })),
        fill: color,
        stroke: null,
        sw: 0,
      });
    }
    if (c.arrowStart === 'arrow') {
      ops.push({
        op: 'polygon',
        points: arrowHead(g.start, g.startDir, 9).map((p) => ({ x: round(p.x), y: round(p.y) })),
        fill: color,
        stroke: null,
        sw: 0,
      });
    }
    if (c.label) {
      const w = textWidth(c.label, 11, 400) + 10;
      ops.push({
        op: 'rect',
        x: round(g.mid.x - w / 2),
        y: round(g.mid.y - 9),
        w: round(w),
        h: 18,
        r: 4,
        fill: PAGE_COLOR,
        stroke: BORDER,
        sw: 1,
      });
      ops.push(text(g.mid.x, g.mid.y + 4, c.label, 11, 400, INK, false, 'middle'));
    }
    rectBounds.push(g.bounds);
  }

  for (const item of ordered) if (item.itemType !== 'section') drawItem(ops, item, input, notes);

  const bounds = unionRects(rectBounds) ?? { x: 0, y: 0, width: 1, height: 1 };
  return {
    bounds: {
      x: round(bounds.x - MARGIN),
      y: round(bounds.y - MARGIN),
      width: round(bounds.width + MARGIN * 2),
      height: round(bounds.height + MARGIN * 2),
    },
    ops,
    notes: [...notes].sort(),
    itemCount: chosen.length,
  };
}

function drawItem(ops: DrawOp[], item: CanvasItem, input: SceneInput, notes: Set<ExportNoteCode>) {
  const box = displayRect(item);
  const style = parseStyle(item.style);
  const colour = style.color ? EXPORT_COLORS[style.color] : undefined;
  const pad = 12;
  const inner: Rect = {
    x: box.x + pad,
    y: box.y + pad,
    width: box.width - pad * 2,
    height: box.height - pad * 2,
  };
  const status = input.statusOf?.(item);
  const flag = (): void => {
    if (status !== 'missing' && status !== 'in_trash') return;
    const label =
      status === 'missing'
        ? (input.sourceMissingLabel ?? 'Source missing')
        : (input.inTrashLabel ?? 'In Trash');
    chip(ops, box.x + pad, box.y + box.height - pad - 18, label, WARN_TEXT, WARN_BG);
  };
  const frame = (fill: string, stroke: string | null = BORDER, r = 8): void => {
    ops.push({
      op: 'rect',
      x: box.x,
      y: box.y,
      w: box.width,
      h: box.height,
      r,
      fill,
      stroke,
      sw: 1,
    });
  };

  switch (item.itemType) {
    case 'section': {
      ops.push({
        op: 'rect',
        x: box.x,
        y: box.y,
        w: box.width,
        h: box.height,
        r: 12,
        fill: colour?.bg ?? null,
        stroke: colour?.text ?? INK_SOFT,
        sw: 1.5,
        dash: [8, 5],
      });
      const title = (item.content ?? '').trim() || '';
      ops.push(text(box.x + 16, box.y + 26, title, 15, 700, colour?.text ?? INK, false));
      if (style.collapsed) {
        // The count of cards hidden in a collapsed section.
        const count = [...(input.items as CanvasItem[])].filter(
          (m) => m.parentItemId === item.id,
        ).length;
        const label = input.collapsedLabel?.(count) ?? `${count} ${count === 1 ? 'card' : 'cards'}`;
        const w = textWidth(label, 11, 600) + 12;
        chip(ops, box.x + box.width - w - 12, box.y + 14, label, colour?.text ?? INK, '#ffffffcc');
      }
      return;
    }
    case 'shape': {
      const fill = colour?.bg ?? PAGE_COLOR;
      const kind = style.shape ?? 'rectangle';
      if (kind === 'ellipse') {
        ops.push({
          op: 'ellipse',
          cx: round(box.x + box.width / 2),
          cy: round(box.y + box.height / 2),
          rx: round(box.width / 2),
          ry: round(box.height / 2),
          fill,
          stroke: INK_SOFT,
          sw: 1.5,
        });
      } else if (kind === 'diamond') {
        ops.push({
          op: 'polygon',
          points: [
            { x: box.x + box.width / 2, y: box.y },
            { x: box.x + box.width, y: box.y + box.height / 2 },
            { x: box.x + box.width / 2, y: box.y + box.height },
            { x: box.x, y: box.y + box.height / 2 },
          ].map((p) => ({ x: round(p.x), y: round(p.y) })),
          fill,
          stroke: INK_SOFT,
          sw: 1.5,
        });
      } else {
        ops.push({
          op: 'rect',
          x: box.x,
          y: box.y,
          w: box.width,
          h: box.height,
          r: kind === 'rounded' ? 14 : 0,
          fill,
          stroke: INK_SOFT,
          sw: 1.5,
        });
      }
      const words = (item.textPreview ?? '').trim();
      if (words) {
        const { lines } = wrapText(words, box.width - 24, 13, 400, 4);
        const top = box.y + box.height / 2 - (lines.length * 18) / 2 + 13;
        for (const [n, l] of lines.entries()) {
          ops.push(text(box.x + box.width / 2, top + n * 18, l, 13, 400, INK, false, 'middle'));
        }
      }
      return;
    }
    case 'text': {
      const blocks = ensureBlocks(item, input);
      noteMath(blocks, notes);
      drawBlocks(
        ops,
        blocks,
        { ...box, x: box.x, y: box.y },
        INK,
        notes,
        style.textSize === 'heading'
          ? 22
          : style.textSize === 'large'
            ? 17
            : style.textSize === 'small'
              ? 11
              : 13,
      );
      return;
    }
    case 'sticky': {
      frame(colour?.bg ?? EXPORT_COLORS.yellow?.bg ?? PAGE_COLOR, null, 3);
      const blocks = ensureBlocks(item, input);
      noteMath(blocks, notes);
      drawBlocks(ops, blocks, inner, INK, notes);
      return;
    }
    case 'image': {
      const src = input.imageFor?.(item) ?? null;
      if (src) {
        ops.push({ op: 'image', x: box.x, y: box.y, w: box.width, h: box.height, src });
        ops.push({
          op: 'rect',
          x: box.x,
          y: box.y,
          w: box.width,
          h: box.height,
          r: 6,
          fill: null,
          stroke: BORDER,
          sw: 1,
        });
      } else {
        notes.add('image_unavailable');
        frame('#f3f2ef', BORDER, 6);
        ops.push(
          text(
            box.x + box.width / 2,
            box.y + box.height / 2 + 4,
            input.typeLabel?.('image') ?? 'Image',
            12,
            400,
            INK_SOFT,
            false,
            'middle',
          ),
        );
      }
      flag();
      return;
    }
    case 'highlight': {
      const hl = parseSnapshot(item.sourceSnapshot).color;
      const c = (hl && EXPORT_COLORS[hl]) || EXPORT_COLORS.yellow;
      ops.push({
        op: 'rect',
        x: box.x,
        y: box.y,
        w: box.width,
        h: box.height,
        r: 4,
        fill: c?.bg ?? PAGE_COLOR,
        stroke: null,
        sw: 0,
      });
      ops.push({
        op: 'rect',
        x: box.x,
        y: box.y,
        w: 4,
        h: box.height,
        r: 0,
        fill: c?.text ?? INK_SOFT,
        stroke: null,
        sw: 0,
      });
      const quote = snap(item, 'quote') || (item.textPreview ?? '').trim();
      const room = Math.max(1, Math.floor((box.height - pad * 2 - 22) / 17));
      const { lines, cut } = wrapText(quote, box.width - pad - 18, 13, 400, room);
      if (cut) notes.add('text_shortened');
      for (const [n, l] of lines.entries()) {
        ops.push(text(box.x + pad + 4, box.y + pad + 12 + n * 17, l, 13, 400, INK, true));
      }
      let x = box.x + pad + 4;
      const y = box.y + box.height - pad - 16;
      const cite = input.citationOf?.(item);
      if (cite) x += chip(ops, x, y, cite, c?.text ?? INK, '#ffffffb3') + 6;
      const page = parseSnapshot(item.sourceSnapshot).pageNumber;
      if (page) x += chip(ops, x, y, `p. ${page}`, INK_SOFT, '#ffffffb3') + 6;
      if (status === 'missing' || status === 'in_trash') {
        chip(
          ops,
          x,
          y,
          status === 'missing'
            ? (input.sourceMissingLabel ?? 'Source missing')
            : (input.inTrashLabel ?? 'In Trash'),
          WARN_TEXT,
          WARN_BG,
        );
      }
      return;
    }
    case 'reference': {
      frame(PAGE_COLOR);
      const title = snap(item, 'title') || (item.textPreview ?? '').trim();
      const { lines, cut } = wrapText(title, inner.width, 13, 700, 3);
      if (cut) notes.add('text_shortened');
      for (const [n, l] of lines.entries()) {
        ops.push(text(inner.x, inner.y + 12 + n * 17, l, 13, 700, INK, false));
      }
      const authors = snap(item, 'authors');
      if (authors) {
        const a = wrapText(authors, inner.width, 11, 400, 1).lines[0] ?? '';
        ops.push(text(inner.x, inner.y + 12 + lines.length * 17 + 4, a, 11, 400, INK_SOFT, false));
      }
      const cite = input.citationOf?.(item) ?? (snap(item, 'year') || null);
      if (cite) chip(ops, inner.x, box.y + box.height - pad - 18, cite, '#8a2a24', '#f6ece9');
      if (status === 'missing' || status === 'in_trash') {
        chip(
          ops,
          inner.x + (cite ? textWidth(cite, 11, 600) + 18 : 0),
          box.y + box.height - pad - 18,
          status === 'missing'
            ? (input.sourceMissingLabel ?? 'Source missing')
            : (input.inTrashLabel ?? 'In Trash'),
          WARN_TEXT,
          WARN_BG,
        );
      }
      return;
    }
    case 'note':
    case 'database_view':
    case 'canvas': {
      frame(PAGE_COLOR);
      const kind =
        input.typeLabel?.(item.itemType === 'note' ? 'note' : item.itemType) ?? item.itemType;
      ops.push(text(inner.x, inner.y + 10, kind, 10, 600, INK_SOFT, false));
      const title = snap(item, 'title') || (item.textPreview ?? '').trim();
      const { lines, cut } = wrapText(title, inner.width, 13, 700, 3);
      if (cut) notes.add('text_shortened');
      for (const [n, l] of lines.entries()) {
        ops.push(text(inner.x, inner.y + 28 + n * 17, l, 13, 700, INK, false));
      }
      flag();
      return;
    }
    default: {
      // card
      frame(colour?.bg ?? PAGE_COLOR);
      const blocks = ensureBlocks(item, input);
      noteMath(blocks, notes);
      drawBlocks(ops, blocks, inner, INK, notes);
      flag();
    }
  }
}

function noteMath(blocks: readonly CardBlock[], notes: Set<ExportNoteCode>): void {
  if (blocks.some((b) => b.math)) notes.add('maths_as_latex');
}
