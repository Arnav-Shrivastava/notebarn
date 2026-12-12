// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import RBush from 'rbush';
import type { Point, Rect } from './viewport';

/** Anything with an id and a world-space box: a canvas item, or a connector's bounds. */
export interface IndexedRect extends Rect {
  id: string;
}

interface Entry {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  id: string;
}

export type Direction = 'up' | 'down' | 'left' | 'right';

function toEntry(r: IndexedRect): Entry {
  return { minX: r.x, minY: r.y, maxX: r.x + r.width, maxY: r.y + r.height, id: r.id };
}

function toRect(e: Entry): IndexedRect {
  return { id: e.id, x: e.minX, y: e.minY, width: e.maxX - e.minX, height: e.maxY - e.minY };
}

/** Ray casting: is the point inside the polygon? */
function pointInPolygon(p: Point, poly: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i] as Point;
    const b = poly[j] as Point;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

function segmentsCross(a: Point, b: Point, c: Point, d: Point): boolean {
  const cross = (p: Point, q: Point, r: Point) =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

/** True when the box and the polygon overlap at all. */
export function rectMeetsPolygon(r: Rect, poly: readonly Point[]): boolean {
  if (poly.length < 3) return false;
  const corners: Point[] = [
    { x: r.x, y: r.y },
    { x: r.x + r.width, y: r.y },
    { x: r.x + r.width, y: r.y + r.height },
    { x: r.x, y: r.y + r.height },
  ];
  if (corners.some((c) => pointInPolygon(c, poly))) return true;
  if (poly.some((p) => p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height)) {
    return true;
  }
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i] as Point;
    const b = poly[(i + 1) % poly.length] as Point;
    for (let k = 0; k < 4; k++) {
      if (segmentsCross(a, b, corners[k] as Point, corners[(k + 1) % 4] as Point)) return true;
    }
  }
  return false;
}

/**
 * An R-tree over world-space boxes (spike S1, ADR 0003). Every visibility, hit, snapping, lasso
 * and minimap question goes through it, so none of them scans every item.
 */
export class SpatialIndex {
  private tree = new RBush<Entry>(16);
  private entries = new Map<string, Entry>();

  get size(): number {
    return this.entries.size;
  }

  /** Replaces everything with `rects`, loading them in bulk. */
  load(rects: Iterable<IndexedRect>): void {
    this.tree.clear();
    this.entries.clear();
    const list: Entry[] = [];
    for (const r of rects) {
      const e = toEntry(r);
      this.entries.set(r.id, e);
      list.push(e);
    }
    this.tree.load(list);
  }

  /** Adds a box, or moves it if the id is already indexed. */
  upsert(rect: IndexedRect): void {
    const old = this.entries.get(rect.id);
    if (old) this.tree.remove(old);
    const e = toEntry(rect);
    this.entries.set(rect.id, e);
    this.tree.insert(e);
  }

  remove(id: string): void {
    const old = this.entries.get(id);
    if (!old) return;
    this.tree.remove(old);
    this.entries.delete(id);
  }

  has(id: string): boolean {
    return this.entries.has(id);
  }

  get(id: string): IndexedRect | null {
    const e = this.entries.get(id);
    return e ? toRect(e) : null;
  }

  /** Ids of every box that overlaps `rect`. */
  search(rect: Rect): string[] {
    return this.tree
      .search({ minX: rect.x, minY: rect.y, maxX: rect.x + rect.width, maxY: rect.y + rect.height })
      .map((e) => e.id);
  }

  /** Boxes that overlap `rect`, with their geometry (for drawing the minimap and connectors). */
  searchRects(rect: Rect): IndexedRect[] {
    return this.tree
      .search({ minX: rect.x, minY: rect.y, maxX: rect.x + rect.width, maxY: rect.y + rect.height })
      .map(toRect);
  }

  /** Ids of every box under a point. The caller decides which is on top. */
  hit(p: Point): string[] {
    return this.tree.search({ minX: p.x, minY: p.y, maxX: p.x, maxY: p.y }).map((e) => e.id);
  }

  /** Ids of boxes that meet a polygon (the lasso), using the index to rule most out first. */
  insidePolygon(poly: readonly Point[]): string[] {
    if (poly.length < 3) return [];
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const p of poly) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
    return this.tree
      .search({ minX, minY, maxX, maxY })
      .filter((e) => rectMeetsPolygon(toRect(e), poly))
      .map((e) => e.id);
  }

  /** Boxes within `margin` world units of `rect`, other than `exceptId` (for snapping). */
  neighbours(rect: Rect, margin: number, exceptIds?: ReadonlySet<string>): IndexedRect[] {
    return this.searchRects({
      x: rect.x - margin,
      y: rect.y - margin,
      width: rect.width + margin * 2,
      height: rect.height + margin * 2,
    }).filter((r) => !exceptIds?.has(r.id));
  }

  /** The box around everything, or null when empty. */
  bounds(): Rect | null {
    if (this.entries.size === 0) return null;
    const root = this.tree.toJSON() as unknown as Entry;
    return {
      x: root.minX,
      y: root.minY,
      width: root.maxX - root.minX,
      height: root.maxY - root.minY,
    };
  }

  /**
   * The nearest box in a direction from `from`, for arrow-key navigation. A box counts when its
   * centre is past `from`'s centre in that direction. The score favours boxes straight ahead:
   * distance along the direction plus twice the sideways offset. Searches a growing window so
   * it only reads nearby boxes.
   */
  nearestInDirection(from: IndexedRect, direction: Direction): string | null {
    const cx = from.x + from.width / 2;
    const cy = from.y + from.height / 2;
    const all = this.bounds();
    if (!all) return null;
    const reach = Math.max(all.width, all.height) * 2 + 1;
    for (let radius = 800; ; radius *= 2) {
      let best: string | null = null;
      let bestScore = Number.POSITIVE_INFINITY;
      for (const r of this.searchRects({
        x: cx - radius,
        y: cy - radius,
        width: radius * 2,
        height: radius * 2,
      })) {
        if (r.id === from.id) continue;
        const rx = r.x + r.width / 2 - cx;
        const ry = r.y + r.height / 2 - cy;
        let along: number;
        let side: number;
        if (direction === 'right') [along, side] = [rx, ry];
        else if (direction === 'left') [along, side] = [-rx, ry];
        else if (direction === 'down') [along, side] = [ry, rx];
        else [along, side] = [-ry, rx];
        if (along <= 0.5) continue;
        const score = along + Math.abs(side) * 2;
        // Ties go to the smaller id so the answer never depends on tree order.
        if (score < bestScore || (score === bestScore && best !== null && r.id < best)) {
          bestScore = score;
          best = r.id;
        }
      }
      // A candidate inside the window can still lose to one just outside it; one more doubling
      // covers every box that could score lower.
      if (best !== null && bestScore <= radius) return best;
      if (radius > reach) return best;
    }
  }
}
