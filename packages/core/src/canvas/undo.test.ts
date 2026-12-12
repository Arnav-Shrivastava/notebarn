// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import type { CanvasConnector, CanvasItem } from '../generated/types';
import {
  applyChangeSet,
  CanvasHistory,
  type CanvasState,
  type ChangeSet,
  invertChangeSet,
  isEmptyChangeSet,
} from './commands';
import {
  createConnectorChange,
  createItemsChange,
  deleteChange,
  groupChange,
  lockChange,
  moveChange,
  reorderChange,
  resizeChange,
  ungroupChange,
  updateConnectorChange,
} from './edits';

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
    width: 200,
    height: 100,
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

function connector(id: string, from: string, to: string): CanvasConnector {
  return {
    id,
    workspaceId: 'ws',
    canvasId: 'cv',
    fromItemId: from,
    toItemId: to,
    fromSide: 'auto',
    toSide: 'auto',
    route: 'curve',
    label: null,
    arrowStart: 'none',
    arrowEnd: 'arrow',
    lineStyle: 'solid',
    color: null,
    createdAt: STAMP,
    updatedAt: STAMP,
    deletedAt: null,
    hlc: 'h',
  };
}

function stateOf(items: CanvasItem[], connectors: CanvasConnector[] = []): CanvasState {
  return {
    items: new Map(items.map((i) => [i.id, i])),
    connectors: new Map(connectors.map((c) => [c.id, c])),
  };
}

