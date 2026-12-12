// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type {
  ApplyCanvasChangesInput,
  CanvasConnector,
  CanvasItem,
  NewCanvasConnector,
  NewCanvasItem,
  SaveCanvasItemYjsUpdateInput,
} from '../generated/types';

/**
 * Undo and redo for one canvas (founder decision P-4): geometry, structure and connector
 * changes on one stack where every step is a change set that knows its inverse. Text inside a
 * card is not here: it stays on that card's own Yjs history.
 *
 * A change set stores the whole row before and after (`null` means the row is not on the
 * canvas). Swapping the two gives the inverse, so undo returns every stored field, including
 * `orderKey`, to what it was.
 */

export interface RowChange<T> {
  id: string;
  /** The row before the step; `null` when the step created it. */
  before: T | null;
  /** The row after the step; `null` when the step removed it. */
  after: T | null;
}

/** What a step did. The app turns it into a sentence for the live region and the toast. */
export type StepKind =
  | 'move'
  | 'nudge'
  | 'resize'
  | 'align'
  | 'distribute'
  | 'group'
  | 'ungroup'
  | 'lock'
  | 'unlock'
  | 'reorder'
  | 'create'
  | 'paste'
  | 'duplicate'
  | 'delete'
  | 'connect'
  | 'reroute_connector'
  | 'edit_connector'
  | 'label_connector'
  | 'delete_connector'
  | 'edit_item'
  | 'arrange'
  | 'collapse'
  | 'suggestion';

export interface ChangeSet {
  label: StepKind;
  items: RowChange<CanvasItem>[];
  connectors: RowChange<CanvasConnector>[];
}

/** The rows of one canvas that are on it (not in the Trash). */
export interface CanvasState {
  items: Map<string, CanvasItem>;
  connectors: Map<string, CanvasConnector>;
}

export function invertChangeSet(change: ChangeSet): ChangeSet {
  const swap = <T>(rows: RowChange<T>[]): RowChange<T>[] =>
    rows.map((r) => ({ id: r.id, before: r.after, after: r.before }));
  return { label: change.label, items: swap(change.items), connectors: swap(change.connectors) };
}

export function isEmptyChangeSet(change: ChangeSet): boolean {
  return change.items.length === 0 && change.connectors.length === 0;
}

/** Applies a change set to the in-memory rows of a canvas. */
export function applyChangeSet(state: CanvasState, change: ChangeSet): void {
  for (const row of change.items) {
    if (row.after) state.items.set(row.id, row.after);
    else state.items.delete(row.id);
  }
  for (const row of change.connectors) {
    if (row.after) state.connectors.set(row.id, row.after);
    else state.connectors.delete(row.id);
  }
}

function itemToNew(i: CanvasItem): NewCanvasItem {
  return {
    id: i.id,
    itemType: i.itemType,
    sourceId: i.sourceId,
    sourceType: i.sourceType,
    sourceSnapshot: i.sourceSnapshot,
    x: i.x,
    y: i.y,
    width: i.width,
    height: i.height,
    content: i.content,
    style: i.style,
    orderKey: i.orderKey,
    parentItemId: i.parentItemId,
    groupId: i.groupId,
    isLocked: i.isLocked,
    textPreview: i.textPreview,
  };
}

function connectorToNew(c: CanvasConnector): NewCanvasConnector {
  return {
    id: c.id,
    fromItemId: c.fromItemId,
    toItemId: c.toItemId,
    fromSide: c.fromSide,
    toSide: c.toSide,
    route: c.route,
    label: c.label,
    arrowStart: c.arrowStart,
    arrowEnd: c.arrowEnd,
    lineStyle: c.lineStyle,
    color: c.color,
  };
}

export interface WriteOptions {
  /**
   * True when `change` is the inverse of a step being undone. Rows it removes were created by
   * that step, so they are hidden without a Trash entry; a delete the person chose is listed.
   */
  undoing?: boolean;
  /** Card text to store for items the step creates (paste, duplicate). */
  cardText?: SaveCanvasItemYjsUpdateInput[];
}

