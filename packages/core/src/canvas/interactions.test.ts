// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import type { CanvasConnector, CanvasItem } from '../generated/types';
import {
  alignRects,
  distributeRects,
  type IdRect,
  NUDGE_STEP,
  NUDGE_STEP_FINE,
  NUDGE_STEP_LARGE,
  nudgeDistance,
} from './align';
import {
  buildClipboardPayload,
  DUPLICATE_OFFSET,
  parseClipboardPayload,
  plainTextFallback,
  remapPayload,
} from './clipboard';
import { nearestSide } from './connector-geometry';
import { moveChange, reorderChange } from './edits';
import {
  MIN_ITEM_SIZE,
  RESIZE_HANDLES,
  resizeByKeys,
  resizeRect,
  scaleRectsBetween,
} from './resize';
import {
  sameSelection,
  selectInPolygon,
  selectInRect,
  selectionBounds,
  splitLocked,
  toggleId,
  withGroupMembers,
} from './selection';
import { SpatialIndex } from './spatial-index';

const STAMP = '2026-11-21T10:00:00.000Z';

function item(id: string, over: Partial<CanvasItem> = {}): CanvasItem {
  return {
    id,
    workspaceId: 'ws',
    canvasId: 'cv',
    itemType: 'card',
    sourceId: null,
    sourceType: null,
    sourceSnapshot: null,
    x: 0,
    y: 0,
    width: 100,
    height: 60,
    content: null,
    style: null,
    orderKey: `a${id}`,
    parentItemId: null,
    groupId: null,
    isLocked: false,
    textPreview: null,
    createdAt: STAMP,
    updatedAt: STAMP,
    deletedAt: null,
    hlc: 'h',
    ...over,
  };
}

const link = (id: string, from: string, to: string): CanvasConnector => ({
  id,
  workspaceId: 'ws',
  canvasId: 'cv',
  fromItemId: from,
  toItemId: to,
  fromSide: 'auto',
  toSide: 'auto',
  route: 'curve',
  label: 'supports',
  arrowStart: 'none',
  arrowEnd: 'arrow',
  lineStyle: 'solid',
  color: null,
  createdAt: STAMP,
  updatedAt: STAMP,
  deletedAt: null,
  hlc: 'h',
});

const rect = (id: string, x: number, y: number, width = 100, height = 60): IdRect => ({
  id,
  x,
  y,
  width,
  height,
});

describe('selection', () => {
  const items = new Map([
    ['a', item('a', { groupId: 'g' })],
    ['b', item('b', { groupId: 'g', x: 200 })],
    ['c', item('c', { x: 400 })],
  ]);

  it('selecting one member of a group selects the whole group', () => {
    expect(withGroupMembers(items, ['a']).sort()).toEqual(['a', 'b']);
    expect(withGroupMembers(items, ['c'])).toEqual(['c']);
  });

  it('toggles an id in and out', () => {
    expect(toggleId(['a'], 'b')).toEqual(['a', 'b']);
    expect(toggleId(['a', 'b'], 'a')).toEqual(['b']);
  });

  it('compares selections without regard to order', () => {
    expect(sameSelection(['a', 'b'], ['b', 'a'])).toBe(true);
    expect(sameSelection(['a'], ['a', 'b'])).toBe(false);
  });

  it('a marquee selects every box it meets, including boxes it only touches', () => {
    const index = new SpatialIndex();
    index.load([rect('a', 0, 0), rect('b', 200, 0), rect('c', 400, 0)]);
    expect(selectInRect(index, { x: 90, y: 10, width: 120, height: 20 }).sort()).toEqual([
      'a',
      'b',
    ]);
    expect(selectInRect(index, { x: 1000, y: 1000, width: 10, height: 10 })).toEqual([]);
  });

  it('a lasso selects boxes the freehand shape meets and ignores a stroke that is too short', () => {
    const index = new SpatialIndex();
    index.load([rect('a', 0, 0), rect('b', 200, 0), rect('c', 400, 0)]);
    // A triangle that covers the whole of a and the top-left corner of b, and stops short of c.
    const triangle = [
      { x: -10, y: -10 },
      { x: 260, y: -10 },
      { x: -10, y: 200 },
    ];
    expect(selectInPolygon(index, triangle).sort()).toEqual(['a', 'b']);
    expect(selectInPolygon(index, triangle.slice(0, 2))).toEqual([]);
    // A thin diagonal that misses c entirely.
    const miss = [
      { x: 300, y: 200 },
      { x: 350, y: 200 },
      { x: 325, y: 260 },
    ];
    expect(selectInPolygon(index, miss)).toEqual([]);
  });

  it('computes the box around a selection and splits out locked items', () => {
    const all = new Map([
      ['a', item('a', { x: 0, y: 0 })],
      ['b', item('b', { x: 200, y: 100, isLocked: true })],
    ]);
    expect(selectionBounds(all, ['a', 'b'])).toEqual({ x: 0, y: 0, width: 300, height: 160 });
    expect(selectionBounds(all, [])).toBeNull();
    const { editable, locked } = splitLocked(all, ['a', 'b']);
    expect(editable.map((i) => i.id)).toEqual(['a']);
    expect(locked.map((i) => i.id)).toEqual(['b']);
  });
});

