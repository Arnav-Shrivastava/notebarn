// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { NewCanvasItem } from '../generated/types';
import type { CanvasSourceSnapshot } from './model';
import { type Point, type Rect, rectsIntersect } from './viewport';

/**
 * Putting a person's reading on the canvas (prompt 4.4): what the three drag payloads carry, the
 * canvas item each one becomes, where a card goes when it is added without dragging, and how
 * "Add all highlights" lays a paper's highlights out. Nothing here touches the database or the
 * screen.
 */

export const HIGHLIGHT_DRAG_MIME = 'application/notebarn-highlight';
export const REFERENCE_DRAG_MIME = 'application/notebarn-reference';
export const PAGE_DRAG_MIME = 'application/notebarn-page';

/** What a highlight carries when it is dragged from the reader (the sidebar or the page). */
export interface HighlightDragPayload {
  annotationId: string;
  attachmentId: string;
  referenceId: string | null;
  pageNumber: number;
  text: string | null;
  comment: string | null;
  color: string | null;
  citationKey: string | null;
  /** `highlight`, `note` or `area`. Absent in drags made before this field existed. */
  annotationType?: string | null;
}

/** What a library row, board card or gallery card carries when it is dragged. */
export interface ReferenceDragPayload {
  id: string;
  title: string;
  authors: string | null;
  year: string | null;
  citationKey: string | null;
}

/** What a page in the sidebar carries when it is dragged. */
export interface PageDragPayload {
  id: string;
  title: string;
}

export type SourceDrop =
  | { kind: 'highlight'; payload: HighlightDragPayload }
  | { kind: 'reference'; payload: ReferenceDragPayload }
  | { kind: 'page'; payload: PageDragPayload };

