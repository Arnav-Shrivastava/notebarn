// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { ForceLayout, neighbourhood } from './graph-layout';

function ring(n: number): Array<[number, number]> {
  return Array.from({ length: n }, (_, i) => [i, (i + 1) % n] as [number, number]);
}

function edgeLengths(layout: ForceLayout, edges: Array<[number, number]>): number[] {
  return edges.map(([a, b]) => {
    const dx = (layout.positions[b * 2] as number) - (layout.positions[a * 2] as number);
    const dy = (layout.positions[b * 2 + 1] as number) - (layout.positions[a * 2 + 1] as number);
    return Math.hypot(dx, dy);
  });
}

describe('ForceLayout', () => {
  it('is deterministic for the same graph and seed', () => {
    const edges = ring(40);
    const a = new ForceLayout(40, edges, { seed: 7 });
    const b = new ForceLayout(40, edges, { seed: 7 });
    for (let i = 0; i < 60; i += 1) {
      a.tick();
      b.tick();
    }
    expect(Array.from(a.positions)).toEqual(Array.from(b.positions));
  });

  it('pulls linked nodes closer than unlinked ones and keeps every position finite', () => {
    const edges = ring(60);
    const layout = new ForceLayout(60, edges);
    layout.run(5000);
    expect(layout.positions.every(Number.isFinite)).toBe(true);
    const linked = edgeLengths(layout, edges);
    const mean = linked.reduce((sum, v) => sum + v, 0) / linked.length;
    // Opposite sides of the ring are far apart; neighbours stay close.
    const dx = (layout.positions[0] as number) - (layout.positions[60] as number);
    const dy = (layout.positions[1] as number) - (layout.positions[61] as number);
    expect(mean).toBeLessThan(Math.hypot(dx, dy) + 1);
    expect(mean).toBeLessThan(120);
  });

  it('keeps disconnected clusters from overlapping', () => {
    const edges: Array<[number, number]> = [
      ...ring(10),
      ...ring(10).map(([a, b]) => [a + 10, b + 10] as [number, number]),
    ];
    const layout = new ForceLayout(20, edges);
    layout.run(5000);
    let closest = Number.POSITIVE_INFINITY;
    for (let i = 0; i < 20; i += 1) {
      for (let j = i + 1; j < 20; j += 1) {
        const dx = (layout.positions[i * 2] as number) - (layout.positions[j * 2] as number);
        const dy =
          (layout.positions[i * 2 + 1] as number) - (layout.positions[j * 2 + 1] as number);
        closest = Math.min(closest, Math.hypot(dx, dy));
      }
    }
    expect(closest).toBeGreaterThan(2);
  });

  it('settles, can be reheated, and respects pinned nodes', () => {
    const layout = new ForceLayout(30, ring(30));
    layout.pin(0, 500, 500);
    layout.run(5000);
    expect(layout.settled).toBe(true);
    expect(layout.positions[0]).toBe(500);
    layout.reheat();
    expect(layout.settled).toBe(false);
  });

  it('handles empty graphs and coincident nodes without producing NaN', () => {
    expect(new ForceLayout(0, []).tick()).toBe(0);
    const layout = new ForceLayout(3, []);
    layout.positions.fill(0);
    for (let i = 0; i < 20; i += 1) layout.tick();
    expect(layout.positions.every(Number.isFinite)).toBe(true);
  });

  it('keeps layout cost well below quadratic as the graph grows', () => {
    // Compares two sizes on the same machine, so the result does not depend on how fast the
    // machine is. Brute-force repulsion would grow about 100x for a 10x larger graph; the
    // Barnes-Hut tree should stay far below that.
    const timePerTick = (n: number): number => {
      const edges: Array<[number, number]> = [];
      for (let i = 0; i < n; i += 1) edges.push([i, (i + 1) % n], [i, (i * 37 + 11) % n]);
      const layout = new ForceLayout(n, edges);
      for (let i = 0; i < 3; i += 1) layout.tick(); // warm up
      let best = Number.POSITIVE_INFINITY;
      for (let round = 0; round < 3; round += 1) {
        const started = performance.now();
        for (let i = 0; i < 5; i += 1) layout.tick();
        best = Math.min(best, (performance.now() - started) / 5);
      }
      expect(layout.positions.every(Number.isFinite)).toBe(true);
      return best;
    };

    const small = timePerTick(500);
    const large = timePerTick(5000);
    expect(large / Math.max(small, 0.01)).toBeLessThan(40);
  });
});

describe('neighbourhood', () => {
  it('returns nodes within the requested number of hops', () => {
    const edges: Array<[number, number]> = [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4],
    ];
    expect([...neighbourhood(5, edges, 0, 1)].sort()).toEqual([0, 1]);
    expect([...neighbourhood(5, edges, 0, 3)].sort()).toEqual([0, 1, 2, 3]);
    expect([...neighbourhood(5, edges, 2, 1)].sort()).toEqual([1, 2, 3]);
  });
});