describe('align and distribute', () => {
  const rects = [
    rect('a', 10, 20, 100, 40),
    rect('b', 200, 100, 60, 80),
    rect('c', 400, 50, 80, 20),
  ];

  it('aligns every edge and centre of the group', () => {
    expect(alignRects(rects, 'left').get('b')?.x).toBe(10);
    expect(alignRects(rects, 'right').get('a')?.x).toBe(480 - 100);
    expect(alignRects(rects, 'centre').get('b')?.x).toBe(245 - 30);
    expect(alignRects(rects, 'top').get('c')?.y).toBe(20);
    expect(alignRects(rects, 'bottom').get('a')?.y).toBe(180 - 40);
    expect(alignRects(rects, 'middle').get('b')?.y).toBe(100 - 40);
  });

  it('never changes size and needs two items to align', () => {
    expect(alignRects(rects, 'left').get('b')?.width).toBe(60);
    expect(alignRects([rect('a', 0, 0)], 'left').size).toBe(0);
  });

  it('distributes with equal gaps and keeps the outer two in place', () => {
    const out = distributeRects(rects, 'horizontal');
    // Widths 100 + 60 + 80 = 240 inside the span 10..480, so two gaps of (470 - 240) / 2 = 115.
    expect(out.get('a')?.x).toBe(10);
    expect(out.get('b')?.x).toBe(225);
    expect(out.get('c')?.x).toBe(400);
    const v = distributeRects(rects, 'vertical');
    expect(v.get('a')?.y).toBe(20);
    expect(v.get('c')?.y).toBeGreaterThan(20);
  });

  it('needs three items to distribute and gives the same answer every time', () => {
    expect(distributeRects(rects.slice(0, 2), 'horizontal').size).toBe(0);
    const shuffled = [rects[2] as IdRect, rects[0] as IdRect, rects[1] as IdRect];
    expect([...distributeRects(shuffled, 'horizontal')].sort()).toEqual(
      [...distributeRects(rects, 'horizontal')].sort(),
    );
  });
});

describe('nudge', () => {
  it('uses 4 units, 40 with Shift and 1 with Alt', () => {
    expect(nudgeDistance({ shift: false, alt: false })).toBe(NUDGE_STEP);
    expect(nudgeDistance({ shift: true, alt: false })).toBe(NUDGE_STEP_LARGE);
    expect(nudgeDistance({ shift: false, alt: true })).toBe(NUDGE_STEP_FINE);
    expect([NUDGE_STEP, NUDGE_STEP_LARGE, NUDGE_STEP_FINE]).toEqual([4, 40, 1]);
  });

  it('moves every selected item by the same distance', () => {
    const change = moveChange([item('a', { x: 10 }), item('b', { x: 50, y: 5 })], 4, 0, 'nudge');
    expect(change.items.map((r) => [r.after?.x, r.after?.y])).toEqual([
      [14, 0],
      [54, 5],
    ]);
    expect(change.label).toBe('nudge');
  });
});

