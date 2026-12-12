// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

export type Side = 'right' | 'left' | 'below' | 'above' | 'corner';

export interface Placement {
  x: number;
  y: number;
  side: Side;
  /** How much of the highlighted control the card covers, in square pixels. 0 is the goal. */
  overlap: number;
}

/** Past this height a control is a whole region; the highlight then marks only its first lines. */
const TALL = 220;
const BAND = 72;
const WIDE = 520;

/** The part of a control to ring: all of a small one, the first lines of a big one. */
export function focusRect(rect: Rect): Rect {
  return {
    x: rect.x,
    y: rect.y,
    width: Math.min(rect.width, WIDE),
    height: rect.height > TALL ? BAND : rect.height,
  };
}

function overlapArea(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

const clamp = (value: number, low: number, high: number) =>
  Math.min(Math.max(value, low), Math.max(low, high));

/**
 * Where to put the card so it does not cover the control it describes. It tries beside the
 * control first (right, left, below, above), then the corners of the window, and takes the first
 * place that fits inside the window and leaves the control (plus a margin) uncovered. When no
 * place is clear, it takes the one that covers the least.
 */
export function placeCard(
  target: Rect,
  card: Size,
  viewport: Size,
  options: { gap?: number; edge?: number; region?: Rect } = {},
): Placement {
  // A big control is ringed by its first lines only, but its whole area is kept clear when
  // there is room for that.
  if (options.region) {
    const strict = searchPlace(options.region, card, viewport, options);
    if (strict.overlap === 0) return strict;
  }
  return searchPlace(target, card, viewport, options);
}

function searchPlace(
  target: Rect,
  card: Size,
  viewport: Size,
  options: { gap?: number; edge?: number },
): Placement {
  const gap = options.gap ?? 14;
  const edge = options.edge ?? 12;
  const keepClear: Rect = {
    x: target.x - 4,
    y: target.y - 4,
    width: target.width + 8,
    height: target.height + 8,
  };
  const maxX = viewport.width - card.width - edge;
  const maxY = viewport.height - card.height - edge;
  const alignedY = clamp(target.y, edge, maxY);
  const alignedX = clamp(target.x, edge, maxX);
  const candidates: { x: number; y: number; side: Side }[] = [
    { x: target.x + target.width + gap, y: alignedY, side: 'right' },
    { x: target.x - card.width - gap, y: alignedY, side: 'left' },
    { x: alignedX, y: target.y + target.height + gap, side: 'below' },
    { x: alignedX, y: target.y - card.height - gap, side: 'above' },
    { x: maxX, y: maxY, side: 'corner' },
    { x: edge, y: maxY, side: 'corner' },
    { x: maxX, y: edge, side: 'corner' },
    { x: edge, y: edge, side: 'corner' },
  ];
  let best: Placement | null = null;
  for (const candidate of candidates) {
    const fits =
      candidate.x >= edge - 0.5 &&
      candidate.y >= edge - 0.5 &&
      candidate.x <= maxX + 0.5 &&
      candidate.y <= maxY + 0.5;
    const overlap = overlapArea({ ...candidate, ...card }, keepClear);
    if (fits && overlap === 0) return { ...candidate, overlap };
    const clamped = {
      ...candidate,
      x: clamp(candidate.x, edge, maxX),
      y: clamp(candidate.y, edge, maxY),
    };
    const covered = overlapArea({ ...clamped, ...card }, keepClear);
    if (!best || covered < best.overlap) best = { ...clamped, overlap: covered };
  }
  return best as Placement;
}
