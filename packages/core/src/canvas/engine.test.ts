// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { BENCH_SEED, generateBenchCanvas, mulberry32 } from './bench-data';
import {
  arrowHead,
  autoSides,
  connectorGeometry,
  distanceToPath,
  samplePath,
} from './connector-geometry';
import { readingOrder } from './navigation';
import { computeSnap } from './snapping';
import { type IndexedRect, rectMeetsPolygon, SpatialIndex } from './spatial-index';
import {
  clampZoom,
  easeInOut,
  fitViewport,
  interpolateViewport,
  normalizeWheelDelta,
  panBy,
  screenToWorld,
  scrollIntoView,
  unionRects,
  visibleWorldRect,
  wheelZoomFactor,
  worldToScreen,
  ZOOM_LIMITS,
  zoomAt,
} from './viewport';

const box = (id: string, x: number, y: number, width = 100, height = 50): IndexedRect => ({
  id,
  x,
  y,
  width,
  height,
});

describe('viewport maths', () => {
  it('maps between world and screen both ways', () => {
    const v = { x: 100, y: -40, zoom: 2 };
    expect(worldToScreen(v, { x: 10, y: 20 })).toEqual({ x: 120, y: 0 });
    expect(screenToWorld(v, { x: 120, y: 0 })).toEqual({ x: 10, y: 20 });
  });

  it('zooms about the cursor so the point under it stays put', () => {
    const v = { x: 30, y: 50, zoom: 1 };
    const cursor = { x: 400, y: 300 };
    const before = screenToWorld(v, cursor);
    const next = zoomAt(v, cursor, 2.5);
    expect(next.zoom).toBe(2.5);
    const after = screenToWorld(next, cursor);
    expect(after.x).toBeCloseTo(before.x, 9);
    expect(after.y).toBeCloseTo(before.y, 9);
  });

  it('clamps zoom to 10 % and 400 %', () => {
    expect(ZOOM_LIMITS).toEqual({ min: 0.1, max: 4 });
    expect(clampZoom(0.01)).toBe(0.1);
    expect(clampZoom(10)).toBe(4);
    expect(clampZoom(Number.NaN)).toBe(1);
    expect(zoomAt({ x: 0, y: 0, zoom: 1 }, { x: 0, y: 0 }, 99).zoom).toBe(4);
  });

  it('normalises wheel deltas and turns them into gentle zoom factors', () => {
    expect(normalizeWheelDelta(3, 1)).toBe(48);
    expect(normalizeWheelDelta(1, 2, 600)).toBe(600);
    expect(normalizeWheelDelta(12, 0)).toBe(12);
    expect(wheelZoomFactor(-10)).toBeGreaterThan(1);
    expect(wheelZoomFactor(10)).toBeLessThan(1);
    expect(wheelZoomFactor(10_000)).toBeCloseTo(wheelZoomFactor(60), 12);
  });

  it('computes the visible world rectangle with overscan', () => {
    const r = visibleWorldRect({ x: -200, y: -100, zoom: 2 }, 800, 600, 300);
    expect(r).toEqual({ x: -50, y: -100, width: 700, height: 600 });
  });

  it('fits a rectangle centred and never zooms past 100 % by default', () => {
    const v = fitViewport({ x: 0, y: 0, width: 2000, height: 1000 }, 1048, 600, 24);
    expect(v.zoom).toBeCloseTo(0.5, 9);
    const centre = screenToWorld(v, { x: 524, y: 300 });
    expect(centre.x).toBeCloseTo(1000, 6);
    expect(centre.y).toBeCloseTo(500, 6);
    expect(fitViewport({ x: 0, y: 0, width: 10, height: 10 }, 800, 600).zoom).toBe(1);
  });

  it('pans only as far as needed to show a rectangle', () => {
    const v = { x: 0, y: 0, zoom: 1 };
    expect(scrollIntoView(v, { x: 10, y: 10, width: 50, height: 50 }, 800, 600, 0)).toBe(v);
    const moved = scrollIntoView(v, { x: 900, y: 100, width: 100, height: 50 }, 800, 600, 20);
    expect(moved.x).toBe(-220);
    expect(moved.y).toBe(0);
  });

  it('interpolates evenly in log zoom and ends exactly at the target', () => {
    const a = { x: 0, y: 0, zoom: 0.5 };
    const b = { x: -400, y: 100, zoom: 2 };
    const mid = interpolateViewport(a, b, 0.5, 800, 600);
    expect(mid.zoom).toBeCloseTo(1, 9);
    const end = interpolateViewport(a, b, 1, 800, 600);
    expect(end.x).toBeCloseTo(b.x, 9);
    expect(end.y).toBeCloseTo(b.y, 9);
    expect(easeInOut(0)).toBe(0);
    expect(easeInOut(1)).toBe(1);
    expect(panBy(a, 5, -5)).toEqual({ x: 5, y: -5, zoom: 0.5 });
  });

  it('unions rectangles', () => {
    expect(unionRects([])).toBeNull();
    expect(unionRects([box('a', 0, 0), box('b', 200, -10, 10, 10)])).toEqual({
      x: 0,
      y: -10,
      width: 210,
      height: 60,
    });
  });
});