describe('resize', () => {
  const origin = { x: 100, y: 100, width: 200, height: 100 };

  it('keeps the opposite corner fixed for each handle', () => {
    expect(resizeRect(origin, 'se', 50, 20)).toEqual({ x: 100, y: 100, width: 250, height: 120 });
    expect(resizeRect(origin, 'nw', -50, -20)).toEqual({ x: 50, y: 80, width: 250, height: 120 });
    expect(resizeRect(origin, 'e', 30, 99)).toEqual({ x: 100, y: 100, width: 230, height: 100 });
    expect(resizeRect(origin, 'n', 99, -40)).toEqual({ x: 100, y: 60, width: 200, height: 140 });
    expect(resizeRect(origin, 'w', 40, 0)).toEqual({ x: 140, y: 100, width: 160, height: 100 });
    expect(RESIZE_HANDLES).toHaveLength(8);
  });

  it('never goes below the minimum size and keeps the far edge in place', () => {
    const tiny = resizeRect(origin, 'nw', 500, 500);
    expect(tiny.width).toBe(MIN_ITEM_SIZE.width);
    expect(tiny.height).toBe(MIN_ITEM_SIZE.height);
    expect(tiny.x + tiny.width).toBe(300);
    expect(tiny.y + tiny.height).toBe(200);
  });

  it('keeps the proportions of a corner drag with Shift', () => {
    const r = resizeRect(origin, 'se', 100, 3, { keepAspect: true });
    expect(r.width / r.height).toBeCloseTo(2);
    expect(r.width).toBe(300);
    const small = resizeRect(origin, 'se', -190, -10, { keepAspect: true });
    expect(small.width / small.height).toBeCloseTo(2);
    expect(small.width).toBeGreaterThanOrEqual(MIN_ITEM_SIZE.width);
  });

  it('resizes by keys from the bottom-right corner', () => {
    expect(resizeByKeys(origin, 'right', 40)).toEqual({ x: 100, y: 100, width: 240, height: 100 });
    expect(resizeByKeys(origin, 'up', 4)).toEqual({ x: 100, y: 100, width: 200, height: 96 });
  });
});

describe('z-order commands', () => {
  const stack = [
    item('a', { orderKey: 'a1' }),
    item('b', { orderKey: 'a2' }),
    item('c', { orderKey: 'a3' }),
  ];
  const order = (change: ReturnType<typeof reorderChange>) => {
    const keys = new Map(stack.map((i) => [i.id, i.orderKey]));
    for (const r of change.items) keys.set(r.id, r.after?.orderKey as string);
    return [...keys].sort((x, y) => (x[1] < y[1] ? -1 : 1)).map(([id]) => id);
  };

  it('moves to front, back, forward and backward', () => {
    expect(order(reorderChange(stack, ['a'], 'front'))).toEqual(['b', 'c', 'a']);
    expect(order(reorderChange(stack, ['c'], 'back'))).toEqual(['c', 'a', 'b']);
    expect(order(reorderChange(stack, ['a'], 'forward'))).toEqual(['b', 'a', 'c']);
    expect(order(reorderChange(stack, ['c'], 'backward'))).toEqual(['a', 'c', 'b']);
  });

  it('does nothing when the item is already there', () => {
    expect(reorderChange(stack, ['c'], 'front').items).toEqual([]);
    expect(reorderChange(stack, ['a'], 'back').items).toEqual([]);
    expect(reorderChange(stack, ['c'], 'forward').items).toEqual([]);
  });

  it('keeps the inner order of a selection and only rewrites keys that must change', () => {
    expect(order(reorderChange(stack, ['a', 'b'], 'front'))).toEqual(['c', 'a', 'b']);
    const change = reorderChange(stack, ['a'], 'front');
    expect(change.items.map((r) => r.id)).toEqual(['a']);
  });
});

