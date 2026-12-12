// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Views of a canvas selection (prompt 4.6): a table or a graph of the items that were selected,
 * opened in their own tab. The canvas asks for one with `requestOpenSelectionView`; the app opens
 * the tab. A click on a row or a node asks the canvas to show that item with `requestRevealItem`.
 */

export interface SelectionViewRequest {
  kind: 'table' | 'graph';
  canvasId: string;
  canvasName: string;
  /** The ids selected when the view was opened. The view keeps showing these. */
  itemIds: string[];
}

export function requestOpenSelectionView(request: SelectionViewRequest): void {
  window.dispatchEvent(new CustomEvent('notebarn:open-selection-view', { detail: request }));
}

/** Reveals fire once the canvas is open; one made before that waits here for its canvas. */
const pendingReveals = new Map<string, string>();

/** Asks the canvas to select an item and bring it into view. */
export function requestRevealItem(canvasId: string, itemId: string): void {
  pendingReveals.set(canvasId, itemId);
  window.dispatchEvent(
    new CustomEvent('notebarn:reveal-canvas-item', { detail: { canvasId, itemId } }),
  );
}

/** The item a canvas should reveal as soon as it has loaded, if one was asked for. */
export function takePendingReveal(canvasId: string): string | null {
  const id = pendingReveals.get(canvasId) ?? null;
  pendingReveals.delete(canvasId);
  return id;
}

/** Selection tables that are open, so a change on the canvas can tell them to read again. */
const openTables = new Set<string>();

export function registerSelectionTable(databaseId: string): void {
  openTables.add(databaseId);
}

export function unregisterSelectionTable(databaseId: string): void {
  openTables.delete(databaseId);
}

/** Tells every open selection table that what it shows may have changed. */
export function notifySelectionTablesChanged(): void {
  for (const databaseId of openTables) {
    window.dispatchEvent(new CustomEvent('notebarn:database-changed', { detail: { databaseId } }));
  }
}