function snapshot(state: CanvasState): string {
  const sorted = <T extends { id: string }>(m: Map<string, T>) =>
    [...m.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
  return JSON.stringify({ items: sorted(state.items), connectors: sorted(state.connectors) });
}

/** A history whose writes land in `state`, like the app's writes land in SQLite. */
function historyOn(state: CanvasState, fail: { next: boolean } = { next: false }) {
  return new CanvasHistory(async (change) => {
    if (fail.next) {
      fail.next = false;
      throw new Error('The write failed.');
    }
    applyChangeSet(state, change);
  });
}

/** Runs a step the way the canvas does: apply it, then record it. */
function perform(state: CanvasState, history: CanvasHistory, change: ChangeSet): void {
  applyChangeSet(state, change);
  history.record(change);
}

describe('change sets', () => {
  it('inverting twice gives the original change', () => {
    const a = item('a');
    const change = moveChange([a], 10, 20);
    expect(invertChangeSet(invertChangeSet(change))).toEqual(change);
  });

  it('a change that changes nothing is empty and is not recorded', () => {
    const a = item('a');
    const change = moveChange([a], 0, 0);
    expect(isEmptyChangeSet(change)).toBe(true);
    const state = stateOf([a]);
    const history = historyOn(state);
    expect(history.record(change)).toBe(false);
    expect(history.undoDepth).toBe(0);
  });

  it('applying a change and then its inverse restores every field', () => {
    const a = item('a', { x: 5, y: 7 });
    const state = stateOf([a]);
    const before = snapshot(state);
    const change = moveChange([a], 100, -30);
    applyChangeSet(state, change);
    expect(state.items.get('a')?.x).toBe(105);
    applyChangeSet(state, invertChangeSet(change));
    expect(snapshot(state)).toBe(before);
  });
});

describe('each command knows its inverse', () => {
  const a = item('a', { x: 0, y: 0, orderKey: 'a1' });
  const b = item('b', { x: 300, y: 0, orderKey: 'a2' });
  const c = item('c', { x: 600, y: 0, orderKey: 'a3' });
  const link = connector('k1', 'a', 'b');

  const grouped = [
    item('a', { groupId: 'g1', orderKey: 'a1' }),
    item('b', { groupId: 'g1', orderKey: 'a2' }),
  ];
  const locked = item('a', { isLocked: true, orderKey: 'a1' });
  /** Cases whose step starts from rows that differ from the plain a, b, c above. */
  const startsFrom: Record<string, CanvasItem[]> = {
    ungroup: [...grouped, c],
    unlock: [locked, b, c],
  };

  const cases: [string, (s: CanvasState) => ChangeSet][] = [
    ['move', () => moveChange([a, b], 40, 12)],
    ['resize', () => resizeChange(a, { x: -10, y: -10, width: 260, height: 140 })],
    ['group', () => groupChange([a, b, c], 'g1')],
    ['ungroup', () => ungroupChange(grouped)],
    ['lock', () => lockChange([a, b], true)],
    ['unlock', () => lockChange([locked], false)],
    ['delete', () => deleteChange([a, b], [])],
    ['delete a connector', () => deleteChange([], [link])],
    ['paste', () => createItemsChange([item('p1', { orderKey: 'a9' })], [], 'paste')],
    ['connector create', () => createConnectorChange(connector('k2', 'b', 'c'))],
    [
      'connector reroute',
      () => updateConnectorChange(link, { toItemId: 'c', toSide: 'left' }, 'reroute_connector'),
    ],
    [
      'connector label',
      () => updateConnectorChange(link, { label: 'supports' }, 'label_connector'),
    ],
    ['bring to front', (s) => reorderChange([...s.items.values()], ['a'], 'front')],
    ['send to back', (s) => reorderChange([...s.items.values()], ['c'], 'back')],
    ['forward', (s) => reorderChange([...s.items.values()], ['a'], 'forward')],
    ['backward', (s) => reorderChange([...s.items.values()], ['c'], 'backward')],
  ];

  for (const [name, build] of cases) {
    it(`${name}: undo returns the exact stored state, redo returns the changed state`, async () => {
      const state = stateOf(startsFrom[name] ?? [a, b, c], [link]);
      const history = historyOn(state);
      const start = snapshot(state);
      const change = build(state);
      expect(isEmptyChangeSet(change)).toBe(false);
      perform(state, history, change);
      const end = snapshot(state);
      expect(end).not.toBe(start);

      expect((await history.undo()).status).toBe('done');
      expect(snapshot(state)).toBe(start);
      expect((await history.redo()).status).toBe('done');
      expect(snapshot(state)).toBe(end);
    });
  }

  it('bring to front changes order_key and puts the item last in z-order', () => {
    const change = reorderChange([a, b, c], ['a'], 'front');
    const next = change.items[0]?.after;
    expect(next?.orderKey).toBeDefined();
    expect((next?.orderKey ?? '') > c.orderKey).toBe(true);
  });
});

describe('one gesture is one step', () => {
  it('moving three items at once is a single undo step', async () => {
    const items = [item('a'), item('b'), item('c')];
    const state = stateOf(items);
    const history = historyOn(state);
    const start = snapshot(state);
    perform(state, history, moveChange(items, 25, 25));
    expect(history.undoDepth).toBe(1);
    await history.undo();
    expect(snapshot(state)).toBe(start);
    expect(history.undoDepth).toBe(0);
  });

  it('deleting items and a connector together is a single undo step', async () => {
    const a = item('a');
    const b = item('b');
    const link = connector('k1', 'a', 'b');
    const state = stateOf([a, b], [link]);
    const history = historyOn(state);
    const start = snapshot(state);
    perform(state, history, deleteChange([a, b], [link]));
    expect(state.items.size).toBe(0);
    expect(history.undoDepth).toBe(1);
    await history.undo();
    expect(snapshot(state)).toBe(start);
  });

  it('a new step after an undo drops the redo steps', async () => {
    const a = item('a');
    const state = stateOf([a]);
    const history = historyOn(state);
    perform(state, history, moveChange([a], 10, 0));
    await history.undo();
    expect(history.redoDepth).toBe(1);
    perform(state, history, moveChange([a], 0, 10));
    expect(history.redoDepth).toBe(0);
  });
});

describe('undo and redo are never silent', () => {
  it('reports that there is nothing to undo or redo', async () => {
    const history = historyOn(stateOf([]));
    expect((await history.undo()).status).toBe('nothing');
    expect((await history.redo()).status).toBe('nothing');
  });

  it('every undo and redo performs a write', async () => {
    const a = item('a');
    const state = stateOf([a]);
    let writes = 0;
    const history = new CanvasHistory(async (change) => {
      writes += 1;
      applyChangeSet(state, change);
    });
    perform(state, history, moveChange([a], 10, 0));
    await history.undo();
    await history.redo();
    expect(writes).toBe(2);
  });

  it('a failed write leaves the stack and the data as they were', async () => {
    const a = item('a');
    const state = stateOf([a]);
    const fail = { next: false };
    const history = historyOn(state, fail);
    perform(state, history, moveChange([a], 10, 0));
    const moved = snapshot(state);

    fail.next = true;
    const result = await history.undo();
    expect(result.status).toBe('failed');
    expect(snapshot(state)).toBe(moved);
    expect(history.undoDepth).toBe(1);
    expect(history.redoDepth).toBe(0);

    // The same undo works once the write works again.
    expect((await history.undo()).status).toBe('done');
    expect(state.items.get('a')?.x).toBe(0);
  });

  it('two canvases keep separate histories', async () => {
    const a = item('a');
    const stateA = stateOf([a]);
    const stateB = stateOf([item('z', { canvasId: 'other' })]);
    const historyA = historyOn(stateA);
    const historyB = historyOn(stateB);
    perform(stateA, historyA, moveChange([a], 10, 0));
    expect((await historyB.undo()).status).toBe('nothing');
    expect(stateA.items.get('a')?.x).toBe(10);
  });
});

describe('a scripted sequence of 20 mixed steps', () => {
  it('undoes to the exact starting state and redoes to the exact final state', async () => {
    const a = item('a', { x: 0, y: 0, orderKey: 'a1' });
    const b = item('b', { x: 300, y: 0, orderKey: 'a2' });
    const c = item('c', { x: 600, y: 0, orderKey: 'a3' });
    const d = item('d', { x: 0, y: 300, orderKey: 'a4' });
    const state = stateOf([a, b, c, d]);
    const history = historyOn(state);
    const start = snapshot(state);
    const get = (id: string) => state.items.get(id) as CanvasItem;
    const link = (id: string) => state.connectors.get(id) as CanvasConnector;

    const steps: (() => ChangeSet)[] = [
      () => moveChange([get('a'), get('b')], 40, 40),
      () => resizeChange(get('c'), { x: 600, y: 0, width: 320, height: 180 }),
      () => groupChange([get('a'), get('b'), get('c')], 'g1'),
      () => lockChange([get('d')], true),
      () =>
        createItemsChange(
          [item('p1', { orderKey: 'a5' }), item('p2', { orderKey: 'a6' })],
          [],
          'paste',
        ),
      () => deleteChange([get('p2')], []),
      () => createConnectorChange(connector('k1', 'a', 'b')),
      () =>
        updateConnectorChange(link('k1'), { toItemId: 'c', toSide: 'left' }, 'reroute_connector'),
      () => reorderChange([...state.items.values()], ['a'], 'front'),
      () => moveChange([get('p1')], -15, 90),
      () => ungroupChange([get('a'), get('b'), get('c')]),
      () => lockChange([get('d')], false),
      () => updateConnectorChange(link('k1'), { label: 'supports' }, 'label_connector'),
      () => deleteChange([], [link('k1')]),
      () => createItemsChange([item('p3', { orderKey: 'a7', x: 90 })], [], 'duplicate'),
      () => resizeChange(get('p3'), { x: 90, y: 0, width: 400, height: 220 }),
      () => groupChange([get('p1'), get('p3')], 'g2'),
      () => moveChange([get('p1'), get('p3')], 5, 5),
      () => reorderChange([...state.items.values()], ['c'], 'back'),
      () => deleteChange([get('d')], []),
    ];
    expect(steps).toHaveLength(20);

    for (const step of steps) perform(state, history, step());
    expect(history.undoDepth).toBe(20);
    const end = snapshot(state);
    expect(end).not.toBe(start);

    for (let i = 0; i < 20; i++) expect((await history.undo()).status).toBe('done');
    expect(snapshot(state)).toBe(start);
    expect((await history.undo()).status).toBe('nothing');

    for (let i = 0; i < 20; i++) expect((await history.redo()).status).toBe('done');
    expect(snapshot(state)).toBe(end);
  });
});