function parseObject(raw: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(raw) as unknown;
    return typeof v === 'object' && v !== null && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

const text = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

/** Reads the highlight payload from drag data; `null` for anything that is not one. */
export function parseHighlightPayload(raw: string): HighlightDragPayload | null {
  const o = parseObject(raw);
  const annotationId = o ? text(o.annotationId) : null;
  const attachmentId = o ? text(o.attachmentId) : null;
  if (!o || !annotationId || !attachmentId) return null;
  return {
    annotationId,
    attachmentId,
    referenceId: text(o.referenceId),
    pageNumber: typeof o.pageNumber === 'number' ? o.pageNumber : 1,
    text: text(o.text),
    comment: text(o.comment),
    color: text(o.color),
    citationKey: text(o.citationKey),
    annotationType: text(o.annotationType),
  };
}

export function parseReferencePayload(raw: string): ReferenceDragPayload | null {
  const o = parseObject(raw);
  const id = o ? text(o.id) : null;
  if (!o || !id) return null;
  return {
    id,
    title: text(o.title) ?? '',
    authors: text(o.authors),
    year: text(o.year),
    citationKey: text(o.citationKey),
  };
}

export function parsePagePayload(raw: string): PageDragPayload | null {
  const o = parseObject(raw);
  const id = o ? text(o.id) : null;
  if (!o || !id) return null;
  return { id, title: text(o.title) ?? '' };
}

/** Which of the three source payloads drag data holds, if any. */
export function readSourceDrop(get: (mime: string) => string): SourceDrop | null {
  const highlight = parseHighlightPayload(get(HIGHLIGHT_DRAG_MIME));
  if (highlight) return { kind: 'highlight', payload: highlight };
  const reference = parseReferencePayload(get(REFERENCE_DRAG_MIME));
  if (reference) return { kind: 'reference', payload: reference };
  const page = parsePagePayload(get(PAGE_DRAG_MIME));
  if (page) return { kind: 'page', payload: page };
  return null;
}

/** The mime types that mean "this drag can be dropped on a canvas". */
export const CANVAS_DROP_TYPES = [HIGHLIGHT_DRAG_MIME, REFERENCE_DRAG_MIME, PAGE_DRAG_MIME];

/** The size a dropped item starts at, in world units. */
export const SOURCE_SIZES = {
  highlight: { width: 280, height: 150 },
  area: { width: 240, height: 80 },
  reference: { width: 280, height: 120 },
  page: { width: 260, height: 120 },
} as const;

/** A canvas item to create from a source: everything but its id, position and order. */
export type SourceItemSpec = Omit<NewCanvasItem, 'id' | 'x' | 'y' | 'orderKey'> & {
  width: number;
  height: number;
};

export function highlightSpec(p: HighlightDragPayload): SourceItemSpec {
  const area = p.annotationType === 'area';
  const snapshot: CanvasSourceSnapshot = {
    quote: area ? `Area on page ${p.pageNumber}` : (p.text ?? p.comment ?? ''),
    pageNumber: p.pageNumber,
    annotationType: p.annotationType ?? 'highlight',
    ...(p.color ? { color: p.color } : {}),
    ...(p.referenceId ? { referenceId: p.referenceId } : {}),
    attachmentId: p.attachmentId,
    ...(p.citationKey ? { citationKey: p.citationKey } : {}),
  };
  const size = area ? SOURCE_SIZES.area : SOURCE_SIZES.highlight;
  return {
    itemType: 'highlight',
    sourceType: 'annotation',
    sourceId: p.annotationId,
    sourceSnapshot: JSON.stringify(snapshot),
    textPreview: snapshot.quote ?? null,
    width: size.width,
    height: size.height,
  };
}

export function referenceSpec(p: ReferenceDragPayload): SourceItemSpec {
  const snapshot: CanvasSourceSnapshot = {
    title: p.title,
    ...(p.authors ? { authors: p.authors } : {}),
    ...(p.year ? { year: p.year } : {}),
    ...(p.citationKey ? { citationKey: p.citationKey } : {}),
  };
  return {
    itemType: 'reference',
    sourceType: 'reference',
    sourceId: p.id,
    sourceSnapshot: JSON.stringify(snapshot),
    textPreview: p.title,
    width: SOURCE_SIZES.reference.width,
    height: SOURCE_SIZES.reference.height,
  };
}

export function pageSpec(p: PageDragPayload): SourceItemSpec {
  return {
    itemType: 'note',
    sourceType: 'page',
    sourceId: p.id,
    sourceSnapshot: JSON.stringify({ title: p.title } satisfies CanvasSourceSnapshot),
    textPreview: p.title,
    width: SOURCE_SIZES.page.width,
    height: SOURCE_SIZES.page.height,
  };
}

export function sourceSpec(drop: SourceDrop): SourceItemSpec {
  if (drop.kind === 'highlight') return highlightSpec(drop.payload);
  if (drop.kind === 'reference') return referenceSpec(drop.payload);
  return pageSpec(drop.payload);
}

/** The first spot, searching outward from `from`, where a box of `size` meets none of `taken`. */
export function freeSpot(
  taken: readonly Rect[],
  from: Point,
  size: { width: number; height: number },
  gap = 24,
  maxRings = 40,
): Point {
  const stepX = size.width + gap;
  const stepY = size.height + gap;
  const fits = (p: Point) =>
    !taken.some((t) =>
      rectsIntersect(
        { x: p.x - gap / 2, y: p.y - gap / 2, width: size.width + gap, height: size.height + gap },
        t,
      ),
    );
  if (fits(from)) return from;
  for (let ring = 1; ring <= maxRings; ring++) {
    // Walk the square ring of cells `ring` steps away, starting top left and going clockwise.
    for (let i = -ring; i <= ring; i++) {
      for (const [cx, cy] of [
        [i, -ring],
        [ring, i],
        [-i, ring],
        [-ring, -i],
      ] as [number, number][]) {
        const p = { x: from.x + cx * stepX, y: from.y + cy * stepY };
        if (fits(p)) return p;
      }
    }
  }
  const bottom = taken.reduce((m, t) => Math.max(m, t.y + t.height), from.y);
  return { x: from.x, y: bottom + gap };
}

/** The positions of `count` boxes of `size` in a grid `columns` wide, from `origin`. */
export function gridPositions(
  count: number,
  origin: Point,
  size: { width: number; height: number },
  columns: number,
  gap = 24,
): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < count; i++) {
    out.push({
      x: origin.x + (i % columns) * (size.width + gap),
      y: origin.y + Math.floor(i / columns) * (size.height + gap),
    });
  }
  return out;
}

