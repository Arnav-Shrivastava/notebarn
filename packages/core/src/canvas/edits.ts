// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { FractionalIndex } from '../fractional-index';
import type { CanvasConnector, CanvasItem } from '../generated/types';
import { type ArrangeMode, type ArrangeResult, layoutOf } from './arrange';
import type { ChangeSet, RowChange, StepKind } from './commands';
import { type CanvasItemStyle, parseStyle } from './model';
import type { Rect } from './viewport';

/**
 * Builders for the steps a person can take on a canvas. Each returns a change set with the whole
 * row before and after, so the step can be written in one transaction and undone exactly.
 * A builder leaves out rows that would not change, so a no-op builds an empty change set.
 */

function sameRow<T extends object>(a: T, b: T): boolean {
  const keys = Object.keys(a) as (keyof T)[];
  return keys.every((k) => a[k] === b[k]);
}

/** Item rows changed by `patch`; rows the patch leaves as they are are dropped. */
export function patchItemsChange(
  items: readonly CanvasItem[],
  patch: (item: CanvasItem) => Partial<CanvasItem> | null,
  label: StepKind,
): ChangeSet {
  const rows: RowChange<CanvasItem>[] = [];
  for (const before of items) {
    const p = patch(before);
    if (!p) continue;
    const after = { ...before, ...p };
    if (!sameRow(before, after)) rows.push({ id: before.id, before, after });
  }
  return { label, items: rows, connectors: [] };
}

export function moveChange(
  items: readonly CanvasItem[],
  dx: number,
  dy: number,
  label: StepKind = 'move',
): ChangeSet {
  return patchItemsChange(items, (i) => ({ x: i.x + dx, y: i.y + dy }), label);
}

/** Sets the position and size of several items at once (resize, align, distribute, arrange). */
export function setRectsChange(
  items: readonly CanvasItem[],
  rects: ReadonlyMap<string, Rect>,
  label: StepKind,
): ChangeSet {
  return patchItemsChange(
    items,
    (i) => {
      const r = rects.get(i.id);
      return r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
    },
    label,
  );
}

export function resizeChange(item: CanvasItem, rect: Rect): ChangeSet {
  return setRectsChange([item], new Map([[item.id, rect]]), 'resize');
}

export function groupChange(items: readonly CanvasItem[], groupId: string): ChangeSet {
  return patchItemsChange(items, () => ({ groupId }), 'group');
}

export function ungroupChange(items: readonly CanvasItem[]): ChangeSet {
  return patchItemsChange(items, (i) => (i.groupId ? { groupId: null } : null), 'ungroup');
}

export function lockChange(items: readonly CanvasItem[], locked: boolean): ChangeSet {
  return patchItemsChange(items, () => ({ isLocked: locked }), locked ? 'lock' : 'unlock');
}

/** Items (and any connectors chosen by hand) leave the canvas. Their rows stay in the Trash. */
export function deleteChange(
  items: readonly CanvasItem[],
  connectors: readonly CanvasConnector[],
): ChangeSet {
  return {
    label: items.length === 0 ? 'delete_connector' : 'delete',
    items: items.map((i) => ({ id: i.id, before: i, after: null })),
    connectors: connectors.map((c) => ({ id: c.id, before: c, after: null })),
  };
}

export function createItemsChange(
  items: readonly CanvasItem[],
  connectors: readonly CanvasConnector[],
  label: StepKind = 'create',
): ChangeSet {
  return {
    label,
    items: items.map((i) => ({ id: i.id, before: null, after: i })),
    connectors: connectors.map((c) => ({ id: c.id, before: null, after: c })),
  };
}

export function createConnectorChange(connector: CanvasConnector): ChangeSet {
  return createItemsChange([], [connector], 'connect');
}

export function updateConnectorChange(
  before: CanvasConnector,
  patch: Partial<CanvasConnector>,
  label: StepKind = 'edit_connector',
): ChangeSet {
  const after = { ...before, ...patch };
  return {
    label,
    items: [],
    connectors: sameRow(before, after) ? [] : [{ id: before.id, before, after }],
  };
}

/**
 * Sets `patch` keys in the style of every item; a key set to `undefined` is removed. Keys keep
 * the order they had, new keys go last, so the same step always stores the same text.
 */
export function styleChange(
  items: readonly CanvasItem[],
  patch: { [K in keyof CanvasItemStyle]?: CanvasItemStyle[K] | undefined },
  label: StepKind,
): ChangeSet {
  return patchItemsChange(
    items,
    (i) => {
      const next: Record<string, unknown> = { ...parseStyle(i.style) };
      for (const [key, value] of Object.entries(patch)) {
        if (value === undefined) delete next[key];
        else next[key] = value;
      }
      const style = Object.keys(next).length > 0 ? JSON.stringify(next) : null;
      return style === (i.style ?? null) ? null : { style };
    },
    label,
  );
}

/**
 * One arrangement of a section as a single step: the cards move, the section is resized to fit
 * and its `layout` is recorded. Locked cards are not in `result.rects`, so they stay put.
 */