describe('clipboard', () => {
  const a = item('a', {
    x: 0,
    y: 0,
    groupId: 'g1',
    orderKey: 'a1',
    sourceId: 'ref-1',
    sourceType: 'reference',
  });
  const b = item('b', { x: 200, y: 0, groupId: 'g1', orderKey: 'a2', parentItemId: 'a' });
  const c = item('c', { x: 400, y: 0, orderKey: 'a3', parentItemId: 'outside' });
  const links = [link('k1', 'a', 'b'), link('k2', 'b', 'c'), link('k3', 'c', 'elsewhere')];
  let counter = 0;
  const newId = () => `new-${++counter}`;

  it('copies the connectors between the copied items and no others', () => {
    const payload = buildClipboardPayload('cv', 'copy-1', [a, b], links);
    expect(payload.connectors.map((k) => k.id)).toEqual(['k1']);
  });

  it('round-trips through text and rejects anything else', () => {
    const payload = buildClipboardPayload('cv', 'copy-1', [a], [], {
      a: { update: 'AAEC', plainText: 'hi' },
    });
    const parsed = parseClipboardPayload(JSON.stringify(payload));
    expect(parsed?.items[0]?.id).toBe('a');
    expect(parsed?.cardText.a?.plainText).toBe('hi');
    expect(parseClipboardPayload('just some text')).toBeNull();
    expect(parseClipboardPayload('{"version":9}')).toBeNull();
  });

  it('gives copies new ids and remaps groups, parents and connectors to the copies', () => {
    counter = 0;
    const payload = buildClipboardPayload('cv', 'copy-1', [a, b, c], links);
    const copy = remapPayload(payload, {
      workspaceId: 'ws2',
      canvasId: 'cv2',
      newId,
      offset: { x: DUPLICATE_OFFSET, y: DUPLICATE_OFFSET },
      topOrderKey: 'a9',
      now: STAMP,
    });
    const [na, nb, nc] = copy.items;
    expect(new Set(copy.items.map((i) => i.id)).size).toBe(3);
    expect(copy.items.every((i) => !['a', 'b', 'c'].includes(i.id))).toBe(true);
    expect(na?.canvasId).toBe('cv2');
    expect(na?.workspaceId).toBe('ws2');
    // Both members of the group share one new group id, different from the old one.
    expect(na?.groupId).toBe(nb?.groupId);
    expect(na?.groupId).not.toBe('g1');
    expect(nc?.groupId).toBeNull();
    // A parent that was copied points at its copy; one that was not is dropped.
    expect(nb?.parentItemId).toBe(na?.id);
    expect(nc?.parentItemId).toBeNull();
    // Source links are kept.
    expect(na?.sourceId).toBe('ref-1');
    expect(na?.sourceType).toBe('reference');
    // Connectors between copies point at the copies.
    expect(copy.connectors).toHaveLength(2);
    expect(copy.connectors[0]?.fromItemId).toBe(na?.id);
    expect(copy.connectors[0]?.toItemId).toBe(nb?.id);
    expect(copy.connectors[0]?.label).toBe('supports');
    // Offset and stacking above the topmost existing item, in the original order.
    expect([na?.x, na?.y]).toEqual([DUPLICATE_OFFSET, DUPLICATE_OFFSET]);
    const keys = copy.items.map((i) => i.orderKey);
    expect(keys.every((k) => k > 'a9')).toBe(true);
    expect([...keys].sort()).toEqual(keys);
  });

  it('centres the copies on the pointer', () => {
    const payload = buildClipboardPayload('cv', 'copy-1', [a, b], []);
    const copy = remapPayload(payload, {
      workspaceId: 'ws',
      canvasId: 'cv',
      newId,
      centreAt: { x: 1000, y: 500 },
      topOrderKey: null,
      now: STAMP,
    });
    // The two boxes span x 0..300, y 0..60, so their middle (150, 30) moves to the pointer.
    expect(copy.items[0]?.x).toBe(850);
    expect(copy.items[0]?.y).toBe(470);
  });

  it('builds a plain-text fallback from item titles, top to bottom', () => {
    const text = plainTextFallback([b, a], (i) => `Item ${i.id}`);
    expect(text).toBe('Item a\nItem b');
  });
});

describe('pointer helpers', () => {
  it('finds the side of a box a point is nearest to, whatever the box shape', () => {
    const wide = { x: 0, y: 0, width: 400, height: 40 };
    expect(nearestSide(wide, { x: 390, y: 20 })).toBe('right');
    expect(nearestSide(wide, { x: 10, y: 20 })).toBe('left');
    expect(nearestSide(wide, { x: 200, y: 2 })).toBe('top');
    expect(nearestSide(wide, { x: 200, y: 38 })).toBe('bottom');
  });

  it('scales a group of boxes with the box around them', () => {
    const origins = new Map([
      ['a', { x: 0, y: 0, width: 100, height: 50 }],
      ['b', { x: 200, y: 100, width: 100, height: 50 }],
    ]);
    const from = { x: 0, y: 0, width: 300, height: 150 };
    const out = scaleRectsBetween(origins, from, { x: 10, y: 20, width: 600, height: 150 });
    expect(out.get('a')).toEqual({ x: 10, y: 20, width: 200, height: 50 });
    expect(out.get('b')).toEqual({ x: 410, y: 120, width: 200, height: 50 });
  });
});
