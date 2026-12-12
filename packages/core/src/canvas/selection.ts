// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { CanvasItem } from '../generated/types';
import type { SpatialIndex } from './spatial-index';
import { type Point, type Rect, unionRects } from './viewport';

/** The ids of every item in the same group as any of `ids`, plus `ids` themselves. */
export function withGroupMembers(
  items: ReadonlyMap<string, CanvasItem>,
  ids: Iterable<string>,
): string[] {
  const chosen = new Set(ids);
  const groups = new Set<string>();
  for (const id of chosen) {
    const g = items.get(id)?.groupId;
    if (g) groups.add(g);
  }
  if (groups.size > 0) {
    for (const item of items.values()) {
      if (item.groupId && groups.has(item.groupId)) chosen.add(item.id);
    }
  }
  return [...chosen];
}

/** Adds `id` to the selection, or removes it when it is already there. */
export function toggleId(current: readonly string[], id: string): string[] {
  return current.includes(id) ? current.filter((c) => c !== id) : [...current, id];
}

/** Items whose box meets the rectangle (a marquee drag). */
export function selectInRect(index: SpatialIndex, rect: Rect): string[] {
  return index.search(rect);
}

/** Items whose box meets the freehand polygon (the lasso). A stroke of under 3 points selects nothing. */
export function selectInPolygon(index: SpatialIndex, polygon: readonly Point[]): string[] {
  return polygon.length < 3 ? [] : index.insidePolygon(polygon);
}

/** The box around a selection, or `null` when it is empty. */
export function selectionBounds(
  items: ReadonlyMap<string, CanvasItem>,
  ids: readonly string[],
): Rect | null {
  const rects: Rect[] = [];
  for (const id of ids) {
    const i = items.get(id);
    if (i) rects.push({ x: i.x, y: i.y, width: i.width, height: i.height });
  }
  return unionRects(rects);
}

/** The selected items split into those that can change and those that are locked. */
export function splitLocked(
  items: ReadonlyMap<string, CanvasItem>,
  ids: readonly string[],
): { editable: CanvasItem[]; locked: CanvasItem[] } {
  const editable: CanvasItem[] = [];
  const locked: CanvasItem[] = [];
  for (const id of ids) {
    const i = items.get(id);
    if (!i) continue;
    (i.isLocked ? locked : editable).push(i);
  }
  return { editable, locked };
}

/** Two selections hold the same ids, in any order. */
export function sameSelection(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((id) => set.has(id));
}