describe('spatial index', () => {
  const grid = () => {
    const index = new SpatialIndex();
    const rects: IndexedRect[] = [];
    for (let i = 0; i < 50; i++) rects.push(box(`n${i}`, (i % 10) * 200, Math.floor(i / 10) * 100));
    index.load(rects);
    return index;
  };

  it('bulk loads, searches and hit tests', () => {
    const index = grid();
    expect(index.size).toBe(50);
    expect(index.search({ x: 0, y: 0, width: 150, height: 60 }).sort()).toEqual(['n0']);
    expect(index.search({ x: 50, y: 25, width: 250, height: 100 }).sort()).toEqual([
      'n0',
      'n1',
      'n10',
      'n11',
    ]);
    expect(index.hit({ x: 210, y: 10 })).toEqual(['n1']);
    expect(index.hit({ x: 150, y: 10 })).toEqual([]);
    expect(index.bounds()).toEqual({ x: 0, y: 0, width: 1900, height: 450 });
  });

  it('updates and removes incrementally', () => {
    const index = grid();
    index.upsert(box('n0', 5000, 5000));
    expect(index.hit({ x: 10, y: 10 })).toEqual([]);
    expect(index.hit({ x: 5010, y: 5010 })).toEqual(['n0']);
    index.upsert(box('new', -500, -500));
    expect(index.size).toBe(51);
    index.remove('new');
    index.remove('missing');
    expect(index.size).toBe(50);
    expect(index.has('new')).toBe(false);
    expect(index.get('n0')).toEqual(box('n0', 5000, 5000));
  });

  it('finds the nearest box in each direction, preferring boxes straight ahead', () => {
    const index = grid();
    const from = index.get('n11') as IndexedRect;
    expect(index.nearestInDirection(from, 'right')).toBe('n12');
    expect(index.nearestInDirection(from, 'left')).toBe('n10');
    expect(index.nearestInDirection(from, 'down')).toBe('n21');
    expect(index.nearestInDirection(from, 'up')).toBe('n1');
    expect(index.nearestInDirection(index.get('n9') as IndexedRect, 'right')).toBeNull();
    // A far box straight ahead beats a nearer one well off to the side (score: distance
    // ahead plus twice the sideways offset: 3000 against 300 + 2 * 1600).
    const sparse = new SpatialIndex();
    sparse.load([box('a', 0, 0), box('ahead', 3000, 0), box('aside', 300, 1600)]);
    expect(sparse.nearestInDirection(sparse.get('a') as IndexedRect, 'right')).toBe('ahead');
  });

  it('selects boxes that meet a polygon (lasso) and neighbours of a box', () => {
    const index = grid();
    const triangle = [
      { x: 0, y: 0 },
      { x: 450, y: 0 },
      { x: 0, y: 250 },
    ];
    expect(index.insidePolygon(triangle).sort()).toEqual(['n0', 'n1', 'n10', 'n11', 'n2', 'n20']);
    expect(index.insidePolygon([{ x: 0, y: 0 }])).toEqual([]);
    expect(rectMeetsPolygon({ x: 10, y: 10, width: 5, height: 5 }, triangle)).toBe(true);
    expect(rectMeetsPolygon({ x: 400, y: 200, width: 5, height: 5 }, triangle)).toBe(false);
    const near = index.neighbours(box('n11', 200, 100), 110, new Set(['n11']));
    expect(near.map((r) => r.id).sort()).toEqual([
      'n0',
      'n1',
      'n10',
      'n12',
      'n2',
      'n20',
      'n21',
      'n22',
    ]);
  });
});