/** The one write (`apply_canvas_changes`) that carries out a change set in one transaction. */
export function toApplyInput(
  workspaceId: string,
  canvasId: string,
  change: ChangeSet,
  options: WriteOptions = {},
): ApplyCanvasChangesInput {
  return {
    workspaceId,
    canvasId,
    putItems: change.items.flatMap((r) => (r.after ? [itemToNew(r.after)] : [])),
    deleteItemIds: change.items.filter((r) => !r.after).map((r) => r.id),
    putConnectors: change.connectors.flatMap((r) => (r.after ? [connectorToNew(r.after)] : [])),
    deleteConnectorIds: change.connectors.filter((r) => !r.after).map((r) => r.id),
    cardText: options.cardText ?? [],
    deleteKind: options.undoing ? 'undo' : 'user',
  };
}

export type HistoryDirection = 'undo' | 'redo';

export type HistoryResult =
  | { status: 'done'; label: StepKind }
  | { status: 'nothing' }
  | { status: 'failed'; label: StepKind; error: unknown };

/** The most steps kept per canvas. The oldest fall off the bottom. */
export const HISTORY_LIMIT = 200;

/**
 * The undo and redo stacks of one canvas for one session. `apply` performs the real write
 * (new HLCs, one transaction) and updates what is on screen. If it throws, the step stays
 * where it was, so the stack never claims something the data does not show.
 */
export class CanvasHistory {
  private undoStack: ChangeSet[] = [];
  private redoStack: ChangeSet[] = [];
  private busy = false;

  constructor(private apply: (change: ChangeSet, direction: HistoryDirection) => Promise<void>) {}

  /** The open canvas replaces this each time it mounts, so an old tab's history still works. */
  setApply(apply: (change: ChangeSet, direction: HistoryDirection) => Promise<void>): void {
    this.apply = apply;
  }

  get undoDepth(): number {
    return this.undoStack.length;
  }

  get redoDepth(): number {
    return this.redoStack.length;
  }

  /** The labels of the steps that can be undone, oldest first. */
  get undoLabels(): StepKind[] {
    return this.undoStack.map((s) => s.label);
  }

  get undoLabel(): string | null {
    return this.undoStack[this.undoStack.length - 1]?.label ?? null;
  }

  get redoLabel(): string | null {
    return this.redoStack[this.redoStack.length - 1]?.label ?? null;
  }

  /** Records a step that was already written. Returns false for a step that changed nothing. */
  record(change: ChangeSet): boolean {
    if (isEmptyChangeSet(change)) return false;
    this.undoStack.push(change);
    if (this.undoStack.length > HISTORY_LIMIT) this.undoStack.shift();
    this.redoStack = [];
    return true;
  }

  /**
   * Folds `change` into the last step instead of adding a new one (a run of keyboard nudges is
   * one step). Fails, and does nothing, when there is no step to fold it into.
   */
  amendLast(change: ChangeSet): boolean {
    const last = this.undoStack[this.undoStack.length - 1];
    if (!last || last.label !== change.label) return false;
    const before = new Map(last.items.map((r) => [r.id, r.before]));
    const merged: RowChange<CanvasItem>[] = change.items.map((r) => ({
      id: r.id,
      before: before.has(r.id) ? (before.get(r.id) ?? null) : r.before,
      after: r.after,
    }));
    const untouched = last.items.filter((r) => !change.items.some((c) => c.id === r.id));
    this.undoStack[this.undoStack.length - 1] = {
      label: last.label,
      items: [...untouched, ...merged],
      connectors: last.connectors,
    };
    this.redoStack = [];
    return true;
  }

  /** Drops a step that was recorded but never reached the database. */
  discard(change: ChangeSet): void {
    const at = this.undoStack.lastIndexOf(change);
    if (at >= 0) this.undoStack.splice(at, 1);
  }

  async undo(): Promise<HistoryResult> {
    return this.move(this.undoStack, this.redoStack, true);
  }

  async redo(): Promise<HistoryResult> {
    return this.move(this.redoStack, this.undoStack, false);
  }

  private async move(from: ChangeSet[], to: ChangeSet[], inverse: boolean): Promise<HistoryResult> {
    const step = from[from.length - 1];
    if (!step) return { status: 'nothing' };
    if (this.busy) return { status: 'failed', label: step.label, error: new Error('Busy') };
    this.busy = true;
    try {
      await this.apply(inverse ? invertChangeSet(step) : step, inverse ? 'undo' : 'redo');
    } catch (error) {
      return { status: 'failed', label: step.label, error };
    } finally {
      this.busy = false;
    }
    from.pop();
    to.push(step);
    return { status: 'done', label: step.label };
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }
}