export function arrangeChange(
  section: CanvasItem,
  members: readonly CanvasItem[],
  result: ArrangeResult,
  mode: ArrangeMode,
): ChangeSet {
  const rects = new Map(result.rects);
  rects.set(section.id, result.section);
  const layout = layoutOf(mode);
  return patchItemsChange(
    [section, ...members],
    (i) => {
      const r = rects.get(i.id);
      if (!r) return null;
      const patch: Partial<CanvasItem> = { x: r.x, y: r.y, width: r.width, height: r.height };
      if (i.id === section.id) {
        patch.style = JSON.stringify({ ...parseStyle(i.style), layout });
      }
      return patch;
    },
    'arrange',
  );
}

/** The new title of a section (its `content`). */
export function sectionTitleChange(section: CanvasItem, title: string): ChangeSet {
  return patchItemsChange([section], () => ({ content: title.trim() }), 'edit_item');
}

/**
 * Moves or resizes items and, in the same step, changes which section holds them. `parents` maps
 * an item id to its new section id (`null` takes it out of its section).
 */
export function setRectsAndParentsChange(
  items: readonly CanvasItem[],
  rects: ReadonlyMap<string, Rect>,
  parents: ReadonlyMap<string, string | null>,
  label: StepKind,
): ChangeSet {
  return patchItemsChange(
    items,
    (i) => {
      const r = rects.get(i.id);
      const patch: Partial<CanvasItem> = r
        ? { x: r.x, y: r.y, width: r.width, height: r.height }
        : {};
      if (parents.has(i.id)) patch.parentItemId = parents.get(i.id) ?? null;
      return Object.keys(patch).length > 0 ? patch : null;
    },
    label,
  );
}

/**
 * Deletes a section. "keep" takes its members out of the section and leaves them on the canvas;
 * "delete" removes them with it (locked members are never removed and are taken out of the
 * section instead). One step either way, so one undo brings everything back.
 */
export function deleteSectionChange(
  section: CanvasItem,
  members: readonly CanvasItem[],
  mode: 'keep' | 'delete',
): ChangeSet {
  const gone = mode === 'delete' ? members.filter((m) => !m.isLocked) : [];
  const goneIds = new Set(gone.map((m) => m.id));
  const kept = members.filter((m) => !goneIds.has(m.id));
  const detach = patchItemsChange(kept, () => ({ parentItemId: null }), 'delete');
  return {
    label: 'delete',
    items: [
      ...detach.items,
      ...[section, ...gone].map((i) => ({ id: i.id, before: i, after: null })),
    ],
    connectors: [],
  };
}

export type ZOrderCommand = 'front' | 'forward' | 'backward' | 'back';

/**
 * New `orderKey`s for `ids` in the stacking order of `all` (`orderKey`, then `id`). Front and
 * back move the whole selection past everything else and keep its inner order; forward and
 * backward step it past the nearest neighbour that is not selected.
 */
export function reorderChange(
  all: readonly CanvasItem[],
  ids: readonly string[],
  command: ZOrderCommand,
): ChangeSet {
  const stack = [...all].sort(FractionalIndex.compare);
  const chosen = new Set(ids);
  const moving = stack.filter((i) => chosen.has(i.id));
  const others = stack.filter((i) => !chosen.has(i.id));
  if (moving.length === 0 || others.length === 0) return emptyReorder();

  // The stack as it should be after the step, as a list of ids.
  let next: CanvasItem[];
  if (command === 'front') next = [...others, ...moving];
  else if (command === 'back') next = [...moving, ...others];
  else {
    next = [...stack];
    const step = command === 'forward' ? 1 : -1;
    // Walk so a run of selected items passes a neighbour as one block.
    const order = step === 1 ? [...moving].reverse() : moving;
    for (const m of order) {
      const at = next.findIndex((i) => i.id === m.id);
      const to = at + step;
      const neighbour = next[to];
      if (neighbour && !chosen.has(neighbour.id)) {
        next[at] = neighbour;
        next[to] = m;
      }
    }
  }

  const unchanged = next.every((i, n) => i.id === stack[n]?.id);
  if (unchanged) return emptyReorder();

  // Only the items that moved get a new key, each between its new neighbours.
  const keyed = new Map<string, string>();
  const keys = next.map((i) => i.orderKey);
  const movedIds = new Set(moving.map((m) => m.id));
  for (let n = 0; n < next.length; n++) {
    const item = next[n] as CanvasItem;
    const needsKey = movedIds.has(item.id) || (keys[n] ?? '') <= (keys[n - 1] ?? '');
    if (!needsKey) continue;
    const prev = n > 0 ? (keys[n - 1] ?? null) : null;
    const upper = nextStableKey(next, keys, n + 1, movedIds);
    const key = FractionalIndex.midpoint(prev, upper);
    keys[n] = key;
    keyed.set(item.id, key);
  }
  return patchItemsChange(
    stack,
    (i) => {
      const key = keyed.get(i.id);
      return key && key !== i.orderKey ? { orderKey: key } : null;
    },
    'reorder',
  );
}

function nextStableKey(
  next: readonly CanvasItem[],
  keys: readonly string[],
  from: number,
  movedIds: ReadonlySet<string>,
): string | null {
  for (let n = from; n < next.length; n++) {
    if (!movedIds.has((next[n] as CanvasItem).id)) return keys[n] ?? null;
  }
  return null;
}

function emptyReorder(): ChangeSet {
  return { label: 'reorder', items: [], connectors: [] };
}
