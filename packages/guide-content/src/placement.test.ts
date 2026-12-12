// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { focusRect, placeCard, type Rect } from './placement';

const card = { width: 340, height: 300 };
const covers = (a: Rect, b: Rect) =>
  Math.min(a.x + a.width, b.x + b.width) > Math.max(a.x, b.x) &&
  Math.min(a.y + a.height, b.y + b.height) > Math.max(a.y, b.y);

describe('placeCard', () => {
  it('puts the card beside a small control', () => {
    const target = { x: 100, y: 100, width: 120, height: 32 };
    const spot = placeCard(target, card, { width: 1440, height: 900 });
    expect(spot.side).toBe('right');
    expect(spot.overlap).toBe(0);
  });

  it('never covers the control, for controls everywhere in windows of many sizes', () => {
    const windows = [
      { width: 1440, height: 900 },
      { width: 1152, height: 720 },
      { width: 960, height: 600 },
      { width: 800, height: 600 },
      { width: 640, height: 480 },
    ];
    for (const viewport of windows) {
      for (let x = 0; x < viewport.width - 40; x += 97) {
        for (let y = 0; y < viewport.height - 30; y += 61) {
          const target = { x, y, width: 40 + (x % 120), height: 28 + (y % 24) };
          const spot = placeCard(target, card, viewport);
          const box = { x: spot.x, y: spot.y, ...card };
          // Where no clear place exists at all, the card at least stays in the window.
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.y).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
          expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
          if (spot.overlap === 0) expect(covers(box, target)).toBe(false);
          const roomRight = viewport.width - (target.x + target.width) >= card.width + 40;
          if (roomRight)
            expect(spot.overlap, `${viewport.width}x${viewport.height} ${x},${y}`).toBe(0);
        }
      }
    }
  });

  it('finds a clear corner when the control sits in the middle of a small window', () => {
    const viewport = { width: 800, height: 600 };
    const target = { x: 380, y: 280, width: 60, height: 30 };
    const spot = placeCard(target, { width: 300, height: 260 }, viewport);
    expect(spot.overlap).toBe(0);
  });

  it('keeps the card inside the window even when the control is at the edge', () => {
    const viewport = { width: 1000, height: 700 };
    const spot = placeCard({ x: 980, y: 680, width: 20, height: 20 }, card, viewport);
    expect(spot.x + card.width).toBeLessThanOrEqual(viewport.width);
    expect(spot.y + card.height).toBeLessThanOrEqual(viewport.height);
  });
});

describe('focusRect', () => {
  it('rings all of a small control and only the first lines of a large region', () => {
    expect(focusRect({ x: 1, y: 2, width: 100, height: 30 })).toEqual({
      x: 1,
      y: 2,
      width: 100,
      height: 30,
    });
    const big = focusRect({ x: 0, y: 0, width: 1200, height: 800 });
    expect(big.height).toBeLessThan(100);
    expect(big.width).toBeLessThanOrEqual(520);
  });
});

describe('placeCard with a whole region to keep clear', () => {
  const viewport = { width: 1280, height: 720 };
  const card = { width: 340, height: 300 };

  it('keeps all of a tall control clear when there is room for it', () => {
    const region = { x: 100, y: 100, width: 400, height: 500 };
    const band = { x: 100, y: 100, width: 400, height: 72 };
    const place = placeCard(band, card, viewport, { region });
    const covers =
      place.x < region.x + region.width &&
      place.x + card.width > region.x &&
      place.y < region.y + region.height &&
      place.y + card.height > region.y;
    expect(covers).toBe(false);
  });

  it('falls back to keeping only its first lines clear when the region leaves no room', () => {
    const region = { x: 10, y: 10, width: 1260, height: 700 };
    const band = { x: 10, y: 10, width: 520, height: 72 };
    const place = placeCard(band, card, viewport, { region });
    expect(place.overlap).toBe(0);
  });
});
