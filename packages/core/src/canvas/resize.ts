// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Point, Rect } from './viewport';

/** The eight resize handles: corners and edge middles. */
export const RESIZE_HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const;
export type ResizeHandle = (typeof RESIZE_HANDLES)[number];

/** Smallest an item can be made, in world units. */
export const MIN_ITEM_SIZE = { width: 48, height: 32 } as const;

/** Where a handle sits on a box, in the box's own space. */
export function handlePoint(r: Rect, handle: ResizeHandle): Point {
  const x = handle.includes('w') ? r.x : handle.includes('e') ? r.x + r.width : r.x + r.width / 2;
  const y = handle.includes('n') ? r.y : handle.includes('s') ? r.y + r.height : r.y + r.height / 2;
  return { x, y };
}

export interface ResizeOptions {
  /** Shift: keep the proportions of the box the gesture started with. */
  keepAspect?: boolean;
  min?: { width: number; height: number };
}

/**
 * The box after dragging `handle` by (`dx`, `dy`) world units from `origin`. The opposite edge
 * or corner stays put. Width and height never go below the minimum, and with `keepAspect` a
 * corner keeps the starting proportions (an edge handle ignores it, as there is no second axis
 * to follow).
 */
export function resizeRect(
  origin: Rect,
  handle: ResizeHandle,
  dx: number,
  dy: number,
  options: ResizeOptions = {},
): Rect {
  const min = options.min ?? MIN_ITEM_SIZE;
  const west = handle.includes('w');
  const east = handle.includes('e');
  const north = handle.includes('n');
  const south = handle.includes('s');

  let width = origin.width + (east ? dx : west ? -dx : 0);
  let height = origin.height + (south ? dy : north ? -dy : 0);

  const corner = (west || east) && (north || south);
  if (options.keepAspect && corner && origin.width > 0 && origin.height > 0) {
    const ratio = origin.width / origin.height;
    // Follow whichever axis the pointer moved further in proportion.
    if (
      Math.abs(width - origin.width) / origin.width >=
      Math.abs(height - origin.height) / origin.height
    ) {
      height = width / ratio;
    } else {
      width = height * ratio;
    }
    // Raising a minimum on one axis raises the other, so the proportions hold.
    if (width < min.width) {
      width = min.width;
      height = width / ratio;
    }
    if (height < min.height) {
      height = min.height;
      width = height * ratio;
    }
  } else {
    width = Math.max(min.width, width);
    height = Math.max(min.height, height);
  }

  const x = west ? origin.x + origin.width - width : origin.x;
  const y = north ? origin.y + origin.height - height : origin.y;
  return { x, y, width, height };
}

/** A resize by keyboard: grows or shrinks the box from its bottom-right corner. */
export function resizeByKeys(
  origin: Rect,
  direction: 'up' | 'down' | 'left' | 'right',
  step: number,
  min: { width: number; height: number } = MIN_ITEM_SIZE,
): Rect {
  const dx = direction === 'right' ? step : direction === 'left' ? -step : 0;
  const dy = direction === 'down' ? step : direction === 'up' ? -step : 0;
  return resizeRect(origin, 'se', dx, dy, { min });
}

/**
 * Where each box goes when the box around them all goes from `from` to `to`: every box keeps its
 * place and size relative to the whole, so a group scales as one.
 */
export function scaleRectsBetween(
  origins: ReadonlyMap<string, Rect>,
  from: Rect,
  to: Rect,
): Map<string, Rect> {
  const sx = from.width > 0 ? to.width / from.width : 1;
  const sy = from.height > 0 ? to.height / from.height : 1;
  const out = new Map<string, Rect>();
  for (const [id, r] of origins) {
    out.set(id, {
      x: to.x + (r.x - from.x) * sx,
      y: to.y + (r.y - from.y) * sy,
      width: r.width * sx,
      height: r.height * sy,
    });
  }
  return out;
}
