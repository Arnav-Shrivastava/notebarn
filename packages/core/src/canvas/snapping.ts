// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Rect } from './viewport';

/** A guide line in world space: a vertical line at `x = position` or a horizontal one at `y`. */
export interface SnapGuide {
  axis: 'x' | 'y';
  position: number;
  from: number;
  to: number;
}

export interface SnapResult {
  dx: number;
  dy: number;
  guides: SnapGuide[];
}

/** How close, in screen pixels, an edge or centre must be before it snaps. */
export const SNAP_THRESHOLD_PX = 6;
/** Grid spacing in world units when the grid is on. */
export const GRID_SIZE = 24;

const lines = (r: Rect, axis: 'x' | 'y'): number[] =>
  axis === 'x'
    ? [r.x, r.x + r.width / 2, r.x + r.width]
    : [r.y, r.y + r.height / 2, r.y + r.height];

function bestOnAxis(
  moving: Rect,
  others: readonly Rect[],
  axis: 'x' | 'y',
  threshold: number,
): { delta: number; position: number } | null {
  let best: { delta: number; position: number } | null = null;
  for (const m of lines(moving, axis)) {
    for (const o of others) {
      for (const t of lines(o, axis)) {
        const delta = t - m;
        if (Math.abs(delta) > threshold) continue;
        if (
          !best ||
          Math.abs(delta) < Math.abs(best.delta) ||
          (Math.abs(delta) === Math.abs(best.delta) && t < best.position)
        ) {
          best = { delta, position: t };
        }
      }
    }
  }
  return best;
}

/**
 * Where `moving` should snap: to the edges and centres of `others` (found with a neighbour query,
 * not a scan), else to the grid. `threshold` is in world units (screen pixels divided by zoom).
 * Returns the offset to apply and the guides to draw.
 */
export function computeSnap(
  moving: Rect,
  others: readonly Rect[],
  threshold: number,
  grid: number | null = null,
): SnapResult {
  const guides: SnapGuide[] = [];
  let dx = 0;
  let dy = 0;
  const bx = bestOnAxis(moving, others, 'x', threshold);
  const by = bestOnAxis(moving, others, 'y', threshold);
  if (bx) dx = bx.delta;
  else if (grid) {
    const snapped = Math.round(moving.x / grid) * grid;
    if (Math.abs(snapped - moving.x) <= threshold) dx = snapped - moving.x;
  }
  if (by) dy = by.delta;
  else if (grid) {
    const snapped = Math.round(moving.y / grid) * grid;
    if (Math.abs(snapped - moving.y) <= threshold) dy = snapped - moving.y;
  }
  const placed: Rect = { ...moving, x: moving.x + dx, y: moving.y + dy };
  if (bx) {
    const touching = others.filter((o) =>
      lines(o, 'x').some((v) => Math.abs(v - bx.position) < 1e-6),
    );
    const ys = [placed, ...touching].flatMap((r) => [r.y, r.y + r.height]);
    guides.push({ axis: 'x', position: bx.position, from: Math.min(...ys), to: Math.max(...ys) });
  }
  if (by) {
    const touching = others.filter((o) =>
      lines(o, 'y').some((v) => Math.abs(v - by.position) < 1e-6),
    );
    const xs = [placed, ...touching].flatMap((r) => [r.x, r.x + r.width]);
    guides.push({ axis: 'y', position: by.position, from: Math.min(...xs), to: Math.max(...xs) });
  }
  return { dx, dy, guides };
}