describe('snapping', () => {
  const others = [box('a', 0, 0, 100, 100), box('b', 300, 200, 100, 100)];

  it('snaps edges and centres within the threshold and returns guides', () => {
    const r = computeSnap({ x: 3, y: 150, width: 100, height: 40 }, others, 6);
    expect(r.dx).toBe(-3);
    expect(r.dy).toBe(0);
    expect(r.guides).toEqual([{ axis: 'x', position: 0, from: 0, to: 190 }]);
    // Its centre (252) is 2 from b's centre (250); its top (247) is 3 away: the closer wins.
    const centred = computeSnap({ x: 148, y: 247, width: 100, height: 10 }, others, 6);
    expect(centred.dy).toBe(-2);
    expect(centred.guides.some((g) => g.axis === 'y' && g.position === 250)).toBe(true);
  });

  it('falls back to the grid and does nothing when far from everything', () => {
    const far = computeSnap({ x: 1003, y: 1010, width: 50, height: 50 }, others, 6, 24);
    expect(far.dx).toBe(5);
    expect(far.dy).toBe(-2);
    expect(far.guides).toEqual([]);
    const free = computeSnap({ x: 1013, y: 1013, width: 50, height: 50 }, others, 6, null);
    expect(free).toEqual({ dx: 0, dy: 0, guides: [] });
  });
});

describe('reading order', () => {
  it('reads top to bottom, then left to right, tolerating small height differences', () => {
    const items = [
      box('right-top', 400, 8),
      box('left-top', 0, 0),
      box('mid-top', 200, 20),
      box('bottom', 0, 200),
    ];
    expect(readingOrder(items).map((i) => i.id)).toEqual([
      'left-top',
      'mid-top',
      'right-top',
      'bottom',
    ]);
  });
});

describe('connector geometry', () => {
  const a = box('a', 0, 0, 100, 100);
  const b = box('b', 400, 0, 100, 100);
  const below = box('c', 0, 400, 100, 100);

  it('picks facing sides automatically', () => {
    expect(autoSides(a, b)).toEqual(['right', 'left']);
    expect(autoSides(b, a)).toEqual(['left', 'right']);
    expect(autoSides(a, below)).toEqual(['bottom', 'top']);
  });

  it('builds straight, elbow and curve paths with bounds that hold the line', () => {
    const straight = connectorGeometry(a, b, 'straight', 'auto', 'auto');
    expect(straight.start).toEqual({ x: 100, y: 50 });
    expect(straight.end).toEqual({ x: 400, y: 50 });
    expect(straight.endDir).toEqual({ x: 1, y: 0 });
    const elbow = connectorGeometry(a, below, 'elbow', 'auto', 'auto');
    expect(elbow.path.kind).toBe('line');
    if (elbow.path.kind === 'line') {
      for (let i = 1; i < elbow.path.points.length; i++) {
        const p = elbow.path.points[i - 1];
        const q = elbow.path.points[i];
        expect(p?.x === q?.x || p?.y === q?.y).toBe(true);
      }
    }
    const curve = connectorGeometry(a, b, 'curve', 'right', 'left');
    for (const p of samplePath(curve.path)) {
      expect(p.x).toBeGreaterThanOrEqual(curve.bounds.x - 1e-9);
      expect(p.x).toBeLessThanOrEqual(curve.bounds.x + curve.bounds.width + 1e-9);
    }
    expect(curve.mid.x).toBeCloseTo(250, 6);
  });

  it('measures distance to the path for hit testing and draws arrow heads', () => {
    const straight = connectorGeometry(a, b, 'straight', 'auto', 'auto');
    expect(distanceToPath(straight.path, { x: 250, y: 60 })).toBeCloseTo(10, 9);
    const [tip, l, r] = arrowHead({ x: 10, y: 0 }, { x: 1, y: 0 }, 10);
    expect(tip).toEqual({ x: 10, y: 0 });
    expect(l).toEqual({ x: 0, y: 5 });
    expect(r).toEqual({ x: 0, y: -5 });
  });
});

describe('benchmark data', () => {
  it('matches the Rust generator golden values', () => {
    // The same numbers are asserted in apps/desktop/src-tauri/tests/canvas_benchmarks.rs.
    const rng = mulberry32(1);
    expect([rng(), rng(), rng()]).toEqual([
      0.6270739405881613, 0.002735721180215478, 0.5274470399599522,
    ]);
    const { items, connectors } = generateBenchCanvas(BENCH_SEED, 5000, 3500);
    expect(items).toHaveLength(5000);
    expect(connectors).toHaveLength(3500);
    expect(items.filter((i) => i.image)).toHaveLength(1232);
    const first = items[0];
    expect([first?.x, first?.y, first?.height, first?.image]).toEqual([28, 14, 180, false]);
    expect(first?.text.split(' ')).toHaveLength(36);
    expect([connectors[0]?.from, connectors[0]?.to]).toEqual([3823, 3936]);
    expect([connectors[3499]?.from, connectors[3499]?.to]).toEqual([454, 490]);
  });

  it('is deterministic', () => {
    expect(generateBenchCanvas(7, 50, 20)).toEqual(generateBenchCanvas(7, 50, 20));
  });
});
