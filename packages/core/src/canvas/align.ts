// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Rect } from './viewport';

export type AlignMode = 'left' | 'centre' | 'right' | 'top' | 'middle' | 'bottom';
export type DistributeAxis = 'horizontal' | 'vertical';

/** Keyboard nudge distances in world units: plain, with Shift, with Alt (spec 4.3 R7). */
export const NUDGE_STEP = 4;
export const NUDGE_STEP_LARGE = 40;
export const NUDGE_STEP_FINE = 1;
/** Resize by keyboard steps, in world units. */
export const RESIZE_STEP = 4;
export const RESIZE_STEP_LARGE = 40;

export interface IdRect extends Rect {
  id: string;
}

/** The new boxes after aligning `rects` to the edge or middle of their common bounds. */
export function alignRects(rects: readonly IdRect[], mode: AlignMode): Map<string, Rect> {
  const out = new Map<string, Rect>();
  if (rects.length < 2) return out;
  const left = Math.min(...rects.map((r) => r.x));
  const right = Math.max(...rects.map((r) => r.x + r.width));
  const top = Math.min(...rects.map((r) => r.y));
  const bottom = Math.max(...rects.map((r) => r.y + r.height));
  for (const r of rects) {
    const next = { x: r.x, y: r.y, width: r.width, height: r.height };
    if (mode === 'left') next.x = left;
    else if (mode === 'right') next.x = right - r.width;
    else if (mode === 'centre') next.x = (left + right) / 2 - r.width / 2;
    else if (mode === 'top') next.y = top;
    else if (mode === 'bottom') next.y = bottom - r.height;
    else next.y = (top + bottom) / 2 - r.height / 2;
    out.set(r.id, next);
  }
  return out;
}

/**
 * Spreads `rects` so the gaps between them are equal along `axis`. The two outermost boxes stay
 * where they are. Needs three or more boxes. Ties in position are broken by id so the result
 * is the same every time.
 */
export function distributeRects(rects: readonly IdRect[], axis: DistributeAxis): Map<string, Rect> {
  const out = new Map<string, Rect>();
  if (rects.length < 3) return out;
  const horizontal = axis === 'horizontal';
  const start = (r: Rect) => (horizontal ? r.x : r.y);
  const size = (r: Rect) => (horizontal ? r.width : r.height);
  const sorted = [...rects].sort((a, b) => start(a) - start(b) || (a.id < b.id ? -1 : 1));
  const first = sorted[0] as IdRect;
  const last = sorted[sorted.length - 1] as IdRect;
  const span = start(last) + size(last) - start(first);
  const total = sorted.reduce((sum, r) => sum + size(r), 0);
  const gap = (span - total) / (sorted.length - 1);
  let cursor = start(first);
  for (const r of sorted) {
    const next = { x: r.x, y: r.y, width: r.width, height: r.height };
    if (horizontal) next.x = cursor;
    else next.y = cursor;
    cursor += size(r) + gap;
    out.set(r.id, next);
  }
  return out;
}

/** The nudge distance for a key press: Alt is fine (1), Shift is large (40), else 4. */
export function nudgeDistance(modifiers: { shift: boolean; alt: boolean }): number {
  if (modifiers.alt) return NUDGE_STEP_FINE;
  return modifiers.shift ? NUDGE_STEP_LARGE : NUDGE_STEP;
}
