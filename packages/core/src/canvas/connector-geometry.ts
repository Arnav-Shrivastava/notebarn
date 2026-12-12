// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Point, Rect } from './viewport';

export type Side = 'top' | 'right' | 'bottom' | 'left';

/** A connector's path in world space. Drawing, hit testing and (later) export share it. */
export type ConnectorPath =
  | { kind: 'line'; points: Point[] }
  | { kind: 'cubic'; p0: Point; c1: Point; c2: Point; p3: Point };

export interface ConnectorGeometry {
  path: ConnectorPath;
  start: Point;
  end: Point;
  /** Unit direction the line arrives from at each end (for arrow heads). */
  startDir: Point;
  endDir: Point;
  /** Where the label sits. */
  mid: Point;
  bounds: Rect;
}

const NORMAL: Record<Side, Point> = {
  top: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
};

export function anchorPoint(r: Rect, side: Side): Point {
  switch (side) {
    case 'top':
      return { x: r.x + r.width / 2, y: r.y };
    case 'right':
      return { x: r.x + r.width, y: r.y + r.height / 2 };
    case 'bottom':
      return { x: r.x + r.width / 2, y: r.y + r.height };
    default:
      return { x: r.x, y: r.y + r.height / 2 };
  }
}

/** The facing sides of two boxes: left and right when they sit side by side, else top and bottom. */
export function autoSides(a: Rect, b: Rect): [Side, Side] {
  const dx = b.x + b.width / 2 - (a.x + a.width / 2);
  const dy = b.y + b.height / 2 - (a.y + a.height / 2);
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? ['right', 'left'] : ['left', 'right'];
  return dy >= 0 ? ['bottom', 'top'] : ['top', 'bottom'];
}

function unit(p: Point): Point {
  const len = Math.hypot(p.x, p.y) || 1;
  return { x: p.x / len, y: p.y / len };
}

function cubicAt(p0: Point, c1: Point, c2: Point, p3: Point, t: number): Point {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return {
    x: a * p0.x + b * c1.x + c * c2.x + d * p3.x,
    y: a * p0.y + b * c1.y + c * c2.y + d * p3.y,
  };
}

function boundsOf(points: readonly Point[]): Rect {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/**
 * The geometry of a connector between two boxes. `'auto'` sides pick the facing sides. Curves
 * leave and arrive along each side's normal; elbows go out, across and in at right angles.
 */
export function connectorGeometry(
  from: Rect,
  to: Rect,
  route: string,
  fromSide: string,
  toSide: string,
): ConnectorGeometry {
  const [autoFrom, autoTo] = autoSides(from, to);
  const sFrom = (fromSide === 'auto' ? autoFrom : fromSide) as Side;
  const sTo = (toSide === 'auto' ? autoTo : toSide) as Side;
  const start = anchorPoint(from, sFrom);
  const end = anchorPoint(to, sTo);
  const nFrom = NORMAL[sFrom] ?? NORMAL.right;
  const nTo = NORMAL[sTo] ?? NORMAL.left;

  if (route === 'straight') {
    const dir = unit({ x: end.x - start.x, y: end.y - start.y });
    return {
      path: { kind: 'line', points: [start, end] },
      start,
      end,
      startDir: { x: -dir.x, y: -dir.y },
      endDir: dir,
      mid: { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 },
      bounds: boundsOf([start, end]),
    };
  }

  if (route === 'elbow') {
    const out = 24;
    const a = { x: start.x + nFrom.x * out, y: start.y + nFrom.y * out };
    const b = { x: end.x + nTo.x * out, y: end.y + nTo.y * out };
    const horizontalFirst = sFrom === 'left' || sFrom === 'right';
    const bend = horizontalFirst
      ? [
          { x: (a.x + b.x) / 2, y: a.y },
          { x: (a.x + b.x) / 2, y: b.y },
        ]
      : [
          { x: a.x, y: (a.y + b.y) / 2 },
          { x: b.x, y: (a.y + b.y) / 2 },
        ];
    const points = [start, a, ...bend, b, end];
    const m1 = bend[0] as Point;
    const m2 = bend[1] as Point;
    return {
      path: { kind: 'line', points },
      start,
      end,
      startDir: { x: nFrom.x, y: nFrom.y },
      endDir: { x: -nTo.x, y: -nTo.y },
      mid: { x: (m1.x + m2.x) / 2, y: (m1.y + m2.y) / 2 },
      bounds: boundsOf(points),
    };
  }

  // Curve: control points pushed out along each side's normal, by a third of the distance.
  const reach = Math.max(40, Math.hypot(end.x - start.x, end.y - start.y) / 3);
  const c1 = { x: start.x + nFrom.x * reach, y: start.y + nFrom.y * reach };
  const c2 = { x: end.x + nTo.x * reach, y: end.y + nTo.y * reach };
  return {
    path: { kind: 'cubic', p0: start, c1, c2, p3: end },
    start,
    end,
    startDir: { x: nFrom.x, y: nFrom.y },
    endDir: { x: -nTo.x, y: -nTo.y },
    mid: cubicAt(start, c1, c2, end, 0.5),
    // The control points bound the curve, so this box is safe for culling.
    bounds: boundsOf([start, c1, c2, end]),
  };
}

/** Points along the path, for hit testing and drawing to simple outputs. */
export function samplePath(path: ConnectorPath, segments = 24): Point[] {
  if (path.kind === 'line') return path.points;
  const out: Point[] = [];
  for (let i = 0; i <= segments; i++)
    out.push(cubicAt(path.p0, path.c1, path.c2, path.p3, i / segments));
  return out;
}

/** The distance from a point to the path, in world units. */
export function distanceToPath(path: ConnectorPath, p: Point): number {
  const pts = samplePath(path);
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i] as Point;
    const b = pts[i + 1] as Point;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const t =
      len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
    best = Math.min(best, Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)));
  }
  return best;
}

/** The three corners of an arrow head whose tip is at `tip`, pointing along `dir`. */
export function arrowHead(tip: Point, dir: Point, size: number): [Point, Point, Point] {
  const d = unit(dir);
  const back = { x: tip.x - d.x * size, y: tip.y - d.y * size };
  const side = { x: -d.y * size * 0.5, y: d.x * size * 0.5 };
  return [
    tip,
    { x: back.x + side.x, y: back.y + side.y },
    { x: back.x - side.x, y: back.y - side.y },
  ];
}

/** The side of `r` the point is nearest to. Used when a connector end is dropped on an item. */
export function nearestSide(r: Rect, p: Point): Side {
  const cx = r.x + r.width / 2;
  const cy = r.y + r.height / 2;
  // Distances are scaled by the box so a wide box does not always answer "top" or "bottom".
  const dx = (p.x - cx) / Math.max(1, r.width);
  const dy = (p.y - cy) / Math.max(1, r.height);
  if (Math.abs(dx) >= Math.abs(dy)) return dx < 0 ? 'left' : 'right';
  return dy < 0 ? 'top' : 'bottom';
}