/** The size a section needs to hold a grid of `count` boxes, with room for its title. */
export function sectionForGrid(
  count: number,
  size: { width: number; height: number },
  columns: number,
  gap = 24,
  padding = 24,
  titleHeight = 48,
): { width: number; height: number; columns: number; rows: number } {
  const cols = Math.max(1, Math.min(columns, count));
  const rows = Math.max(1, Math.ceil(count / cols));
  return {
    columns: cols,
    rows,
    width: cols * size.width + (cols - 1) * gap + padding * 2,
    height: rows * size.height + (rows - 1) * gap + padding * 2 + titleHeight,
  };
}

/** The columns an "Add all" grid uses: close to square, never wider than 4. */
export function gridColumns(count: number): number {
  return Math.max(1, Math.min(4, Math.ceil(Math.sqrt(count))));
}

export interface AnnotationLike {
  id: string;
  pageNumber: number;
  annotationType: string;
  text: string | null;
  comment: string | null;
  color: string | null;
  positionData: string | null;
  createdAt: string;
}

/** Reading order of a paper's annotations: page, then top to bottom on the page, then oldest. */
export function annotationOrder<T extends AnnotationLike>(list: readonly T[]): T[] {
  const top = (a: AnnotationLike): number => {
    if (!a.positionData) return 0;
    try {
      const v = JSON.parse(a.positionData) as {
        rects?: { y?: number; top?: number }[];
        boundingRect?: { y?: number; top?: number };
        y?: number;
      };
      const r = v.rects?.[0] ?? v.boundingRect ?? v;
      const y = (r as { y?: number; top?: number }).y ?? (r as { top?: number }).top ?? v.y;
      return typeof y === 'number' ? y : 0;
    } catch {
      return 0;
    }
  };
  return [...list].sort(
    (a, b) =>
      a.pageNumber - b.pageNumber ||
      top(a) - top(b) ||
      (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0) ||
      (a.id < b.id ? -1 : 1),
  );
}

/** The annotation a payload for "Add all" is built from. */
export function highlightPayloadOf(
  a: AnnotationLike,
  context: {
    attachmentId: string;
    referenceId: string | null;
    citationKey: string | null;
  },
): HighlightDragPayload {
  return {
    annotationId: a.id,
    attachmentId: context.attachmentId,
    referenceId: context.referenceId,
    pageNumber: a.pageNumber,
    text: a.text,
    comment: a.comment,
    color: a.color,
    citationKey: context.citationKey,
    annotationType: a.annotationType,
  };
}

export interface AddAllPlan {
  /** The titled section that holds the cards. */
  section: { x: number; y: number; width: number; height: number; title: string };
  /** One card per new annotation, at its place in the grid (world units). */
  cards: { spec: SourceItemSpec; annotationId: string; x: number; y: number }[];
  /** How many annotations were left out because they are already on the canvas. */
  skipped: number;
}

/**
 * "Add all highlights from this paper" (4.4 R6): a section titled with the paper and one card per
 * annotation in a grid in reading order. Running it again adds only what is not yet on the
 * canvas (`existing` holds the annotation ids already there), and nothing at all when there is
 * nothing new, so no empty section is made. `null` when there is nothing to add.
 */
export function planAddAll(input: {
  title: string;
  /** In reading order (`annotationOrder`). */
  annotations: readonly HighlightDragPayload[];
  existing: ReadonlySet<string>;
  /** Boxes already on the canvas, to find free space for the section. */
  taken: readonly Rect[];
  /** Where to start looking for free space (the middle of the last view). */
  from: Point;
}): AddAllPlan | null {
  const fresh = input.annotations.filter((a) => !input.existing.has(a.annotationId));
  const skipped = input.annotations.length - fresh.length;
  if (fresh.length === 0) return null;
  const cell = { width: SOURCE_SIZES.highlight.width, height: SOURCE_SIZES.highlight.height };
  const columns = gridColumns(fresh.length);
  const box = sectionForGrid(fresh.length, cell, columns);
  const at = freeSpot(input.taken, input.from, box, 48);
  const padding = 24;
  const titleHeight = 48;
  const spots = gridPositions(
    fresh.length,
    { x: at.x + padding, y: at.y + padding + titleHeight },
    cell,
    box.columns,
  );
  return {
    section: { x: at.x, y: at.y, width: box.width, height: box.height, title: input.title },
    cards: fresh.map((payload, i) => ({
      spec: highlightSpec(payload),
      annotationId: payload.annotationId,
      x: (spots[i] as Point).x,
      y: (spots[i] as Point).y,
    })),
    skipped,
  };
}
